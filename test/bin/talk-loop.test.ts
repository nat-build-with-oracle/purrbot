// The talk loop's four CLI fixes, run end to end: the real purrbot against a stand-in for the server.
// - #85: a folder asked for through a link (macOS /tmp is /private/tmp) finds the pane open in its real path
// - #84: a pane that closed between the look and the send: talk asks ad hoc and resumes that session, exit 0
// - #83: an answer that is Claude Code's own error line ("Not logged in · Please run /login") is a failure, exit 3
// - #86: one oracle listed twice in maw's registry (its org in two cases) is found, not "matches 2 oracles"
// - #68: a subfolder of a repo continues its own session, which runs (and is listed) at the repo's root
// The stand-in listens on a free loopback port and the child's PURRBOT_URL names it, so a live server is never called.
// The child's HOME, purrbot folders and PATH are under a temp folder: no transcript, pane, registry or setting of this
// machine is read or written.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-talkloop-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const real = join(tmp, "demo-oracle");
const link = join(tmp, "link-to-demo");
mkdirSync(real);
symlinkSync(real, link);
const home = join(tmp, "home");
mkdirSync(home);
beforeEach(() => rmSync(join(home, ".claude"), { recursive: true, force: true }));
const session = "80e01ad2-0000-4000-8000-000000000001";
// Claude Code files a session under its folder's real path, every non-alphanumeric character as "-"
const transcript = join(home, ".claude", "projects", real.replace(/[^a-zA-Z0-9]/g, "-"), `${session}.jsonl`);
const pane = (status = "idle") => ({ sessionId: session, pane: "w1:p1", hsession: "talkloop-demo", status, cwd: real, workspace: "demo-oracle" });

type Stand = {
  panes: () => ReturnType<typeof pane>[];
  send?: (text: string) => Response;
  sessions?: { sessionId: string; cwd: string; lastModified: number }[];
  /** the server's answer to "which sessions were started for this folder" (/api/proof/started); null = a server from
   * before #68, which has no such route */
  started?: Record<string, string[]> | null;
  /** talk's memory in the CLI config: "<machine>|<folder>" -> the session talk used last there */
  talk?: Record<string, string>;
};
type Run = { code: number; out: string; err: string; seen: string[] };

async function purr(args: string[], s: Stand, path?: string): Promise<Run> {
  const seen: string[] = [];
  const server = Bun.serve({
    hostname: "localhost",
    port: 0,
    fetch: async (req) => {
      const u = new URL(req.url);
      seen.push(`${req.method} ${u.pathname}${u.search}`);
      if (u.pathname === "/api/herdr") return Response.json(s.panes());
      if (u.pathname === "/api/sessions") return Response.json(s.sessions ?? []);
      if (u.pathname === `/api/sessions/${session}/send`) {
        const b = (await req.json()) as { text: string };
        return s.send ? s.send(b.text) : Response.json({ sent: true, to: "herdr w1:p1" });
      }
      if (u.pathname === "/api/proof") return Response.json([]);
      if (u.pathname === "/api/proof/started" && s.started !== null) return Response.json({ sessions: s.started?.[u.searchParams.get("dir") ?? ""] ?? [] });
      if (u.pathname === "/api/turn") {
        const b = (await req.json()) as { sessionId?: string };
        const events = [
          { type: "init", sessionId: b.sessionId ?? session, model: "test-model", claudeCode: "0.0.0", cwd: real },
          { type: "delta", text: "kiwi" },
          { type: "result", subtype: "success", sessionId: b.sessionId ?? session, ms: 5, turns: 1 },
        ];
        return new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), { headers: { "content-type": "application/x-ndjson" } });
      }
      return Response.json({ error: `the stand-in has no ${req.method} ${u.pathname}` }, { status: 404 });
    },
  });
  const cliConfig = join(home, "cli.json");
  writeFileSync(cliConfig, JSON.stringify({ talk: s.talk ?? {} }));
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    PURRBOT_URL: server.url.origin,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: cliConfig,
    NO_COLOR: "1",
    ...(path ? { PATH: path } : {}),
  };
  delete env.CLAUDE_CONFIG_DIR;
  for (const k of Object.keys(env)) if (k.startsWith("HERDR_")) delete env[k]; // the child is no herdr pane of ours
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), ...args], { cwd: root, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const kill = setTimeout(() => p.kill(), 40_000);
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  clearTimeout(kill);
  server.stop(true);
  return { code, out, err, seen };
}

test("#85: talk through a link finds the pane open in the folder's real path, with a fresh look at herdr", async () => {
  const r = await purr(["talk", link, "hi", "--dry", "--json"], { panes: () => [pane()] });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.mode).toBe("live");
  expect(o.pane).toBe("w1:p1");
  expect(o.session).toBe(session);
  expect(r.err).not.toContain("no agent open");
  // the decision is not taken from the server's 3 s cache (GET /api/info first: ask/talk look whether a server answers)
  expect(r.seen.filter((x) => x !== "GET /api/info")[0]).toBe("GET /api/herdr?fresh=1");
}, 60_000);

test("#85: with no pane, talk through a link resumes the folder's newest session, not a new one", async () => {
  const r = await purr(["talk", link, "hi", "--dry", "--json"], { panes: () => [], sessions: [{ sessionId: session, cwd: real, lastModified: Date.now() }] });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.mode).toBe("adhoc");
  expect(o.how).toBe("resume newest session in folder");
  expect(o.session).toBe(session);
}, 60_000);

test("#84: the pane closed before the send: talk says so, asks ad hoc and resumes that session", async () => {
  const stand = (): Stand => {
    let closed = false;
    return {
      panes: () => (closed ? [] : [pane()]),
      // the server looks again, fresh, finds no writer, and refuses: nothing was typed anywhere
      send: () => ((closed = true), Response.json({ error: "not live" }, { status: 409 })),
      sessions: [{ sessionId: session, cwd: real, lastModified: Date.now() }],
    };
  };
  const r = await purr(["talk", real, "hi", "--json"], stand());
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.mode).toBe("adhoc");
  expect(o.session).toBe(session);
  expect(o.how).toBe("resume newest session in folder");
  expect(o.reply).toBe("kiwi");
  // the text mode says what happened (notes are not printed with --json)
  const t = await purr(["talk", real, "hi"], stand());
  expect(t.code, t.err).toBe(0);
  expect(t.out).toBe("kiwi");
  expect(t.err).toContain("w1:p1 closed before the message went in: asking ad hoc instead");
  expect(t.err).not.toContain("purrbot: not live");
}, 60_000);

// The line Claude Code wrote into a real transcript when it had no login (copied from one on m5, 2026-12-10; its ids,
// time, folder and session replaced). liveAnswer must know it by the fields Claude Code really writes.
const NOT_LOGGED_IN = {"parentUuid":"00000000-0000-4000-8000-0000000000aa","isSidechain":false,"type":"assistant","uuid":"00000000-0000-4000-8000-0000000000bb","timestamp":"2026-12-10T08:02:00.000Z","message":{"id":"00000000-0000-4000-8000-0000000000cc","container":null,"model":"<synthetic>","role":"assistant","stop_details":null,"stop_reason":"stop_sequence","stop_sequence":"","type":"message","usage":{"input_tokens":0,"output_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"server_tool_use":{"web_search_requests":0,"web_fetch_requests":0},"service_tier":null,"cache_creation":{"ephemeral_1h_input_tokens":0,"ephemeral_5m_input_tokens":0},"inference_geo":null,"iterations":null,"speed":null},"content":[{"type":"text","text":"Not logged in · Please run /login"}],"context_management":null},"error":"authentication_failed","isApiErrorMessage":true,"userType":"external","entrypoint":"cli","cwd":"CWD","sessionId":"SESSION","version":"2.1.143","gitBranch":"main"};

test("#83: an answer that is Claude Code's own error line is a failure: exit 3, stderr, ok false", async () => {
  const send = (text: string) => {
    // what the pane's Claude Code writes when it has no login: our message, then its synthetic error line
    mkdirSync(dirname(transcript), { recursive: true });
    appendFileSync(transcript, JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    appendFileSync(transcript, JSON.stringify({ ...NOT_LOGGED_IN, cwd: real, sessionId: session }) + "\n");
    return Response.json({ sent: true, to: "herdr w1:p1" });
  };
  const text = await purr(["talk", real, "hi", "--wait"], { panes: () => [pane()], send });
  expect(text.code, text.err).toBe(3);
  expect(text.out).not.toContain("Not logged in"); // the error line is no answer: it goes to stderr
  expect(text.err).toContain("failed (authentication_failed): Not logged in · Please run /login");
  expect(text.err).toContain("has no login");

  rmSync(join(home, ".claude"), { recursive: true, force: true });
  const json = await purr(["talk", real, "hi", "--wait", "--json"], { panes: () => [pane()], send });
  expect(json.code, json.err).toBe(3);
  const o = JSON.parse(json.out);
  expect(o.ok).toBe(false);
  expect(o.subtype).toBe("error_api");
  expect(o.error).toBe("authentication_failed: Not logged in · Please run /login");
}, 60_000);

test("#83: a real answer still exits 0 and prints it", async () => {
  const send = (text: string) => {
    mkdirSync(dirname(transcript), { recursive: true });
    appendFileSync(transcript, JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    appendFileSync(transcript, JSON.stringify({ type: "assistant", message: { model: "test-model", role: "assistant", content: [{ type: "text", text: "Word: kiwi" }] } }) + "\n");
    return Response.json({ sent: true, to: "herdr w1:p1" });
  };
  const r = await purr(["talk", real, "hi", "--wait"], { panes: () => [pane()], send });
  expect(r.code, r.err).toBe(0);
  expect(r.out.trim().split("\n").at(-1)).toBe("Word: kiwi");
}, 60_000);

test("#86: an oracle listed twice in maw's registry, its org in two cases, is found by name", async () => {
  // a stand-in maw: purrbot loads the registry reader and resolver next to the maw binary (maw-cli's mod.*.ts), so
  // these two files are what it runs. The fleet row (capital org, no checkout) comes first, as on the machine it was seen.
  const bin = join(tmp, "maw-bin");
  const acme = join(tmp, "acmeproject", "acme-erp-oracle");
  mkdirSync(bin, { recursive: true });
  mkdirSync(acme, { recursive: true });
  writeFileSync(join(bin, "maw"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "maw"), 0o755);
  writeFileSync(
    join(bin, "mod.readOracleRegistry.ts"),
    `export function readOracleRegistry() {
  return [
    { name: "acme-erp", org: "Acmeproject", repo: "acme-erp-oracle", localPath: "" },
    { name: "acme-erp", org: "acmeproject", repo: "acme-erp-oracle", localPath: ${JSON.stringify(acme)} },
  ];
}
`,
  );
  writeFileSync(
    join(bin, "mod.resolveOracle.ts"),
    `export function resolveOracle(all, target) {
  const hit = all.filter((o) => o.name === target);
  if (hit.length > 1) return { kind: "ambiguous", candidates: hit };
  return hit.length ? { kind: "found", oracle: hit[0], how: "name" } : { kind: "none" };
}
`,
  );
  const r = await purr(["locate", "acme-erp", "--json"], { panes: () => [] }, `${bin}:/usr/bin:/bin`);
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.cwd).toBe(acme);
  expect(o.oracle.org).toBe("acmeproject");
  expect(r.err).not.toContain("matches 2 oracles");
}, 60_000);

// #68: since #53 a new session asked for a subfolder starts at the repo's root, so its transcript and its row in the
// session list sit with the root's. The server's proof row for each of its turns names the folder it was asked for.
const repo = join(tmp, "sub-oracle");
const sub = join(repo, "docs");
mkdirSync(sub, { recursive: true });
mkdirSync(join(repo, "other"));
expect(Bun.spawnSync(["git", "init", "-q", repo]).exitCode).toBe(0);
const subSession = "68000000-0000-4000-8000-000000000001"; // started from docs/
const rootSession = "68000000-0000-4000-8000-000000000002"; // the root's own
const otherSession = "68000000-0000-4000-8000-000000000003"; // started from other/
const now = Date.now();
const atRoot = {
  sessions: [
    { sessionId: subSession, cwd: repo, lastModified: now - 3000 },
    { sessionId: rootSession, cwd: repo, lastModified: now - 2000 },
    { sessionId: otherSession, cwd: repo, lastModified: now - 1000 },
  ],
  started: { [sub]: [subSession], [join(repo, "other")]: [otherSession] },
};

test("#68: talk on a subfolder continues the session it used last, whose transcript is under the repo's root", async () => {
  const file = join(home, ".claude", "projects", repo.replace(/[^a-zA-Z0-9]/g, "-"), `${subSession}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ type: "user", cwd: repo, message: { role: "user", content: "hi" } }) + "\n");
  const r = await purr(["talk", sub, "hi", "--dry", "--json"], { panes: () => [], talk: { [`local|${sub}`]: subSession } });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.how).toBe("continue talk session");
  expect(o.session).toBe(subSession);
}, 60_000);

test("#68: with nothing remembered, talk on a subfolder resumes that folder's newest session, not the root's or a sibling's", async () => {
  const r = await purr(["talk", sub, "hi", "--dry", "--json"], { panes: () => [], ...atRoot });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.how).toBe("resume newest session in folder");
  expect(o.session).toBe(subSession);
}, 60_000);

test("#68: ask --resume on a subfolder finds the session started from it", async () => {
  const r = await purr(["ask", sub, "hi", "--resume", "--dry", "--json"], { panes: () => [], ...atRoot });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.how).toBe("resume newest (--resume)");
  expect(o.session).toBe(subSession);
}, 60_000);

test("#68: a sibling subfolder's session is never taken: ask --resume still says there is none", async () => {
  const r = await purr(["ask", sub, "hi", "--resume", "--dry", "--json"], {
    panes: () => [],
    sessions: [{ sessionId: otherSession, cwd: repo, lastModified: now }],
    started: { [join(repo, "other")]: [otherSession] },
  });
  expect(r.code).toBe(1);
  expect(r.err).toContain(`no session yet in ${sub}`);
}, 60_000);

test("#68: a server from before the fix (no /api/proof/started): a subfolder starts a new session, as it did", async () => {
  const r = await purr(["talk", sub, "hi", "--dry", "--json"], { panes: () => [], sessions: atRoot.sessions, started: null });
  expect(r.code, r.err).toBe(0);
  expect(JSON.parse(r.out).how).toBe("new session");
}, 60_000);

// 2026-12-10, dustboy-ble: the reader stepped back 200 KB into Thai text and landed inside a letter. Its offset, counted
// from the decoded text, ran 2-4 bytes into the next line, which was our own message: that line never parsed, and
// talk --wait waited out its minutes with the answer already written.
test("talk --wait: a 200 KB step back that lands inside a Thai letter still finds our message and the answer", async () => {
  mkdirSync(dirname(transcript), { recursive: true });
  const thai = "ภาษาไทยสามไบต์ต่อตัว".repeat(800); // 3 bytes a letter
  let body = "";
  for (let pad = 0; ; pad++) {
    if (pad > 2) throw new Error("no padding put the step back inside a letter");
    body = Array.from({ length: 14 }, () => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: thai }] } }) + "\n").join("");
    body += JSON.stringify({ type: "system", pad: "x".repeat(pad) }) + "\n";
    const b = Buffer.from(body)[Buffer.byteLength(body) - 200_000];
    if (b >= 0x80 && b < 0xc0) break;
  }
  writeFileSync(transcript, body);
  // the pane takes a few seconds to write our message: the reader has looked once by then
  const send = (text: string) => {
    setTimeout(() => {
      appendFileSync(transcript, JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
      appendFileSync(transcript, JSON.stringify({ type: "assistant", message: { model: "test-model", role: "assistant", content: [{ type: "text", text: "Word: mango" }] } }) + "\n");
    }, 3000);
    return Response.json({ sent: true, to: "herdr w1:p1" });
  };
  const r = await purr(["talk", real, "hi", "--wait", "--minutes", "0.5"], { panes: () => [pane()], send });
  expect(r.code, r.err).toBe(0);
  expect(r.out.trim().split("\n").at(-1)).toBe("Word: mango");
}, 60_000);

// 2026-12-10, pigment: herdr named the session the pane started with, but the pane had moved on to another (a fork),
// and our message and its answer went to that transcript. talk --wait read the silent one to the end.
test("talk --wait: the answer comes from the transcript our message landed in, not only the one herdr names", async () => {
  const moved = "80e01ad2-0000-4000-8000-0000000000f0";
  const movedFile = join(dirname(transcript), `${moved}.jsonl`);
  const send = (text: string) => {
    mkdirSync(dirname(transcript), { recursive: true });
    writeFileSync(transcript, ""); // the session herdr names: there, and silent
    appendFileSync(movedFile, JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    appendFileSync(movedFile, JSON.stringify({ type: "assistant", message: { model: "test-model", role: "assistant", content: [{ type: "text", text: "Word: plum" }] } }) + "\n");
    return Response.json({ sent: true, to: "herdr w1:p1" });
  };
  const r = await purr(["talk", real, "hi", "--wait", "--minutes", "0.5"], { panes: () => [pane()], send });
  expect(r.code, r.err).toBe(0);
  expect(r.out.trim().split("\n").at(-1)).toBe("Word: plum");
  expect(r.err).toContain(`answered in session ${moved} (herdr still names ${session} for talkloop-demo w1:p1)`);

  rmSync(join(home, ".claude"), { recursive: true, force: true });
  const j = await purr(["talk", real, "hi", "--wait", "--json", "--minutes", "0.5"], { panes: () => [pane()], send });
  expect(j.code, j.err).toBe(0);
  const o = JSON.parse(j.out);
  expect([o.session, o.herdrSession, o.reply]).toEqual([moved, session, "Word: plum"]);
}, 90_000);

// 2026-12-10, sleep round 2: two agents open in one folder (nexus quiet-stone wE:p1 and wE:p2). talk by folder always
// took the first idle one, and --session for the second died "two writers would split it". --session now names the pane.
test("talk --session <id>: of two panes open in one folder, the one holding that session gets the message", async () => {
  const second = "5ec0d000-0000-4000-8000-0000000000aa";
  const two = () => [pane(), { ...pane(), sessionId: second, pane: "w1:p2" }];
  const pick = await purr(["talk", real, "hi", "--session", second, "--dry"], { panes: two });
  expect(pick.code, pick.err).toBe(0);
  expect(pick.err).toContain(`open + idle in herdr talkloop-demo w1:p2 (session ${second}) -> would type into that pane`);
  const first = await purr(["talk", real, "hi", "--dry"], { panes: two }); // no --session: the first, and the other is named
  expect(first.err).toContain("talkloop-demo w1:p1");
  expect(first.err).toContain(`also open in this folder: talkloop-demo w1:p2 (session ${second}): --session <id> picks one`);
  const gone = await purr(["talk", real, "hi", "--session", second, "--dry"], { panes: () => [pane()] }); // not open: ad hoc resume, as before
  expect(gone.err).not.toContain("would type into");
}, 60_000);
