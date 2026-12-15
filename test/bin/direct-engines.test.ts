// Direct turns on every engine (server/lite/engines.ts): `purrbot ask --direct --engine codex|thclaws` and
// purrbot-lite's POST /api/turn with engine, plus the stale herdr label check for Claude. Every engine is a stand-in
// on PATH (test/fixtures/fake-*-direct.ts), never a model; herdr and direnv are stand-ins too. HOME, CLAUDE_CONFIG_DIR,
// CODEX_HOME and purrbot's folders are under a temp folder, and PURRBOT_URL is a dead port: nothing of this machine is
// read or written.
import { afterAll, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-engines-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const home = join(tmp, "home");
const claudeHome = join(home, ".claude");
const codexHome = join(home, ".codex");
mkdirSync(home);

const bin = join(tmp, "bin");
mkdirSync(bin);
const sh = (name: string, body: string) => {
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
const fixture = (f: string) => `exec "${process.execPath}" "${join(root, "test", "fixtures", f)}" "$@"`;
sh("claude", fixture("fake-claude-direct.ts"));
sh("codex", fixture("fake-codex-direct.ts"));
sh("thclaws", fixture("fake-thclaws-direct.ts"));
sh(
  "herdr",
  `case "$*" in
  "session list") printf 'NAME STATUS\\ndemo running\\n' ;;
  *"agent list"*) printf '%s' "$FAKE_PANES" ;;
  *"process-info"*) printf '%s' "$FAKE_PROCESS_INFO" ;;
  *"workspace list"*) printf '{"result":{"workspaces":[]}}' ;;
esac`,
);
sh("direnv", `[ "$1" = exec ] || exit 1; shift 2; FAKE_ENVRC=loaded exec "$@"`);
const PATH = `${bin}:${dirname(process.execPath)}:${process.env.PATH}`;

let n = 0;
function folder(envrc = false): string {
  const dir = join(tmp, `repo-${++n}`);
  mkdirSync(dir);
  if (envrc) writeFileSync(join(dir, ".envrc"), "export X=1\n");
  return dir;
}
type Pane = { session: string; cwd: string; agent?: string };
const panes = (held: Pane[]) =>
  JSON.stringify({ result: { agents: held.map((h, i) => ({ agent: h.agent ?? "claude", agent_session: { kind: "id", value: h.session }, pane_id: `w1:p${i + 1}`, agent_status: "idle", cwd: h.cwd })) } });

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
    CODEX_HOME: codexHome,
    PATH,
    PURRBOT_URL: dead,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: join(home, "cli.json"),
    FAKE_PANES: panes([]),
    FAKE_PROCESS_INFO: "",
    NO_COLOR: "1",
    ...extra,
  };
  for (const k of ["PURRBOT_CLAUDE", "PURRBOT_CODEX", "THCLAWS_BIN", "CLAUDECODE", "ZAI_API_KEY", "PURRBOT_PLUGIN_DIRS"]) delete e[k];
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
const logOf = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

test("codex: a new session, then the next ask resumes it and remembers; its own rollout file is the transcript", async () => {
  const dir = folder();
  const log = join(tmp, "codex-1.log");
  const a = await purr(["ask", dir, "Remember the word: mango", "--direct", "--engine", "codex", "--json"], { FAKE_CODEX_LOG: log });
  expect(a.code, a.err).toBe(0);
  const o = JSON.parse(a.out);
  expect(o).toMatchObject({ ok: true, engine: "direct:codex", how: "new session", subtype: "success" });
  expect(o.reply).toContain("resumed no");
  expect(o.file).toContain(join(".codex", "sessions"));
  expect(o.file).toEndWith(`-${o.session}.jsonl`);

  const b = await purr(["ask", dir, "what word?", "--direct", "--engine", "codex", "--json"], { FAKE_CODEX_LOG: log });
  expect(b.code, b.err).toBe(0);
  const p = JSON.parse(b.out);
  expect(p.how).toBe("resume newest session in folder");
  expect(p.session).toBe(o.session);
  expect(p.reply).toContain("resumed yes · earlier Remember the word: mango");
  // the argv: no sandbox flag (the user's own config decides), never the bypass, resume <id>, prompt on stdin
  const runs = logOf(log);
  expect(runs[0].argv).toEqual(["exec", "--skip-git-repo-check", "--json", "-"]);
  expect(runs[1].argv).toEqual(["exec", "--skip-git-repo-check", "resume", o.session, "--json", "-"]);
  expect(runs[1].cwd).toBe(dir);
  // text mode prints the reply on stdout, the warning item stays out of it
  const t = await purr(["ask", dir, "again", "--direct", "--engine", "codex"]);
  expect(t.code, t.err).toBe(0);
  expect(t.out.trim()).toStartWith("heard: again · session " + o.session);
  expect(t.err).toContain("engine direct:codex");
}, 60_000);

test("codex: --ask, --edits and --skip pick the sandbox; the bypass flag only with --skip", async () => {
  const dir = folder();
  const log = join(tmp, "codex-2.log");
  for (const f of ["--ask", "--edits", "--skip"]) {
    const r = await purr(["ask", dir, "hi", "--direct", "--engine", "codex", "--new", f], { FAKE_CODEX_LOG: log });
    expect(r.code, r.err).toBe(0);
  }
  const [ask, edits, skip] = logOf(log).map((x) => x.argv as string[]);
  expect(ask.slice(0, 3)).toEqual(["exec", "-s", "read-only"]);
  expect(edits.slice(0, 3)).toEqual(["exec", "-s", "workspace-write"]);
  expect(skip.slice(0, 2)).toEqual(["exec", "--dangerously-bypass-approvals-and-sandbox"]);
  expect([...ask, ...edits].join(" ")).not.toContain("dangerously");
}, 60_000);

test("codex not logged in is no answer: exit 3, error_api, its own words", async () => {
  const dir = folder();
  const r = await purr(["ask", dir, "hi", "--direct", "--engine", "codex", "--json"], { FAKE_CODEX_NOT_LOGGED_IN: "1" });
  expect(r.code, r.err).toBe(3);
  const o = JSON.parse(r.out);
  expect(o).toMatchObject({ ok: false, subtype: "error_api" });
  expect(o.reply).toContain("Not logged in. Run `codex login`");
}, 60_000);

test("codex: a session a herdr codex pane holds is refused with --session, and skipped for the newest", async () => {
  const dir = folder();
  const first = JSON.parse((await purr(["ask", dir, "one", "--direct", "--engine", "codex", "--json"])).out);
  const second = JSON.parse((await purr(["ask", dir, "two", "--direct", "--engine", "codex", "--new", "--json"])).out);
  const held = panes([{ session: second.session, cwd: dir, agent: "codex" }]);
  const r = await purr(["ask", dir, "three", "--direct", "--engine", "codex", "--session", second.session], { FAKE_PANES: held });
  expect(r.code).toBe(1);
  expect(r.err).toContain(`session ${second.session} is open in herdr demo w1:p1: two writers would split it`);
  const free = JSON.parse((await purr(["ask", dir, "four", "--direct", "--engine", "codex", "--json"], { FAKE_PANES: held })).out);
  expect(free.session).toBe(first.session);
}, 60_000);

test("thclaws (a plugin's direct engine): new session, resume remembers, read-only tools unless asked, .envrc loaded", async () => {
  const dir = folder(true);
  const log = join(tmp, "th-1.log");
  const a = await purr(["ask", dir, "Remember the word: kiwi", "--direct", "--engine", "thclaws", "--json"], { FAKE_THCLAWS_LOG: log });
  expect(a.code, a.err).toBe(0);
  const o = JSON.parse(a.out);
  expect(o).toMatchObject({ ok: true, engine: "direct:thclaws", how: "new session" });
  expect(o.session).toStartWith("sess-");
  expect(o.reply).toContain("envrc loaded");
  expect(o.file).toBe(join(dir, ".thclaws", "state", "sessions", `${o.session}.jsonl`));
  const b = JSON.parse((await purr(["ask", dir, "what word?", "--direct", "--engine", "thclaws", "--json"], { FAKE_THCLAWS_LOG: log })).out);
  expect(b.session).toBe(o.session);
  expect(b.reply).toContain("resumed yes · earlier Remember the word: kiwi");
  const runs = logOf(log);
  expect(runs[0].args.join(" ")).toContain("--allowed-tools Read,Ls,Glob,Grep,TodoWrite");
  expect(runs[0].args).not.toContain("--accept-all");
  expect(runs[1].args.join(" ")).toContain(`--resume ${o.session}`);
  const skip = await purr(["ask", dir, "x", "--direct", "--engine", "thclaws", "--new", "--skip"], { FAKE_THCLAWS_LOG: log });
  expect(skip.code, skip.err).toBe(0);
  expect(logOf(log)[2].args).toContain("--accept-all");
}, 60_000);

test("thclaws with no key is no answer: exit 3, error_api", async () => {
  const dir = folder();
  const r = await purr(["ask", dir, "hi", "--direct", "--engine", "thclaws", "--json"], { FAKE_THCLAWS_NO_KEY: "1" });
  expect(r.code, r.err).toBe(3);
  const o = JSON.parse(r.out);
  expect(o.subtype).toBe("error_api");
  expect(o.reply).toContain("no API key found for provider 'anthropic'");
}, 60_000);

test("an engine that does not exist is refused with the list of those that do", async () => {
  const r = await purr(["ask", folder(), "hi", "--direct", "--engine", "nope"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain('no direct engine "nope": claude, codex, thclaws');
}, 60_000);

test("a stale herdr label does not refuse a Claude session: the pane's live claude (its registry entry) says which one it writes", async () => {
  const dir = folder();
  const a = JSON.parse((await purr(["ask", dir, "first", "--direct", "--json"])).out);
  // herdr labels the pane with a's session, but the pane's claude (pid 4242) writes another one
  const held = panes([{ session: a.session, cwd: dir }]);
  const info = JSON.stringify({ result: { process_info: { pane_id: "w1:p1", shell_pid: 4241, foreground_process_group_id: 4242, foreground_processes: [{ pid: 4242, name: "2.1.347" }] } } });
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  writeFileSync(join(claudeHome, "sessions", "4242.json"), JSON.stringify({ pid: 4242, sessionId: "99999999-0000-4000-8000-000000000000", cwd: dir, kind: "interactive" }));
  const ok = await purr(["ask", dir, "second", "--direct", "--session", a.session, "--json"], { FAKE_PANES: held, FAKE_PROCESS_INFO: info });
  expect(ok.code, ok.err).toBe(0);
  expect(JSON.parse(ok.out).reply).toContain("resumed yes");
  // the registry says the pane really writes it: refused
  writeFileSync(join(claudeHome, "sessions", "4242.json"), JSON.stringify({ pid: 4242, sessionId: a.session, cwd: dir, kind: "interactive" }));
  const no = await purr(["ask", dir, "third", "--direct", "--session", a.session], { FAKE_PANES: held, FAKE_PROCESS_INFO: info });
  expect(no.code).toBe(1);
  expect(no.err).toContain("two writers would split it");
  // no process info at all (an older herdr): the label stands, as before
  const old = await purr(["ask", dir, "fourth", "--direct", "--session", a.session], { FAKE_PANES: held });
  expect(old.code).toBe(1);
}, 60_000);

test("a Claude session a live claude writes with no herdr label naming it (a terminal) is refused too", async () => {
  const dir = folder();
  const a = JSON.parse((await purr(["ask", dir, "first", "--direct", "--json"])).out);
  // the registry entry of a live process (this test runner's pid stands in for a terminal's claude)
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  const entry = join(claudeHome, "sessions", `${process.pid}.json`);
  writeFileSync(entry, JSON.stringify({ pid: process.pid, sessionId: a.session, cwd: dir, kind: "interactive" }));
  try {
    const no = await purr(["ask", dir, "second", "--direct", "--session", a.session]);
    expect(no.code).toBe(1);
    expect(no.err).toContain(`a live claude process (pid ${process.pid}) outside herdr: two writers would split it`);
    // and the newest free session is another one: a new session starts
    const fresh = JSON.parse((await purr(["ask", dir, "third", "--direct", "--json"])).out);
    expect(fresh.how).toBe("new session");
    expect(fresh.session).not.toBe(a.session);
  } finally {
    rmSync(entry);
  }
}, 60_000);

test("purrbot-lite runs a turn on the engine the request names, and lists its engines", async () => {
  const dir = folder();
  const lite = Bun.spawn([process.execPath, join(root, "bin", "purrbot-lite.ts"), "--port", "0"], { cwd: root, env: env(), stdout: "pipe", stderr: "pipe" });
  try {
    const first = new TextDecoder().decode((await lite.stdout.getReader().read()).value);
    const url = first.match(/http:\/\/127\.0\.0\.1:\d+/)![0];
    const info = (await (await fetch(`${url}/api/info`)).json()) as { engines: { id: string; ok: boolean; from: string }[] };
    expect(info.engines.map((e) => [e.id, e.ok, e.from])).toEqual([
      ["claude", true, "builtin"],
      ["codex", true, "builtin"],
      ["thclaws", true, "plugin"],
    ]);
    const res = await fetch(`${url}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "raw", cwd: dir, engine: "codex" }) });
    const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(events.map((e) => e.type)).toEqual(["init", "phase", "assistant", "user", "phase", "delta", "assistant", "result"]);
    expect(events.at(-1)).toMatchObject({ subtype: "success" });
    // ask through lite with --engine: the session is picked here, from Codex's files, and resumed there
    const r = await purr(["ask", dir, "through lite", "--engine", "codex", "--json"], { PURRBOT_URL: url });
    expect(r.code, r.err).toBe(0);
    const o = JSON.parse(r.out);
    expect(o.engine).toBe("lite:codex");
    expect(o.session).toBe(events[0].sessionId);
    expect(o.reply).toContain("resumed yes · earlier raw");
    const bad = await fetch(`${url}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "x", cwd: dir, engine: "nope" }) });
    expect(bad.status).toBe(400);
  } finally {
    lite.kill();
  }
}, 60_000);

test("talk remembers its session per engine: a Codex talk never continues the Claude one", async () => {
  const dir = folder();
  const c = await purr(["talk", dir, "claude side", "--direct"]);
  expect(c.code, c.err).toBe(0);
  const x1 = await purr(["talk", dir, "codex side", "--direct", "--engine", "codex"]);
  expect(x1.code, x1.err).toBe(0);
  const x2 = await purr(["talk", dir, "codex again", "--direct", "--engine", "codex"]);
  expect(x2.out).toContain("earlier codex side");
  const c2 = await purr(["talk", dir, "claude again", "--direct"]);
  expect(c2.out).toContain("earlier claude side");
  const cfg = JSON.parse(readFileSync(join(home, "cli.json"), "utf8")) as { talk: Record<string, string> };
  expect(Object.keys(cfg.talk).sort()).toEqual([`local|${dir}`, `local|${dir}|codex`]);
}, 60_000);
