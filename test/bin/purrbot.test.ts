// The transcript path the CLI prints and looks for, run end to end: the real purrbot against a stand-in for the server
// and Claude Code. `purrbot ask <folder>` prints where the turn's transcript is (--json: "file"; --trace and ask's last
// lines: "· file …"), and talk and peek look for it there. Claude Code files a session under the real path of the folder
// it ran in, so a folder reached through a link (on macOS /tmp is a link to /private/tmp) gave a path that did not
// exist (issue #51).
//
// The stand-in listens on a free port of its own, and the child's PURRBOT_URL names it, so a live server is never called.
// It answers /api/turn with the init and result events and files the transcript where Claude Code would: under the name
// of the folder it ran in, in ~/.claude/projects. The child's HOME and purrbot folders are under the temp folder, so
// nothing here reads or writes this user's own files.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-trace-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
// a folder, and the same folder through a link
const real = join(tmp, "real");
const link = join(tmp, "link");
mkdirSync(real);
symlinkSync(real, link);
const home = join(tmp, "home"); // the child's HOME
mkdirSync(home);
beforeEach(() => rmSync(join(home, ".claude"), { recursive: true, force: true })); // no transcript of an earlier test is left over
const session = "11111111-2222-4333-8444-555555555555";
// Claude Code's own rule for a transcript's place, written out here rather than taken from session-home.ts
const filedIn = (folder: string) => join(home, ".claude", "projects", folder.replace(/[^a-zA-Z0-9]/g, "-"), `${session}.jsonl`);
const file = (f: string) => (mkdirSync(dirname(f), { recursive: true }), writeFileSync(f, "{}\n"));

/**
 * One turn at the stand-in. ran: where Claude Code ran, a real path on its own machine, so its transcript is filed under
 * that name (its init message reports it, unless report is false). server: the folder the server ran in, as its proof log
 * names it (default: the folder the CLI asked for, a member's own folder; null: no proof for this session).
 */
type Turn = { ran: string; report?: boolean; server?: string | null; member?: boolean; tools?: { name: string; input: Record<string, unknown> }[]; approval?: boolean };
type Run = { code: number; out: string; err: string; turns: number };

async function purr(args: string[], t: Turn, talkedBefore = false): Promise<Run> {
  const serverCwd = t.server === null ? null : (t.server ?? (t.member ? t.ran : args[1]));
  let peerUrl = "";
  let turns = 0;
  const answer = (req: Request): Response => {
    const p = new URL(req.url).pathname;
    if (p === "/api/workspaces/team") return Response.json({ id: "team", name: "team", bots: t.member ? [{ id: "m", name: "member", cwd: t.ran, machine: "elsewhere" }] : [] });
    if (p === "/api/peer") return Response.json({ local: false, url: peerUrl });
    if (p === "/api/herdr" || p === "/api/sessions") return Response.json([]);
    if (p === "/api/proof") return Response.json(serverCwd === null ? [] : [{ session, cwd: serverCwd, engine: "cli", dest: "stand-in", model: "test-model", creds: [] }]);
    if (p === "/api/turn") {
      turns++;
      file(filedIn(t.ran));
      const events = [
        { type: "init", sessionId: session, model: "test-model", claudeCode: "0.0.0", ...(t.report === false ? {} : { cwd: t.ran }) },
        ...(t.tools ?? []).map((x, i) => ({ type: "assistant", blocks: [{ type: "tool_use", id: `tu${i}`, name: x.name, input: x.input }] })),
        ...(t.approval ? [{ type: "approval", id: "ap1", tool: "Bash", input: { command: "ls" } }, { type: "approval_done", id: "ap1", allow: false }] : []),
        { type: "delta", text: "ok" },
        { type: "result", subtype: "success", sessionId: session, ms: 5, turns: 1 },
      ];
      return new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), { headers: { "content-type": "application/x-ndjson" } });
    }
    return Response.json({ error: `the stand-in has no ${req.method} ${p}` }, { status: 404 });
  };
  const serve = () => Bun.serve({ hostname: "localhost", port: 0, fetch: answer }); // loopback only, a free port
  const mine = serve();
  const peer = serve();
  peerUrl = peer.url.origin;
  const cliConfig = join(home, "cli.json");
  // talk remembers its session per folder: an earlier talk in this folder used this session
  writeFileSync(cliConfig, JSON.stringify({ talk: talkedBefore ? { [`local|${args[1]}`]: session } : {} }));
  if (talkedBefore) file(filedIn(t.ran));
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    PURRBOT_URL: mine.url.origin,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: cliConfig,
    NO_COLOR: "1",
  };
  delete env.CLAUDE_CONFIG_DIR; // transcripts go to the default place, ~/.claude/projects, under the throwaway HOME
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), ...args], { cwd: root, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const kill = setTimeout(() => p.kill(), 30_000);
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  clearTimeout(kill);
  mine.stop(true);
  peer.stop(true);
  // the turn reached the stand-in (a dry run sends nothing): none of this went to a real server
  expect(turns, `the stand-in got ${turns} turn(s)\n${err}`).toBe(args[0] === "ask" && !args.includes("--dry") ? 1 : 0);
  return { code, out, err, turns };
}
const json = (r: Run) => {
  expect(r.code, r.err).toBe(0);
  return JSON.parse(r.out);
};
const shown = (f: string) => f.replace(home, "~"); // ask's text output writes the home folder as ~

// in these the folder is asked for through the link, the server runs in that folder (its proof names the link), and
// Claude Code reports and files the real path
test("--json: the file is named after the real folder, not the link, and it is there", async () => {
  const o = json(await purr(["ask", link, "hi", "--json"], { ran: real }));
  expect(o.ok).toBe(true);
  expect(o.target.cwd).toBe(link); // asked for through the link: still that folder
  expect(o.file).toBe(filedIn(real));
  expect(existsSync(o.file)).toBe(true);
}, 60_000);

test("--trace: the file line names the same real folder", async () => {
  const r = await purr(["ask", link, "hi", "--trace"], { ran: real });
  expect(r.code, r.err).toBe(0);
  expect(r.out).toBe("ok");
  expect(r.err).toContain(`· file ${shown(filedIn(real))}\n`);
  expect(r.err).not.toContain(shown(filedIn(link)));
}, 60_000);

test("an init event without a cwd: the folder the server ran in is resolved on this machine", async () => {
  expect(json(await purr(["ask", link, "hi", "--json"], { ran: real, report: false })).file).toBe(filedIn(real));
  // no proof for this session either: the asked folder itself
  expect(json(await purr(["ask", link, "hi", "--json"], { ran: real, report: false, server: null })).file).toBe(filedIn(real));
}, 60_000);

test("the folder the server ran in comes before the asked one (a subfolder ask starts at the repo root)", async () => {
  const repoRoot = join(tmp, "repo-root");
  mkdirSync(join(repoRoot, "sub"), { recursive: true });
  expect(json(await purr(["ask", join(repoRoot, "sub"), "hi", "--json"], { ran: repoRoot, report: false, server: repoRoot })).file).toBe(filedIn(repoRoot));
}, 60_000);

test("a member on another machine: its own path is printed; that folder is not resolved here", async () => {
  // on that machine the folder is real; here the same path is a link to another folder
  expect(json(await purr(["ask", "m", "hi", "--json", "--ws", "team"], { ran: link, member: true })).file).toBe(filedIn(link));
}, 60_000);

test("talk continues the session it remembers for that folder", async () => {
  const o = json(await purr(["talk", link, "hi", "--dry", "--json"], { ran: real }, true));
  expect(o.dry).toBe(true);
  expect(o.how).toBe("continue talk session");
  expect(o.session).toBe(session);
}, 60_000);

test("peek finds the session through the link", async () => {
  await purr(["ask", link, "hi", "--json"], { ran: real }); // a turn files the transcript where Claude Code does
  const o = json(await purr(["peek", link, "--json"], { ran: real }));
  expect(o.session).toBe(session);
  expect(o.file).toBe(filedIn(real));
  expect(existsSync(o.file)).toBe(true);
}, 60_000);

// issue #74: the tool lines named each tool call and nothing else, so what the bot searched or ran was not seen.
// Since then they are hidden by default (only the answer), and --tools shows them
test("ask --tools: each tool line carries a short hint of its input", async () => {
  const long = "cat " + "x".repeat(200);
  const r = await purr(["ask", real, "hi", "--tools"], {
    ran: real,
    tools: [
      { name: "mcp__relic5__relic_search", input: { query: "พี่ปาน ว่าง", limit: 15 } },
      { name: "Bash", input: { command: long, description: "read" } },
      { name: "ToolSearch", input: {} },
    ],
  });
  expect(r.code, r.err).toBe(0);
  expect(r.err).toContain("· mcp__relic5__relic_search  พี่ปาน ว่าง\n");
  expect(r.err).toContain(`· Bash  ${long.slice(0, 80)}…\n`); // cut to 80 characters
  expect(r.err).toContain("· ToolSearch\n"); // nothing to show: the name alone
}, 60_000);

test("default ask: no tool lines, only the answer", async () => {
  const r = await purr(["ask", real, "hi"], { ran: real, tools: [{ name: "Bash", input: { command: "ls" } }] });
  expect(r.code, r.err).toBe(0);
  expect(r.err).not.toContain("· Bash");
  expect(r.out).toContain("ok");
}, 60_000);

// issue #78: a tool waiting for a person looked like a frozen turn, and Bun's 360 s idle fetch cut then killed the CLI
test("default ask: a tool waiting for approval is said, and so is the answer", async () => {
  const r = await purr(["ask", real, "hi"], { ran: real, tools: [{ name: "Bash", input: { command: "ls" } }], approval: true });
  expect(r.code, r.err).toBe(0);
  expect(r.err).not.toContain("· Bash  ls\n"); // the tool line is hidden by default; the wait is still said
  expect(r.err).toContain("· waiting for approval (Bash): Allow or Deny in purrbot, or ask again with --skip\n");
  expect(r.err).toContain("· denied\n");
}, 60_000);
