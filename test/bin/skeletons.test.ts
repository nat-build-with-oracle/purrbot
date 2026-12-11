// purrbot skeletons: the herdr spaces sleep leaves with no agent, and closing them.
// Part 1 runs the module against a stand-in herdr (a function). Part 2 runs the real CLI with a fake `herdr` first on
// its PATH, whose state is a JSON file under a temp folder: no herdr session of this machine is read or closed.
import { afterAll, beforeEach, describe as group, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { closeSkeletons, describePane, type HerdrRun, listSkeletons, pick } from "../../bin/cli/skeletons";

// pids above macOS's limit (99998): lsof never finds a real process for them
const PID = (n: number) => 900_000 + n;
const idle = (shell: number) => ({ shell_pid: shell, foreground_process_group_id: shell, foreground_processes: [{ pid: shell, name: "zsh", argv0: "-zsh", cmdline: "-zsh" }] });
const running = (shell: number, procs: { pid: number; argv?: string[]; argv0?: string; name?: string }[], lead = procs[0].pid) => ({
  shell_pid: shell,
  foreground_process_group_id: lead,
  foreground_processes: procs.map((p) => ({ name: p.name ?? "node", ...p, cmdline: p.argv?.join(" ") })),
});
const repo = (key: string, linked: boolean, path: string) => ({ checkout_path: path, is_linked_worktree: linked, repo_key: `${key}/.git`, repo_name: "nexus", repo_root: key });

/** one herdr session as the fake knows it: spaces, panes, and each pane's foreground processes */
const world = () => ({
  workspaces: [
    { workspace_id: "w1", label: "purrbot", worktree: repo("/r/purrbot", false, "/r/purrbot") },
    { workspace_id: "w2", label: "sandbox" },
    { workspace_id: "w3", label: "nexus-oracle", worktree: repo("/r/nexus", false, "/r/nexus") },
    { workspace_id: "w4", label: "chuck-steak-3d", worktree: repo("/r/nexus", true, "/r/nexus/wt/chuck") },
    { workspace_id: "w5", label: "tui-demo" },
    { workspace_id: "w6", label: "glm-oracle" },
    { workspace_id: "w7", label: "live-server" },
  ],
  panes: [
    { pane_id: "w1:p1", workspace_id: "w1", agent: "claude", agent_status: "working", cwd: "/r/purrbot" },
    { pane_id: "w1:p2", workspace_id: "w1", agent: null, cwd: "/r/purrbot" },
    { pane_id: "w2:p1", workspace_id: "w2", agent: null, cwd: "/home/sandbox" },
    { pane_id: "w3:p1", workspace_id: "w3", agent: null, cwd: "/r/nexus" },
    { pane_id: "w4:p3", workspace_id: "w4", agent: null, cwd: "/r/nexus/wt/chuck/public" },
    { pane_id: "w5:p1", workspace_id: "w5", agent: null, cwd: "/tmp/peer-tui" },
    { pane_id: "w5:p5", workspace_id: "w5", agent: null, cwd: "/tmp/peer-tui" },
    { pane_id: "w6:p1", workspace_id: "w6", agent: "codex", agent_status: "idle", cwd: "/r/glm" },
    { pane_id: "w6:p2", workspace_id: "w6", agent: null, cwd: "/r/glm" },
    { pane_id: "w7:p1", workspace_id: "w7", agent: null, cwd: "/r/purrbot" },
  ],
  procs: {
    "w1:p2": idle(PID(10)),
    "w2:p1": idle(PID(20)),
    "w3:p1": idle(PID(30)),
    "w4:p3": running(PID(40), [{ pid: PID(41), name: "Python", argv: ["/opt/homebrew/Cellar/python/3.14/Python.app/Contents/MacOS/Python", "-m", "http.server", "8382"] }]),
    "w5:p1": running(PID(50), [{ pid: PID(51), name: "tail", argv: ["tail", "-n", "20", "-f", "/tmp/peer-tui/chat.log"] }]),
    // a pipe: tee leads the foreground group, cloudflared is the command that matters
    "w5:p5": running(
      PID(55),
      [
        { pid: PID(56), name: "tee", argv: ["tee", "named.log"] },
        { pid: PID(57), name: "cloudflared", argv: ["cloudflared", "tunnel", "run", "peer-tui"] },
      ],
      PID(56),
    ),
    "w6:p2": idle(PID(60)),
    "w7:p1": running(PID(70), [{ pid: PID(71), name: "bun", argv: ["/usr/local/bin/bun", "/r/purrbot/server.ts"] }]),
  } as Record<string, unknown>,
});
type World = ReturnType<typeof world>;

/** a stand-in for herdr over one or more worlds; every call is written down */
function stand(worlds: Record<string, World | "down">) {
  const calls: string[] = [];
  const run: HerdrRun = (hs, args) => {
    calls.push(`${hs} ${args.join(" ")}`);
    const w = worlds[hs];
    const ok = (o: unknown) => ({ ok: true, out: JSON.stringify(o), err: "" });
    const no = (code: string, message: string) => ({ ok: false, out: "", err: JSON.stringify({ error: { code, message } }) });
    if (!w || w === "down") return no("server_unavailable", `herdr session ${hs} is not running`);
    const a = args.join(" ");
    if (a === "workspace list") return ok({ result: { workspaces: w.workspaces } });
    if (a === "pane list") return ok({ result: { panes: w.panes } });
    if (args[0] === "pane" && args[1] === "process-info") return ok({ result: { process_info: w.procs[args[3]] } });
    if (args[0] === "workspace" && args[1] === "close") {
      const ws = w.workspaces.find((x) => x.workspace_id === args[2]);
      if (!ws) return no("workspace_not_found", `no workspace ${args[2]}`);
      const main = ws.worktree && !ws.worktree.is_linked_worktree;
      if (main && w.workspaces.some((x) => x.worktree?.is_linked_worktree && x.worktree.repo_key === ws.worktree!.repo_key)) return no("workspace_group_close_required", "close its worktree workspaces first");
      w.workspaces = w.workspaces.filter((x) => x.workspace_id !== args[2]);
      w.panes = w.panes.filter((p) => p.workspace_id !== args[2]);
      return ok({ result: {} });
    }
    return no("unknown", a);
  };
  return { run, calls };
}

group("describePane", () => {
  test("a shell at its prompt is idle; herdr saying nothing is never called idle", () => {
    expect(describePane(idle(5))).toEqual({ idle: true, runs: "idle shell", pids: [], server: false });
    expect(describePane(null).idle).toBe(false);
  });
  test("the command, short: paths cut, the pipe's tee and vite's esbuild passed over", () => {
    expect(describePane(world().procs["w4:p3"] as never).runs).toBe("python -m http.server 8382");
    expect(describePane(world().procs["w5:p5"] as never).runs).toBe("cloudflared tunnel run peer-tui");
    const vite = running(1, [
      { pid: 2, name: "esbuild", argv: ["/s/node_modules/@esbuild/darwin-arm64/bin/esbuild", "--service=0.28.2", "--ping"] },
      { pid: 3, name: "node", argv: ["/opt/homebrew/bin/node", "/s/node_modules/.bin/vite", "--port", "8997"] },
      { pid: 4, name: "node", argv0: "npm exec vite --port 8997" }, // herdr gives only a title for npm
    ], 4);
    const d = describePane(vite as never);
    expect(d.runs).toBe("npm exec vite --port 8997"); // the command the shell started leads the group
    expect(d.pids).toEqual([2, 3, 4]);
  });
});

group("listSkeletons", () => {
  test("spaces with no agent pane, each pane with what it runs and its ports", () => {
    const { run } = stand({ s: world() });
    const f = listSkeletons(["s"], run, {}, (pids) => new Map(pids.includes(PID(41)) ? [[PID(41), [8382]]] : []));
    expect(f.skeletons.map((s) => s.id)).toEqual(["w2", "w3", "w4", "w5", "w7"]); // w1 has a claude, w6 a codex
    const chuck = f.skeletons.find((s) => s.id === "w4")!;
    expect(chuck.panes).toEqual([{ pane: "w4:p3", cwd: "/r/nexus/wt/chuck/public", idle: false, runs: "python -m http.server 8382", pids: [PID(41)], ports: [8382] }]);
    expect(chuck.linked).toBe(true);
    expect(f.skeletons.find((s) => s.id === "w3")!.worktrees).toEqual([{ id: "w4", label: "chuck-steak-3d" }]);
    expect(f.spaces.find((s) => s.id === "w6")!.agents).toEqual(["w6:p1 codex idle"]);
  });
  test("kept: the space this command runs in, and the one running the purrbot server", () => {
    const { run } = stand({ s: world() });
    const f = listSkeletons(["s"], run, { hsession: "s", workspace: "w2" });
    expect(f.skeletons.find((s) => s.id === "w2")!.keep).toBe("this command runs in it");
    expect(f.skeletons.find((s) => s.id === "w7")!.keep).toBe("it runs the purrbot server");
    expect(f.skeletons.find((s) => s.id === "w5")!.keep).toBeNull();
  });
  test("a herdr session that does not answer is an error line, the others still listed", () => {
    const { run } = stand({ s: world(), gone: "down" });
    const f = listSkeletons(["gone", "s"], run);
    expect(f.errors).toEqual(["herdr session gone: herdr session gone is not running"]);
    expect(f.skeletons.length).toBe(5);
  });
});

group("pick", () => {
  const f = () => listSkeletons(["s"], stand({ s: world() }).run, { hsession: "s", workspace: "w2" });
  test("no names: every skeleton that is not kept", () => {
    expect(pick([], f()).chosen.map((s) => s.id)).toEqual(["w3", "w4", "w5"]);
  });
  test("by workspace id, by label, by a unique start of a label", () => {
    const r = pick(["W5", "Nexus-Oracle", "chuck"], f());
    expect(r.problems).toEqual([]);
    expect(r.chosen.map((s) => s.id)).toEqual(["w5", "w3", "w4"]);
  });
  test("refused: an agent's space, a kept one, an unknown name, an ambiguous start", () => {
    const r = pick(["glm-oracle", "sandbox", "live", "nope", "nexus"], { ...f(), spaces: [...f().spaces, { hsession: "s", id: "w9", label: "nexus-lab", agents: [], repo: null, linked: false }] });
    expect(r.problems).toEqual([
      "glm-oracle (w6) is not a skeleton: an agent is open in it (w6:p1 codex idle)",
      "sandbox (w2) stays open: this command runs in it",
      "live-server (w7) stays open: it runs the purrbot server",
      'no herdr space named "nope" in s',
      '"nexus" matches 2 spaces: nexus-oracle (s w3), nexus-lab (s w9)',
    ]);
  });
});

group("closeSkeletons", () => {
  test("a worktree's space before its repo's main space; each says what it stopped", () => {
    const s = stand({ s: world() });
    const f = listSkeletons(["s"], s.run, {}, () => new Map([[PID(41), [8382]]]));
    const r = closeSkeletons(pick(["nexus-oracle", "chuck-steak-3d", "tui-demo"], f).chosen, s.run);
    expect(r.map((x) => `${x.id} ${x.result}`)).toEqual(["w4 closed", "w3 closed", "w5 closed"]);
    expect(r[0].stopped).toEqual(["python -m http.server 8382 :8382"]);
    expect(r[2].stopped).toEqual(["tail -n 20 -f chat.log", "cloudflared tunnel run peer-tui"]);
    expect(s.calls.filter((c) => c.includes("close"))).toEqual(["s workspace close w4", "s workspace close w3", "s workspace close w5"]);
  });
  test("a main space whose worktree space stays open is skipped, never closed with --group", () => {
    const s = stand({ s: world() });
    const r = closeSkeletons(pick(["nexus-oracle"], listSkeletons(["s"], s.run)).chosen, s.run);
    expect(r).toEqual([{ hsession: "s", id: "w3", label: "nexus-oracle", stopped: [], result: "skipped", why: "its worktree spaces stay open: chuck-steak-3d (herdr closes a repo's main space only after them)" }]);
    expect(s.calls.some((c) => c.includes("close"))).toBe(false);
  });
  test("herdr is asked again: an agent opened since the list, or a space already gone, is skipped", () => {
    const w = world();
    const s = stand({ s: w });
    const chosen = pick(["sandbox", "tui-demo"], listSkeletons(["s"], s.run)).chosen;
    w.panes.push({ pane_id: "w2:p9", workspace_id: "w2", agent: "claude", agent_status: "idle", cwd: "/home/sandbox" });
    w.workspaces = w.workspaces.filter((x) => x.workspace_id !== "w5");
    const r = closeSkeletons(chosen, s.run);
    expect(r.map((x) => `${x.id} ${x.result}: ${x.why}`)).toEqual(["w2 skipped: an agent opened in it since the list (w2:p9 claude)", "w5 skipped: already closed"]);
    expect(s.calls.some((c) => c.includes("close"))).toBe(false);
  });
  test("herdr refusing a close is a failure with herdr's own words", () => {
    const s = stand({ s: world() });
    const chosen = pick(["sandbox"], listSkeletons(["s"], s.run)).chosen;
    const refuse: HerdrRun = (hs, args) => (args[1] === "close" ? { ok: false, out: "", err: JSON.stringify({ error: { code: "busy", message: "workspace is busy" } }) } : s.run(hs, args));
    expect(closeSkeletons(chosen, refuse)).toEqual([{ hsession: "s", id: "w2", label: "sandbox", stopped: [], result: "failed", why: "workspace is busy" }]);
  });
});

// ── the CLI, with a fake herdr on PATH
const root = join(import.meta.dir, "..", "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-skeletons-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const bin = join(tmp, "bin");
const state = join(tmp, "herdr-state.json");
const log = join(tmp, "herdr-calls.log");
mkdirSync(bin);
writeFileSync(
  join(bin, "herdr"),
  `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const all = JSON.parse(readFileSync(${JSON.stringify(state)}, "utf8"));
let args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(" ") + "\\n");
let hs = "default";
if (args[0] === "--session") (hs = args[1]), (args = args.slice(2));
const say = (o) => console.log(JSON.stringify(o));
const no = (code, message) => (console.error(JSON.stringify({ error: { code, message } })), process.exit(1));
if (args.join(" ") === "session list") {
  console.log("name     status   directory");
  for (const n of Object.keys(all)) console.log(n + "  running  /x/" + n);
  process.exit(0);
}
const w = all[hs];
if (!w) no("server_unavailable", "herdr session " + hs + " is not running");
const a = args.join(" ");
if (a === "workspace list") say({ result: { workspaces: w.workspaces } });
else if (a === "pane list") say({ result: { panes: w.panes } });
else if (args[0] === "pane" && args[1] === "process-info") say({ result: { process_info: w.procs[args[3]] } });
else if (args[0] === "workspace" && args[1] === "close") {
  const ws = w.workspaces.find((x) => x.workspace_id === args[2]);
  if (!ws) no("workspace_not_found", "no workspace " + args[2]);
  w.workspaces = w.workspaces.filter((x) => x.workspace_id !== args[2]);
  w.panes = w.panes.filter((p) => p.workspace_id !== args[2]);
  writeFileSync(${JSON.stringify(state)}, JSON.stringify(all));
  say({ result: {} });
} else no("unknown", a);
`,
);
chmodSync(join(bin, "herdr"), 0o755);
beforeEach(() => {
  writeFileSync(state, JSON.stringify({ team: world(), other: world() }));
  writeFileSync(log, "");
});

async function cli(args: string[], env: Record<string, string> = {}) {
  const home = join(tmp, "home");
  mkdirSync(home, { recursive: true });
  const e: Record<string, string | undefined> = {
    ...process.env,
    PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin`,
    HOME: home,
    PURRBOT_URL: "http://127.0.0.1:9", // nothing listens: skeletons asks herdr, never the server
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: join(home, "cli.json"),
    NO_COLOR: "1",
  };
  for (const k of Object.keys(e)) if (k.startsWith("HERDR_")) delete e[k]; // the child is no herdr pane of ours
  Object.assign(e, env);
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), "skeletons", ...args], { cwd: root, env: e, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code, out, err, calls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [] };
}

test("cli: lists the skeletons of the herdr session it runs in, closing nothing", async () => {
  const r = await cli([], { HERDR_SESSION: "team", HERDR_WORKSPACE_ID: "w2" });
  expect(r.code, r.err).toBe(0);
  expect(r.out).toContain("herdr session team: 5 spaces with no agent left");
  expect(r.out).toContain("sandbox  w2 · 1 pane  · stays open: this command runs in it");
  expect(r.out).toContain("nexus-oracle  w3 · 1 pane  · closes after its worktree space chuck-steak-3d");
  expect(r.out).toContain("w5:p5    cloudflared tunnel run peer-tui");
  expect(r.out).toContain("live-server  w7 · 1 pane  · stays open: it runs the purrbot server");
  expect(r.calls.every((c) => c.startsWith("--session team "))).toBe(true); // only its own herdr session
  expect(r.calls.some((c) => c.includes("close"))).toBe(false);
}, 30_000);

test("cli: --close closes every skeleton not kept, worktree spaces first", async () => {
  const r = await cli(["--close", "--json"], { HERDR_SESSION: "team", HERDR_WORKSPACE_ID: "w2" });
  expect(r.code, r.err).toBe(0);
  const o = JSON.parse(r.out);
  expect(o.ok).toBe(true);
  expect(o.closed.map((c: { id: string; result: string }) => `${c.id} ${c.result}`)).toEqual(["w4 closed", "w3 closed", "w5 closed"]);
  expect(r.calls.filter((c) => c.includes(" close "))).toEqual(["--session team workspace close w4", "--session team workspace close w3", "--session team workspace close w5"]);
  const left = JSON.parse(readFileSync(state, "utf8"));
  expect(left.team.workspaces.map((w: { workspace_id: string }) => w.workspace_id)).toEqual(["w1", "w2", "w6", "w7"]);
  expect(left.other.workspaces.length).toBe(7); // another herdr session is untouched
}, 30_000);

test("cli: named spaces only; a name that cannot close stops it before anything closes", async () => {
  const one = await cli(["tui-demo", "--close"], { HERDR_SESSION: "team" });
  expect(one.code, one.err).toBe(0);
  expect(one.out).toContain("closed   tui-demo (w5)  stopped tail -n 20 -f chat.log · cloudflared tunnel run peer-tui");
  expect(one.calls.filter((c) => c.includes(" close "))).toEqual(["--session team workspace close w5"]);

  writeFileSync(log, "");
  const bad = await cli(["sandbox", "glm-oracle", "--close"], { HERDR_SESSION: "team" });
  expect(bad.code).toBe(1);
  expect(bad.err).toContain("glm-oracle (w6) is not a skeleton: an agent is open in it (w6:p1 codex idle)");
  expect(bad.calls.some((c) => c.includes(" close "))).toBe(false);
}, 30_000);

test("cli: outside herdr every running session is listed; --session picks one", async () => {
  const all = await cli(["--json"]);
  expect(all.code, all.err).toBe(0);
  const o = JSON.parse(all.out);
  expect(o.hsessions).toEqual(["team", "other"]);
  expect(o.skeletons.length).toBe(10);
  const one = await cli(["--session", "other", "--json"], { HERDR_SESSION: "team" });
  expect(JSON.parse(one.out).hsessions).toEqual(["other"]);
}, 30_000);
