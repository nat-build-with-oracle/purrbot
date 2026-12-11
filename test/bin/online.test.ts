// purrbot online (issue #79): every agent open in herdr, idle ones too, then purrbot turns and headless writers, each
// with its newest transcript line. The real CLI runs against a stand-in server (its /api/herdr and /api/working), with a
// HOME of its own holding the transcripts, so neither this machine's herdr nor its ~/.claude is read.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-online-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const home = join(tmp, "home");
const proj = join(home, ".claude", "projects");

const ids = {
  idle: "aaaaaaaa-1111-4111-8111-111111111111", // open in herdr, quiet for an hour
  work: "bbbbbbbb-2222-4222-8222-222222222222", // open in herdr, working
  turn: "cccccccc-3333-4333-8333-333333333333", // a purrbot turn, no pane
  head: "dddddddd-4444-4444-8444-444444444444", // headless, written a minute ago
  old: "eeeeeeee-5555-4555-8555-555555555555", // headless, written two hours ago: not online
};
const folder = (name: string) => {
  const d = join(tmp, name);
  mkdirSync(d, { recursive: true });
  return d;
};
const dirs = { idle: folder("oracle-a"), work: folder("oracle-b"), turn: folder("oracle-c"), head: folder("oracle-d"), old: folder("oracle-e") };
function transcript(key: keyof typeof ids, line: object, minutesAgo: number) {
  const d = join(proj, dirs[key].replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(d, { recursive: true });
  const f = join(d, `${ids[key]}.jsonl`);
  writeFileSync(f, JSON.stringify({ type: "summary" }) + "\n" + JSON.stringify({ cwd: dirs[key], ...line }) + "\n");
  const t = (Date.now() - minutesAgo * 60_000) / 1000;
  utimesSync(f, t, t);
}
transcript("idle", { type: "assistant", message: { content: [{ type: "text", text: "The tests pass." }] } }, 60);
transcript("work", { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "bun test" } }] } }, 0);
transcript("turn", { type: "user", message: { content: "what changed today?" } }, 1);
transcript("head", { type: "assistant", entrypoint: "sdk-cli", message: { content: [{ type: "text", text: "VAT is 7%." }] } }, 1);
transcript("old", { type: "assistant", entrypoint: "sdk-cli", message: { content: [{ type: "text", text: "long ago" }] } }, 120);

async function online(args: string[]) {
  const server = Bun.serve({
    hostname: "localhost",
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/api/herdr")
        return Response.json([
          { sessionId: ids.idle, pane: "w1:p1", hsession: "team-a", status: "idle", cwd: dirs.idle },
          { sessionId: ids.work, pane: "w2:p1", hsession: "team-b", status: "working", cwd: dirs.work },
        ]);
      if (p === "/api/working") return Response.json([ids.work, ids.turn]);
      return Response.json({ error: `the stand-in has no ${p}` }, { status: 404 });
    },
  });
  const env = { ...process.env, HOME: home, PURRBOT_URL: server.url.origin, PURRBOT_DATA_DIR: join(home, "data"), PURRBOT_HOME: join(home, "purrbot"), PURRBOT_CLI_CONFIG: join(home, "cli.json"), NO_COLOR: "1", COLUMNS: "200" };
  delete (env as Record<string, string | undefined>).CLAUDE_CONFIG_DIR;
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), "online", ...args], { cwd: tmp, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  server.stop(true);
  return { code, out, err };
}

test("herdr agents (idle too), then a purrbot turn and a recent headless run, each with its newest line", async () => {
  const r = await online([]);
  expect(r.code, r.err).toBe(0);
  expect(r.out).toContain("· 2 open in herdr (team-a 1 · team-b 1) · 2 other writers in the last 15 min");
  expect(r.out).toMatch(/team-a w1:p1\s+idle\s+60m\s+aaaaaaaa/); // quiet for an hour, still listed
  expect(r.out).toContain("SAY  The tests pass.");
  expect(r.out).toMatch(/team-b w2:p1\s+working\s+\S+\s+bbbbbbbb/);
  expect(r.out).toContain('->   Bash {"command":"bun test"}');
  expect(r.out).toMatch(/purrbot turn\s+working\s+\S+\s+cccccccc/);
  expect(r.out).toContain("USER what changed today?");
  expect(r.out).toMatch(/headless\s+-\s+\S+\s+dddddddd/);
  expect(r.out).not.toContain("eeeeeeee"); // two hours ago: not online
}, 60_000);

test("--session, --status and --json", async () => {
  const s = await online(["--session", "team-a"]);
  expect(s.out).toContain("aaaaaaaa");
  expect(s.out).not.toContain("bbbbbbbb");
  const j = JSON.parse((await online(["--status", "working", "--json"])).out);
  expect(j.agents.map((a: { session: string }) => a.session.slice(0, 8)).sort()).toEqual(["bbbbbbbb", "cccccccc"]);
  expect(j.agents.find((a: { how: string }) => a.how === "purrbot turn").last).toEqual({ kind: "USER", text: "what changed today?" });
}, 60_000);
