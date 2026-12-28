import { existsSync, realpathSync, writeFileSync } from "node:fs";
// Which Claude Code sessions are live in herdr panes right now, across every running herdr session
// (herdr runs several at once: laris-co, nexus, ...). Pane ids repeat between herdr sessions, so a live
// pane is always (herdr session, pane).
import { scratchRefusal } from "../engines/user-sandbox";
import { dlog, traced } from "../core/debug";
import { herdrEnv, machineName } from "../core/env";
import { questionOpen } from "../sessions/open-question";
import { claudeFile } from "../sessions/session-home";
import { askAt } from "./ask-menu";

export type HerdrAgent = { sessionId: string; pane: string; hsession: string; status: string; title: string; name?: string; cwd?: string; workspace?: string; branch?: string };

let cache: { at: number; agents: HerdrAgent[] } = { at: 0, agents: [] };

export function herdrSessions(): string[] {
  if (!Bun.which("herdr")) return [];
  const r = Bun.spawnSync(["herdr", "session", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
  return r.stdout
    .toString()
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c[1] === "running")
    .map((c) => c[0]);
}

// Start a herdr session headless when it is not running (Nat's step 4: "the charter starts up the session").
// Before this, a member whose charter session was down was opened in whichever session ran first: another team's
// space (found 2026-11-29: a test member of session "demo" landed in laris-co). Returns false when it did not come up.
// sessions this purrbot just brought up: herdr restores their panes by itself, re-running each pane's command WITHOUT
// the keys purrbot read from pass for it (a restored charter member answered "Not logged in", demo 2026-11-29)
export const freshSessions = new Map<string, number>();
export const isFresh = (name: string | null | undefined) => Boolean(name) && Date.now() - (freshSessions.get(name!) ?? 0) < 120_000;

export function ensureHerdrSession(name: string): boolean {
  if (!name || !/^[\w.-]{1,60}$/.test(name)) return false;
  if (herdrSessions().includes(name)) return true;
  // the new session's panes inherit this env: never purrbot's own account key, or every bot opened there would run
  // on that one account instead of the token its charter names (the charter start reads that key with pass, in the pane)
  const env = herdrEnv();
  for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "CLAUDE_TOKEN_NAME"]) delete env[k];
  // the mark of a herdr server whose login purrbot took away: a session woken or forked into one of its panes gets
  // purrbot's own token back (paneResume, #83), and nowhere else
  env.PURRBOT_HERDR = "1";
  // detached: its own process group, so a Ctrl-C or restart of purrbot does not take the team's panes down with it
  // (2026-11-29: restarting purrbot in its pane stopped governor-sim and every member in it)
  const p = Bun.spawn(["herdr", ...herdrArgs(name), "server"], { env, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  p.unref();
  for (let i = 0; i < 20; i++) {
    Bun.sleepSync(250);
    if (herdrSessions().includes(name)) return freshSessions.set(name, Date.now()), dlog("herdr.session.started", null, { name }), true;
  }
  return false;
}

// a pane of this herdr session sitting in this folder (herdr restores its panes, with their commands, when a stopped
// session's server starts again: after a reboot, Wake started a SECOND claude beside the restored one, 2026-11-29)
export function paneIn(hs: string, cwd: string): string | null {
  const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
  try {
    const p = (JSON.parse(r.stdout.toString())?.result?.panes ?? []).find((x: { cwd?: string; foreground_cwd?: string }) => x.cwd === cwd || x.foreground_cwd === cwd);
    return p?.pane_id ?? null;
  } catch {
    return null;
  }
}

export const herdrArgs = (hsession: string) => (hsession && hsession !== "default" ? ["--session", hsession] : []);

/** a pane's text without its colours */
export const bareScreen = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

/** one agent of `herdr agent list`, as far as purrbot reads it */
export type HerdrAgentRaw = { agent?: string; agent_status?: string; pane_id: string; cwd?: string; name?: string; terminal_title_stripped?: string; agent_session?: { kind?: string; value?: string } };

/**
 * What a pane with a Claude Code session is doing: herdr's word, but for one case. While a question of the model's stands
 * there with the cursor on a box, or on the line for words of one's own, herdr (0.9.5) says "done" or "idle". That pane
 * waits for a person like at any other menu, so it is "blocked": every list says so, and nothing types a message into
 * the question. The transcript tells which panes to look at, so hardly any is read.
 */
export function paneStatus(hs: string, a: HerdrAgentRaw): string {
  const status = a.agent_status ?? "unknown";
  if (status === "blocked" || !a.cwd || !a.agent_session?.value || !questionOpen(claudeFile(a.cwd, a.agent_session.value))) return status;
  const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "read", a.pane_id, "--source", "visible"], { env: herdrEnv(), stdout: "pipe", stderr: "ignore", timeout: 4000 });
  return askAt(status, bareScreen(r.stdout.toString())) ? "blocked" : status;
}

// a pane was just closed or opened by purrbot: the 3 s cache must not answer from before it (a release followed by a
// resume was refused as "live in herdr", two writers, for up to 3 s)
export function invalidateHerdrCache() {
  cache = { at: 0, agents: [] };
}

export function herdrAgents(fresh = false): HerdrAgent[] {
  if (!fresh && Date.now() - cache.at < 3000) return cache.agents;
  const agents: HerdrAgent[] = [];
  const waiting: HerdrAgent[] = [];
  for (const hs of traced("herdrSessions()", {}, () => herdrSessions())) {
    const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), "agent", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
    // workspace names, so a pane reads like a person would say it: "laris-co › viral-oracle", not "wPZ:p1"
    const wl = Bun.spawnSync(["herdr", ...herdrArgs(hs), "workspace", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
    const wsName = new Map<string, { label: string; branch?: string }>();
    try {
      for (const w of JSON.parse(wl.stdout.toString())?.result?.workspaces ?? []) wsName.set(w.workspace_id, { label: w.label, branch: w.worktree?.branch });
    } catch {}
    try {
      for (const a of JSON.parse(r.stdout.toString())?.result?.agents ?? []) {
        // a claude still at a first-run prompt (trust this folder?) has no session id yet: kept apart, so the team page
        // can say it is running and waiting, instead of "asleep" (2026-11-29: Wake all left two members there)
        if (a.agent === "claude" && a.agent_session?.kind !== "id")
          waiting.push({ sessionId: "", pane: a.pane_id, hsession: hs, status: a.agent_status ?? "unknown", title: a.terminal_title_stripped ?? "", name: a.name, cwd: a.cwd });
        if (a.agent !== "claude" || a.agent_session?.kind !== "id") continue;
        const w = wsName.get(String(a.pane_id).split(":")[0]);
        agents.push({ sessionId: a.agent_session.value, pane: a.pane_id, hsession: hs, status: paneStatus(hs, a), title: a.terminal_title_stripped ?? "", name: a.name, cwd: a.cwd, workspace: w?.label, branch: w?.branch });
      }
    } catch {
      /* that herdr session did not answer */
    }
  }
  cache = { at: Date.now(), agents };
  waitingCache = waiting;
  return agents;
}

// the same, without stopping the server: every herdr session asked at once (Bun.spawn), the same cache filled
export async function herdrAgentsAsync(): Promise<HerdrAgent[]> {
  if (Date.now() - cache.at < 3000) return cache.agents;
  const run = async (args: string[]) => {
    const p = Bun.spawn(["herdr", ...args], { env: herdrEnv(), stdout: "pipe", stderr: "pipe" });
    const t = setTimeout(() => p.kill(), 4000);
    const out = await new Response(p.stdout).text();
    await p.exited;
    clearTimeout(t);
    return out;
  };
  const sessions = (await run(["session", "list"])).split("\n").slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === "running").map((c) => c[0]);
  const agents: HerdrAgent[] = [];
  const waiting: HerdrAgent[] = [];
  await Promise.all(
    sessions.map(async (hs) => {
      const [al, wl] = await Promise.all([run([...herdrArgs(hs), "agent", "list"]), run([...herdrArgs(hs), "workspace", "list"])]);
      const wsName = new Map<string, { label: string; branch?: string }>();
      try {
        for (const w of JSON.parse(wl)?.result?.workspaces ?? []) wsName.set(w.workspace_id, { label: w.label, branch: w.worktree?.branch });
      } catch {}
      try {
        for (const a of JSON.parse(al)?.result?.agents ?? []) {
          if (a.agent === "claude" && a.agent_session?.kind !== "id")
            waiting.push({ sessionId: "", pane: a.pane_id, hsession: hs, status: a.agent_status ?? "unknown", title: a.terminal_title_stripped ?? "", name: a.name, cwd: a.cwd });
          if (a.agent !== "claude" || a.agent_session?.kind !== "id") continue;
          const w = wsName.get(String(a.pane_id).split(":")[0]);
          agents.push({ sessionId: a.agent_session.value, pane: a.pane_id, hsession: hs, status: paneStatus(hs, a), title: a.terminal_title_stripped ?? "", name: a.name, cwd: a.cwd, workspace: w?.label, branch: w?.branch });
        }
      } catch {}
    }),
  );
  cache = { at: Date.now(), agents };
  waitingCache = waiting;
  return agents;
}

// claude panes with no session id yet (at a first-run prompt), from the last herdrAgents() pass
let waitingCache: HerdrAgent[] = [];
export const herdrWaiting = () => waitingCache;

// Move sessions out of herdr: close their panes so purrbot becomes the only writer and can continue them.
// A pane whose Claude Code is still working is never closed; nothing is lost when a pane closes, because the
// conversation is in the session's JSONL.
export function moveFromHerdr(sessionIds: string[]) {
  const live = herdrAgents(true);
  const moved: { sessionId: string; pane: string; hsession: string }[] = [];
  const skipped: { sessionId: string; reason: string }[] = [];
  for (const id of sessionIds) {
    const a = live.find((x) => x.sessionId === id);
    if (!a) {
      skipped.push({ sessionId: id, reason: "not open in herdr" });
      continue;
    }
    if (a.status === "working") {
      skipped.push({ sessionId: id, reason: `still working in herdr ${a.hsession} ${a.pane}` });
      continue;
    }
    const r = Bun.spawnSync(["herdr", ...herdrArgs(a.hsession), "pane", "close", a.pane], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 6000 });
    if (r.exitCode === 0) moved.push({ sessionId: id, pane: a.pane, hsession: a.hsession });
    else skipped.push({ sessionId: id, reason: `herdr pane close failed: ${r.stderr.toString().trim().slice(0, 160)}` });
  }
  cache.at = 0;
  dlog("herdr.move", null, { moved, skipped });
  return { moved, skipped };
}

export const PANE = /^w[0-9A-Za-z]+:p[0-9A-Za-z]+$/;

// ── open a session in herdr, and show herdr in a WezTerm window ──────────────────────────────────────────
const herdrJson = (hs: string, args: string[]) => {
  const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), ...args], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
  if (r.exitCode !== 0) throw new Error(`herdr ${args.slice(0, 2).join(" ")}: ${r.stderr.toString().trim().slice(0, 200) || `exit ${r.exitCode}`}`);
  try {
    return JSON.parse(r.stdout.toString()) as { result?: Record<string, any> };
  } catch {
    return {};
  }
};

// a new herdr workspace in <cwd>, labelled, running <command> in its first pane (the pane's shell loads the
// folder's .envrc, so no credentials ever pass through argv)
// Open / Wake all already say "start this bot in this folder": answer Claude Code's first-run "trust this folder?"
// for the pane purrbot just opened (Nat 2026-11-29: four members sat at "needs you" after Wake all; "anything easier?").
// Looks at that one pane for 20 s, answers only that question, never another prompt.
export function autoTrust(hs: string, pane: string) {
  let tries = 0;
  const look = async () => {
    tries++;
    try {
      const p = Bun.spawn(["herdr", ...herdrArgs(hs), "pane", "read", pane, "--source", "recent-unwrapped", "--lines", "12"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe" });
      const text = await new Response(p.stdout).text();
      if (/trust this folder/i.test(text) && /No, exit/.test(text)) {
        Bun.spawn(["herdr", ...herdrArgs(hs), "pane", "send-keys", pane, "Down", "Enter"], { env: herdrEnv(), stdout: "ignore", stderr: "ignore" });
        dlog("herdr.autotrust", null, { hsession: hs, pane });
        return;
      }
    } catch {}
    if (tries < 10) setTimeout(look, 2000);
  };
  setTimeout(look, 1500);
}

// The name of a herdr space opened for a session (Summon, Wake, Fork): its folder, as people and maw call it
// ("pigment-oracle"). It was the session's title, and a session never renamed carries the title Claude wrote from its
// first prompt: pigment's session, begun by another oracle's message, came back as "Lawyer Oracle Discord avatar", and
// `maw hey pigment` found no agent until the space was renamed by hand (issue #82). A session in a subfolder of a repo
// takes the repo's name: the git top-level of its folder.
export function spaceLabel(cwd: string): string {
  const r = Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "ignore", timeout: 3000 });
  const top = r.exitCode === 0 ? r.stdout.toString().trim() : "";
  return (top || cwd).replace(/\/+$/, "").split("/").pop() || "session";
}

export function runInHerdr(hs: string, cwd: string, label: string, command: string) {
  // never in a person's own chat folder: a pane there runs unfenced (review 4 #1)
  const theirs = scratchRefusal(cwd);
  if (theirs) throw new Error(theirs);
  const made = herdrJson(hs, ["workspace", "create", "--cwd", cwd, "--label", label.slice(0, 60), "--no-focus"]);
  const pane = made.result?.root_pane?.pane_id as string | undefined;
  const workspace = made.result?.workspace?.workspace_id as string | undefined;
  if (!pane || !workspace) throw new Error("herdr did not return the new pane");
  herdrJson(hs, ["pane", "run", pane, command]);
  dlog("herdr.run", null, { hsession: hs, workspace, pane, command });
  autoTrust(hs, pane);
  return { hsession: hs, workspace, pane };
}

// <command> in a pane that is already there (a long-run session's own pane, restored by herdr after a restart with
// only its shell in it), so every restart does not leave one more workspace behind
export function runInPane(hs: string, pane: string, command: string) {
  herdrJson(hs, ["pane", "run", pane, command]);
  dlog("herdr.run", null, { hsession: hs, pane, command, reused: true });
  autoTrust(hs, pane);
  return { hsession: hs, workspace: pane.split(":")[0], pane };
}

// bring a herdr workspace forward and open a WezTerm window attached to that herdr session
// WezTerm's own binary: /opt/homebrew/bin/wezterm is a symlink, and wezterm looks for wezterm-gui next to the path
// it was called by, so the symlink path fails ("failed to exec /opt/homebrew/bin/wezterm-gui"). Resolve it.
function wezBin() {
  const app = "/Applications/WezTerm.app/Contents/MacOS/wezterm";
  if (existsSync(app)) return app;
  const w = Bun.which("wezterm");
  return w ? realpathSync(w) : app;
}

// the WezTerm pane whose tty runs a herdr client for this session (`herdr --session X`, `herdr session attach X`,
// a bare `herdr` = default), or null
function wezPaneFor(wez: string, hs: string): { id: number; tty: string } | null {
  const r = Bun.spawnSync([wez, "cli", "list", "--format", "json"], { stdout: "pipe", stderr: "pipe", timeout: 3000 });
  if (r.exitCode !== 0) return null;
  let panes: { pane_id: number; tty_name?: string; title?: string }[] = [];
  try {
    panes = JSON.parse(r.stdout.toString());
  } catch {
    return null;
  }
  for (const p of panes) {
    if (!p.tty_name) continue;
    const ps = Bun.spawnSync(["ps", "-o", "command=", "-t", p.tty_name.replace("/dev/", "")], { stdout: "pipe", stderr: "ignore", timeout: 2000 }).stdout.toString();
    for (const line of ps.split("\n")) {
      const m = line.trim().match(/^(?:\S*\/)?herdr(?:\s+--session\s+(\S+)|\s+session\s+attach\s+(\S+))?\s*$/);
      if (m && (m[1] ?? m[2] ?? "default") === hs) return { id: p.pane_id, tty: p.tty_name };
    }
  }
  return null;
}

// ask WezTerm itself to raise the window holding this pane: write the user var purrbot_focus into the pane's tty
// (OSC 1337 SetUserVar); ~/.wezterm.lua answers with window:focus(). wezterm cli focuses panes, not windows.
function wezFocusWindow(tty: string) {
  try {
    writeFileSync(tty, `\x1b]1337;SetUserVar=purrbot_focus=${Buffer.from(String(Date.now())).toString("base64")}\x07`);
    return true;
  } catch {
    return false;
  }
}

// bring herdr session `hs` to the front: focus the workspace in herdr, then raise the WezTerm window already attached
// to it; only when none is attached, open a new WezTerm window on it
export function showInWezterm(hs: string, workspace?: string, pane?: string) {
  hs = hs || "default";
  if (pane) {
    // one agent: herdr switches to its workspace and focuses its pane
    try {
      herdrJson(hs, ["agent", "focus", pane]);
    } catch {}
  } else if (workspace) {
    try {
      herdrJson(hs, ["workspace", "focus", workspace]);
    } catch {}
  }
  const wez = wezBin();
  const wpane = wezPaneFor(wez, hs);
  let how: "raised" | "opened" | "failed" = "raised";
  if (wpane !== null) {
    Bun.spawnSync([wez, "cli", "activate-pane", "--pane-id", String(wpane.id)], { stdout: "ignore", stderr: "ignore", timeout: 3000 });
    // raise THAT window (WezTerm has several: laris-co, nexus, ...), then make WezTerm the active app
    if (!wezFocusWindow(wpane.tty)) dlog("herdr.wezterm.raise", null, { tty: wpane.tty, error: "tty not writable" });
    Bun.spawnSync(["open", "-a", "WezTerm"], { stdout: "ignore", stderr: "ignore", timeout: 3000 });
  } else {
    const herdr = Bun.which("herdr", { PATH: herdrEnv().PATH }) ?? "herdr";
    try {
      const p = Bun.spawn([wez, "start", "--", herdr, "session", "attach", hs], { env: herdrEnv(), stdout: "ignore", stderr: "ignore", stdin: "ignore" });
      p.unref();
      how = "opened";
    } catch {
      how = "failed";
    }
  }
  dlog("herdr.wezterm", null, { hsession: hs, workspace, pane, how, wezPane: wpane?.id });
  return { hsession: hs, workspace, pane, how };
}

// ── where a session could run: every herdr session on this machine (with what is in it) and the remote ones ──
export type HerdrTarget = {
  name: string;
  status: "running" | "stopped";
  workspaces: string[]; // labels
  agents: number;
  botHere: number; // agents of the same oracle repo
  originalHere: boolean; // the session itself is live there
};
export function herdrTargets(repo: string | undefined, session: string | undefined) {
  const list = Bun.spawnSync(["herdr", "session", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 })
    .stdout.toString()
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c[0] && (c[1] === "running" || c[1] === "stopped"));
  const agents = herdrAgents(true);
  const local: HerdrTarget[] = list.map(([name, status]) => {
    let workspaces: string[] = [];
    if (status === "running")
      try {
        workspaces = (herdrJson(name, ["workspace", "list"]).result?.workspaces ?? []).map((w: { label?: string }) => w.label ?? "?");
      } catch {}
    const mine = agents.filter((a) => (a.hsession || "default") === name);
    return {
      name,
      status: status as HerdrTarget["status"],
      workspaces,
      agents: mine.length,
      botHere: repo ? mine.filter((a) => a.cwd?.includes(repo)).length : 0,
      originalHere: Boolean(session && mine.some((a) => a.sessionId === session)),
    };
  });
  const remote = Bun.spawnSync(["herdr", "machine", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 })
    .stdout.toString()
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((c) => c.length >= 4 && c[4]?.trim() === "enabled")
    .map((c) => ({ label: c[1], host: c[2], session: c[3] }));
  const pick = local.find((t) => t.originalHere) ?? local.filter((t) => t.status === "running").sort((a, b) => b.botHere - a.botHere)[0];
  return { machine: machineName(), local, remote, suggested: pick?.name ?? null };
}

// ── where a session can run, read straight from herdr (what the herdr board reads, without its server):
// local sessions from `herdr session list --json`, other machines from `herdr machine list --json`, and what is
// inside each from `herdr [--session s | --machine label] workspace list` / `agent list`, all asked at once.
const hjsonA = async (args: string[], timeout = 5000) => {
  const p = Bun.spawn(["herdr", ...args], { env: herdrEnv(), stdout: "pipe", stderr: "ignore" });
  const t = setTimeout(() => p.kill(), timeout);
  const out = await new Response(p.stdout).text();
  const code = await p.exited;
  clearTimeout(t);
  try {
    return code === 0 ? JSON.parse(out) : null;
  } catch {
    return null;
  }
};
type Target = { ref: string; machine: string; name: string; local: boolean; ok: boolean; error?: string; spaces: number; agents: number; botSpaces: string[]; originalHere: boolean };
export async function nativeTargets(repo: string | undefined, session: string | undefined) {
  const here = machineName();
  const [sl, ml] = await Promise.all([hjsonA(["session", "list", "--json"]), hjsonA(["machine", "list", "--json"])]);
  const live = herdrAgents();
  const inside = async (via: string[]) => {
    const [w, a] = await Promise.all([hjsonA([...via, "workspace", "list"]), hjsonA([...via, "agent", "list"])]);
    if (!w) return null;
    const ws = (w.result?.workspaces ?? []) as { label: string; worktree?: { checkout_path?: string; repo_name?: string } }[];
    return {
      spaces: ws.length,
      agents: (a?.result?.agents ?? []).length as number,
      botSpaces: repo ? ws.filter((x) => x.label === repo || x.worktree?.repo_name === repo || x.worktree?.checkout_path?.includes(repo)).map((x) => x.label) : [],
    };
  };
  const none = { spaces: 0, agents: 0, botSpaces: [] as string[] };
  const locals = ((sl?.sessions ?? []) as { name: string; running: boolean }[]).map(async (x): Promise<Target> => {
    const info = x.running ? await inside(herdrArgs(x.name)) : null;
    return { ref: `${here}:${x.name}`, machine: here, name: x.name, local: true, ok: x.running && Boolean(info), error: x.running ? undefined : "stopped", ...(info ?? none), originalHere: Boolean(session && live.some((a) => a.sessionId === session && (a.hsession || "default") === x.name)) };
  });
  const remotes = ((ml ?? []) as { label: string; target: string; session?: string; enabled: boolean }[])
    .filter((m) => m.enabled)
    .map(async (m): Promise<Target> => {
      const info = await inside(["--machine", m.label]);
      return { ref: m.label, machine: m.target.split("@").pop()!.split(".")[0], name: m.session || "default", local: false, ok: Boolean(info), error: info ? undefined : "not answering", ...(info ?? none), originalHere: false };
    });
  const out = await Promise.all([...locals, ...remotes]);
  const order = (t: Target) => (t.originalHere ? 0 : t.local && t.ok && t.botSpaces.length ? 1 : t.local && t.ok ? 2 : t.ok ? 3 : 4);
  out.sort((a, b) => order(a) - order(b) || b.botSpaces.length - a.botSpaces.length || a.name.localeCompare(b.name));
  return { board: false, machine: here, sessions: out, suggested: out.find((t) => t.ok && t.local)?.ref ?? null };
}

// ── the herdr view: every running herdr session on this machine, its workspaces and the agents in them ──
export async function herdrLayout(repo: string | undefined, session: string | undefined) {
  const sl = await hjsonA(["session", "list", "--json"]);
  const running = ((sl?.sessions ?? []) as { name: string; running: boolean }[]).filter((x) => x.running).map((x) => x.name);
  const sessions = await Promise.all(
    running.map(async (hs) => {
      const [w, a] = await Promise.all([hjsonA([...herdrArgs(hs), "workspace", "list"]), hjsonA([...herdrArgs(hs), "agent", "list"])]);
      const agents = (a?.result?.agents ?? []) as { agent: string; agent_status?: string; pane_id: string; workspace_id: string; cwd?: string; name?: string; agent_session?: { kind?: string; value?: string } }[];
      const workspaces = ((w?.result?.workspaces ?? []) as { workspace_id: string; label: string; focused?: boolean; pane_count?: number; tab_count?: number; agent_status?: string; worktree?: { branch?: string; checkout_path?: string; repo_name?: string; is_linked_worktree?: boolean } }[]).map((x) => {
        const mine = agents.filter((g) => g.workspace_id === x.workspace_id);
        const cwd = x.worktree?.checkout_path ?? mine[0]?.cwd ?? "";
        // herdr's workspace list has no branch: ask git (a few ms per checkout)
        const branch =
          x.worktree?.branch ??
          (cwd ? Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], { stdout: "pipe", stderr: "ignore", timeout: 2000 }).stdout.toString().trim() || null : null);
        return {
          id: x.workspace_id,
          label: x.label,
          branch,
          worktree: Boolean(x.worktree?.is_linked_worktree),
          cwd,
          panes: x.pane_count ?? mine.length,
          status: x.agent_status ?? "unknown",
          focused: Boolean(x.focused),
          bot: Boolean(repo && (cwd.includes(repo) || x.label === repo || x.worktree?.repo_name === repo)),
          agents: mine.map((g) => ({ pane: g.pane_id, kind: g.agent, status: g.agent_status ?? "unknown", name: g.name ?? null, sessionId: g.agent_session?.kind === "id" ? (g.agent_session.value ?? null) : null, current: Boolean(session && g.agent_session?.value === session) })),
        };
      });
      return { name: hs, workspaces };
    }),
  );
  return { sessions };
}

// ── cache for the slow herdr reads (picker targets, the herdr tab): answer at once from the last result and
// refresh behind it. fresh=true waits for a new read (one read at a time per key).
const swr = new Map<string, { at: number; data: unknown; pending: Promise<unknown> | null }>();
export async function cachedRead<T>(key: string, fresh: boolean, read: () => Promise<T>): Promise<T & { cachedAt: number; stale: boolean }> {
  let e = swr.get(key);
  const refresh = () => {
    if (!e) swr.set(key, (e = { at: 0, data: null, pending: null }));
    const entry = e;
    entry.pending ??= read()
      .then((d) => ((entry.data = d), (entry.at = Date.now()), d))
      .finally(() => (entry.pending = null));
    return entry.pending as Promise<T>;
  };
  if (!fresh && e?.data) {
    void refresh().catch(() => {});
    return { ...(e.data as T), cachedAt: e.at, stale: true };
  }
  const d = await refresh();
  return { ...d, cachedAt: Date.now(), stale: false };
}

// ── the herdr map (Sessions page): every herdr session this machine knows, running or stopped, plus every enabled
// remote machine, and for each live one its workspaces and the agents in them. One read per session, all at once.
export type MapAgent = { pane: string; kind: string; status: string; title: string; cwd: string; sessionId: string | null };
export type MapWorkspace = { id: string; label: string; status: string; focused: boolean; panes: number; branch: string | null; agents: MapAgent[] };
export type MapSession = { name: string; machine: string; via: string | null; host: string | null; running: boolean; error: string | null; workspaces: MapWorkspace[] };
export async function herdrMap() {
  const here = machineName();
  const [sl, ml] = await Promise.all([hjsonA(["session", "list", "--json"]), hjsonA(["machine", "list", "--json"])]);
  const inside = async (via: string[], local: boolean) => {
    const [w, a] = await Promise.all([hjsonA([...via, "workspace", "list"], 6000), hjsonA([...via, "agent", "list"], 6000)]);
    if (!w) return null;
    type A = { agent: string; agent_status?: string; pane_id: string; workspace_id: string; cwd?: string; terminal_title_stripped?: string; agent_session?: { kind?: string; value?: string } };
    const agents = (a?.result?.agents ?? []) as A[];
    return ((w.result?.workspaces ?? []) as { workspace_id: string; label: string; focused?: boolean; pane_count?: number; agent_status?: string; worktree?: { branch?: string; checkout_path?: string } }[]).map(
      (x): MapWorkspace => {
        const mine = agents.filter((g) => g.workspace_id === x.workspace_id);
        const cwd = x.worktree?.checkout_path ?? mine[0]?.cwd ?? "";
        const branch =
          x.worktree?.branch ??
          (local && cwd ? Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], { stdout: "pipe", stderr: "ignore", timeout: 2000 }).stdout.toString().trim() || null : null);
        return {
          id: x.workspace_id,
          label: x.label,
          status: x.agent_status ?? "unknown",
          focused: Boolean(x.focused),
          panes: x.pane_count ?? mine.length,
          branch,
          agents: mine.map((g) => ({
            pane: g.pane_id,
            kind: g.agent,
            status: g.agent_status ?? "unknown",
            title: (g.terminal_title_stripped ?? "").trim(),
            cwd: g.cwd ?? "",
            sessionId: g.agent_session?.kind === "id" ? (g.agent_session.value ?? null) : null,
          })),
        };
      },
    );
  };
  const locals = ((sl?.sessions ?? []) as { name: string; running: boolean }[]).map(async (x): Promise<MapSession> => {
    const ws = x.running ? await inside(herdrArgs(x.name), true) : null;
    return { name: x.name, machine: here, via: null, host: null, running: x.running, error: x.running && !ws ? "not answering" : null, workspaces: ws ?? [] };
  });
  const remotes = ((ml ?? []) as { label: string; target: string; session?: string; enabled: boolean }[])
    .filter((m) => m.enabled)
    .map(async (m): Promise<MapSession> => {
      const ws = await inside(["--machine", m.label], false);
      const host = m.target.split("@").pop() ?? m.target;
      return { name: m.session || "default", machine: host.split(".")[0], via: m.label, host, running: Boolean(ws), error: ws ? null : "not answering", workspaces: ws ?? [] };
    });
  return { machine: here, sessions: await Promise.all([...locals, ...remotes]) };
}
