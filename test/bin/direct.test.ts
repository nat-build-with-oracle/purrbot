// purrbot with no full server: `ask|talk --direct`, the automatic fallback when the server does not answer, and
// purrbot-lite (bin/purrbot-lite.ts). Every turn runs a stand-in claude (test/fixtures/fake-claude-direct.ts), never a
// model; herdr and direnv are stand-ins too. The children's HOME, CLAUDE_CONFIG_DIR and purrbot folders are under a
// temp folder, and PURRBOT_URL never names the live server: no transcript, pane or setting of this machine is read
// or written.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync, appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-direct-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const home = join(tmp, "home");
const claudeHome = join(home, ".claude");
mkdirSync(home);

// stand-ins on PATH, in front of the real ones
const bin = join(tmp, "bin");
mkdirSync(bin);
const sh = (name: string, body: string) => {
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
sh("claude", `exec "${process.execPath}" "${join(root, "test", "fixtures", "fake-claude-direct.ts")}" "$@"`);
sh(
  "herdr",
  `case "$*" in
  "session list") printf 'NAME STATUS\\ndemo running\\n' ;;
  *"agent list"*) printf '%s' "$FAKE_PANES" ;;
  *"workspace list"*) printf '{"result":{"workspaces":[]}}' ;;
esac`,
);
sh("direnv", `[ "$1" = exec ] || exit 1; shift 2; FAKE_ENVRC=loaded exec "$@"`);
const PATH = `${bin}:${dirname(process.execPath)}:${process.env.PATH}`;

let n = 0;
/** a fresh folder, with sessions already filed for it (oldest first), as Claude Code files them */
function folder(sessions: string[] = [], envrc = false): string {
  const dir = join(tmp, `repo-${++n}`);
  mkdirSync(dir);
  if (envrc) writeFileSync(join(dir, ".envrc"), "export X=1\n");
  const pdir = join(claudeHome, "projects", dir.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(pdir, { recursive: true });
  sessions.forEach((id, i) => {
    const f = join(pdir, `${id}.jsonl`);
    appendFileSync(f, JSON.stringify({ type: "user", message: { role: "user", content: `first prompt of ${id.slice(0, 4)}` } }) + "\n");
    const t = new Date(Date.UTC(2026, 11, 1 + i));
    utimesSync(f, t, t);
  });
  return dir;
}
const sid = (k: number) => `0000000${k}-0000-4000-8000-00000000000${k}`;
const panes = (held: { session: string; cwd: string }[]) =>
  JSON.stringify({ result: { agents: held.map((h, i) => ({ agent: "claude", agent_session: { kind: "id", value: h.session }, pane_id: `w1:p${i + 1}`, agent_status: "idle", cwd: h.cwd })) } });

// a port nothing listens on: a server started and stopped again
const dead = (() => {
  const s = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
  const url = s.url.origin;
  s.stop(true);
  return url;
})();

type Run = { code: number; out: string; err: string };
function env(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const e: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    CLAUDE_CONFIG_DIR: claudeHome,
    PATH,
    PURRBOT_URL: dead,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: join(home, "cli.json"),
    FAKE_PANES: panes([]),
    NO_COLOR: "1",
    ...extra,
  };
  delete e.PURRBOT_CLAUDE;
  delete e.CLAUDECODE;
  for (const k of Object.keys(e)) if (k.startsWith("HERDR_") || k.startsWith("DIRENV_")) delete e[k];
  return e;
}
async function purr(args: string[], extra: Record<string, string | undefined> = {}): Promise<Run> {
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), ...args], { cwd: root, env: env(extra), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const kill = setTimeout(() => p.kill(), 40_000);
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  clearTimeout(kill);
  return { code, out, err };
}

test("--direct resumes the folder's newest session and streams its answer, no server at all", async () => {
  const dir = folder([sid(1), sid(2)]);
  const r = await purr(["ask", dir, "what word?", "--direct", "--json"]);
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.ok).toBe(true);
  expect(o.engine).toBe("direct");
  expect(o.how).toBe("resume newest session in folder");
  expect(o.session).toBe(sid(2));
  expect(o.reply).toContain("heard: what word?");
  expect(o.reply).toContain("resumed yes · earlier first prompt of 0000");
  expect(r.err).not.toContain("no purrbot server answers"); // --direct asked nothing of a server

  // text mode: the reply alone on stdout, streamed from the deltas
  const t = await purr(["ask", dir, "again", "--direct"]);
  expect(t.code, t.err).toBe(0);
  expect(t.out.trim()).toStartWith("heard: again · session " + sid(2));
  expect(t.err).toContain("engine direct");
}, 60_000);

test("a folder with no session starts one, and the next ask continues it (the .jsonl remembers)", async () => {
  const dir = folder();
  const a = JSON.parse((await purr(["ask", dir, "Remember the word: kiwi", "--direct", "--json"])).out);
  expect(a.how).toBe("new session");
  expect(a.reply).toContain("resumed no");
  // the new session is recorded as an agent's, run direct on this computer (origins.json, the Sessions page's who)
  const origins = JSON.parse(readFileSync(join(home, "data", "origins.json"), "utf8"));
  expect(origins[a.session]).toMatchObject({ origin: "agent", via: "direct", by: "local" });
  const b = JSON.parse((await purr(["ask", dir, "what word?", "--direct", "--json"])).out);
  expect(b.session).toBe(a.session);
  expect(b.reply).toContain("earlier Remember the word: kiwi");
  // --new: a fresh one beside it
  const c = JSON.parse((await purr(["ask", dir, "hi", "--direct", "--new", "--json"])).out);
  expect(c.session).not.toBe(a.session);
}, 60_000);

test("a session a herdr pane holds is never written: the newest free one is taken, --session on it is refused", async () => {
  const dir = folder([sid(3), sid(4)]);
  const held = panes([{ session: sid(4), cwd: dir }]);
  const r = await purr(["ask", dir, "hi", "--direct", "--json"], { FAKE_PANES: held });
  expect(r.code, r.err).toBe(0);
  expect(JSON.parse(r.out).session).toBe(sid(3));

  const refused = await purr(["ask", dir, "hi", "--direct", "--session", sid(4)], { FAKE_PANES: held });
  expect(refused.code).toBe(1);
  expect(refused.err).toContain(`session ${sid(4)} is open in herdr demo w1:p1: two writers would split it`);
  expect(refused.out).toBe("");
  // nothing was appended to the held session's transcript
  const file = join(claudeHome, "projects", dir.replace(/[^A-Za-z0-9]/g, "-"), `${sid(4)}.jsonl`);
  expect((await Bun.file(file).text()).trim().split("\n")).toHaveLength(1);
}, 60_000);

test("Claude Code's 'Not logged in' line is no answer: exit 3, subtype error_api", async () => {
  const dir = folder([sid(5)]);
  const r = await purr(["ask", dir, "hi", "--direct"], { FAKE_NOT_LOGGED_IN: "1" });
  expect(r.code, r.err).toBe(3);
  // (ask prints a reply that came whole, as it does through the full server; the exit code and stderr say it failed)
  expect(r.err).toContain("the reply is Claude Code's error line, not an answer · exit 3");
  const j = await purr(["ask", dir, "hi", "--direct", "--json"], { FAKE_NOT_LOGGED_IN: "1" });
  expect(j.code).toBe(3);
  const o = JSON.parse(j.out);
  expect(o.ok).toBe(false);
  expect(o.subtype).toBe("error_api");
}, 60_000);

test("a server that does not answer falls back to direct with one stderr line; --no-direct keeps the hard failure", async () => {
  const dir = folder([sid(6)]);
  const r = await purr(["ask", dir, "hi"]);
  expect(r.code, r.err).toBe(0);
  expect(r.err).toContain(`no purrbot server answers at ${dead}: running direct`);
  expect(r.out).toContain("heard: hi");
  // talk too: typing into a pane needs the server, so it asks a session no pane holds
  const t = await purr(["talk", dir, "hello"]);
  expect(t.code, t.err).toBe(0);
  expect(t.out).toContain(`heard: hello · session ${sid(6)}`);

  const hard = await purr(["ask", dir, "hi", "--no-direct"]);
  expect(hard.code).toBe(1);
  expect(hard.err).toContain(`no purrbot server answers at ${dead}`);
  expect(hard.out).toBe("");
}, 60_000);

test("the folder's .envrc is loaded through direnv exec", async () => {
  const dir = folder([sid(7)], true);
  const r = await purr(["ask", dir, "hi", "--direct", "--json"]);
  expect(r.code, r.err).toBe(0);
  expect(JSON.parse(r.out).reply).toContain("envrc loaded");
}, 60_000);

test("purrbot-lite: /api/info says lite, POST /api/turn streams the turn, ask through it resumes the newest session", async () => {
  const dir = folder([sid(8)]);
  const lite = Bun.spawn([process.execPath, join(root, "bin", "purrbot-lite.ts"), "--port", "0"], { cwd: root, env: env(), stdout: "pipe", stderr: "pipe" });
  try {
    const reader = lite.stdout.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    const url = first.match(/http:\/\/127\.0\.0\.1:\d+/)![0];
    const info = (await (await fetch(`${url}/api/info`)).json()) as { lite: boolean };
    expect(info.lite).toBe(true);

    // the raw stream: the same TurnEvent lines as the full server
    const res = await fetch(`${url}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "raw", cwd: dir, sessionId: sid(8) }) });
    expect(res.headers.get("content-type")).toBe("application/x-ndjson");
    const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(events.map((e) => e.type)).toEqual(["init", "phase", "delta", "delta", "assistant", "result"]);
    expect(events.at(-1)).toMatchObject({ subtype: "success", sessionId: sid(8) });

    // a session that is not this folder's: 400 before any stream
    const held = await fetch(`${url}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "x", cwd: dir, sessionId: sid(9) }) });
    expect(held.status).toBe(400); // not a session of this folder
    const r = await purr(["ask", dir, "through lite", "--json"], { PURRBOT_URL: url });
    expect(r.code, r.err).toBe(0);
    const o = JSON.parse(r.out);
    expect(o.engine).toBe("lite");
    expect(o.session).toBe(sid(8));
    expect(o.reply).toContain("heard: through lite");
    expect(r.err).not.toContain("running direct");
  } finally {
    lite.kill();
  }
}, 60_000);

test("purrbot-lite refuses a session a herdr pane holds with 409 and the writer", async () => {
  const dir = folder([sid(1)]);
  const lite = Bun.spawn([process.execPath, join(root, "bin", "purrbot-lite.ts"), "--port", "0"], { cwd: root, env: env({ FAKE_PANES: panes([{ session: sid(1), cwd: dir }]) }), stdout: "pipe", stderr: "pipe" });
  try {
    const first = new TextDecoder().decode((await lite.stdout.getReader().read()).value);
    const url = first.match(/http:\/\/127\.0\.0\.1:\d+/)![0];
    const res = await fetch(`${url}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "x", cwd: dir, sessionId: sid(1) }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ writer: { by: "herdr", pane: "w1:p1", hsession: "demo" } });
    // and the transcript was not touched
    const pdir = join(claudeHome, "projects", dir.replace(/[^A-Za-z0-9]/g, "-"));
    expect(readdirSync(pdir)).toEqual([`${sid(1)}.jsonl`]);
  } finally {
    lite.kill();
  }
}, 60_000);

test("help names --direct and --no-direct for ask and talk", async () => {
  for (const c of ["ask", "talk"]) {
    const r = await purr(["help", c]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("--direct");
    expect(r.out).toContain("--no-direct");
  }
}, 60_000);
