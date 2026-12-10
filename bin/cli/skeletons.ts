// Skeletons (Nat 2026-12-10: "can you make a cli to close these skeletons?"): herdr spaces with no agent left in them.
// `purrbot sleep` closes an agent's pane, but its space stays in the sidebar while any other pane lives in it: an idle
// shell, a dev server, a tunnel. listSkeletons finds those spaces and what each pane runs; closeSkeletons closes the
// chosen ones. Closing a space ends what runs in its panes. Folders and git worktrees stay: removing a checkout is
// `herdr worktree remove`, and nothing here runs it.

/** one herdr command against one herdr session ("" = no --session flag); tests pass a stand-in */
export type HerdrRun = (hsession: string, args: string[]) => { ok: boolean; out: string; err: string };

export type SkelPane = {
  pane: string;
  cwd: string;
  idle: boolean; // the shell waits at its prompt: nothing runs in the foreground
  runs: string; // what runs, short ("npm exec vite --port 8997"), or "idle shell"
  pids: number[]; // the foreground processes, the shell itself left out
  ports: number[]; // TCP ports those processes listen on
};
export type Skeleton = {
  hsession: string;
  id: string; // the herdr workspace id (wRC)
  label: string; // its name in the sidebar
  checkout: string | null; // the git checkout herdr opened it for
  repo: string | null; // herdr's repo key: a repo's main space and its worktree spaces share it
  linked: boolean; // a worktree's space, nested under its repo's main space in the sidebar
  panes: SkelPane[];
  keep: string | null; // why --close leaves it open
  worktrees: { id: string; label: string }[]; // a main space: its worktree spaces (herdr closes it only after them)
};
/** every space, skeleton or not: a name is looked up among all of them, so a space with an agent is refused by name */
export type Space = { hsession: string; id: string; label: string; agents: string[]; repo: string | null; linked: boolean };
export type Found = { hsessions: string[]; skeletons: Skeleton[]; spaces: Space[]; errors: string[] };
export type Closed = { hsession: string; id: string; label: string; result: "closed" | "skipped" | "failed"; why?: string; stopped: string[] };

type Proc = { pid: number; name?: string; argv?: string[]; argv0?: string; cmdline?: string };
type ProcInfo = { shell_pid?: number; foreground_process_group_id?: number; foreground_processes?: Proc[] };
type Pane = { pane_id: string; workspace_id: string; agent?: string | null; agent_status?: string; cwd?: string; foreground_cwd?: string };
type Workspace = { workspace_id: string; label?: string; worktree?: { checkout_path?: string; is_linked_worktree?: boolean; repo_key?: string } };

const json = (s: string): any => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
/** herdr's own words for a failed command (its server errors are JSON on stderr) */
export function herdrError(r: { out: string; err: string }): string {
  const j = json(r.err) ?? json(r.out);
  const e = j?.error;
  const msg = typeof e === "string" ? e : (e?.message ?? e?.code);
  return String(msg ?? (r.err.trim() || r.out.trim() || "herdr did not answer")).split("\n")[0].slice(0, 200);
}

/** the herdr sessions that are running (`herdr session list`: a header, then name and status columns) */
export function herdrSessions(run: HerdrRun): string[] {
  return run("", ["session", "list"])
    .out.split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c[1] === "running")
    .map((c) => c[0]);
}

const SHELL = /^-?(sh|bash|zsh|fish|dash|login)$/;
// started beside or under the command that matters: a pipe's tee, vite's esbuild service
const HELPER = /^(tee|esbuild|cat)$/;
// herdr gives argv for most processes, only a title (argv0, "npm exec vite --port 8997") for some
const words = (p: Proc): string[] => (p.argv?.length ? p.argv : (p.cmdline ?? p.argv0 ?? p.name ?? "").split(/\s+/).filter(Boolean));
const last = (s: string) => s.split("/").filter(Boolean).at(-1) ?? s;
const procName = (p: Proc) => last(words(p)[0] ?? p.name ?? "");

/** a command, short: each path cut to its last part ("python -m http.server 8382", "node vite --port 8991") */
export function shortCmd(p: Proc): string {
  const s = words(p)
    .map((a, i) => (i === 0 ? last(a).replace(/^Python$/, "python") : a.includes("/") && !a.startsWith("-") && !a.includes("://") ? last(a) : a))
    .join(" ");
  return s.length > 72 ? `${s.slice(0, 71)}…` : s;
}

// the purrbot server itself (bun …/purrbot/server.ts, or purrbot serve): closing its space would stop purrbot
const isPurrbotServer = (p: Proc) => {
  const w = words(p);
  return w.some((a) => /purrbot/i.test(a) && /(^|\/)server\.ts$/.test(a)) || (w.some((a) => /(^|\/)purrbot(\.ts)?$/.test(a)) && w.includes("serve"));
};

/** what one pane runs, from `herdr pane process-info` (null: herdr did not say, so it is never called idle) */
export function describePane(info: ProcInfo | null): { idle: boolean; runs: string; pids: number[]; server: boolean } {
  if (!info) return { idle: false, runs: "? (herdr gave no process info)", pids: [], server: false };
  const shell = info.shell_pid ?? -1;
  const procs = (info.foreground_processes ?? []).filter((p) => p.pid !== shell);
  if (!procs.length || info.foreground_process_group_id === shell) return { idle: true, runs: "idle shell", pids: [], server: false };
  const main = procs.filter((p) => !SHELL.test(procName(p)) && !HELPER.test(procName(p)));
  // the command the shell started leads the foreground group (npm exec vite, not the node and esbuild under it)
  const lead = main.find((p) => p.pid === info.foreground_process_group_id) ?? main[0] ?? procs[0];
  return { idle: false, runs: shortCmd(lead), pids: procs.map((p) => p.pid), server: procs.some(isPurrbotServer) };
}

/** the TCP ports each process listens on, from one lsof call */
export function listeningPorts(pids: number[]): Map<number, number[]> {
  const m = new Map<number, number[]>();
  if (!pids.length || !Bun.which("lsof")) return m;
  const r = Bun.spawnSync(["lsof", "-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-p", pids.join(","), "-Fpn"], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
  let pid = 0;
  for (const l of r.stdout.toString().split("\n")) {
    if (l.startsWith("p")) pid = Number(l.slice(1));
    else if (l.startsWith("n") && pid) {
      const port = Number(l.slice(l.lastIndexOf(":") + 1));
      if (port) m.set(pid, [...(m.get(pid) ?? []), port]);
    }
  }
  return m;
}

/**
 * The spaces of these herdr sessions where no pane runs an agent, each pane with what it runs. `here` is the space this
 * command runs in (HERDR_SESSION and HERDR_WORKSPACE_ID): listed, never closed.
 */
export function listSkeletons(
  hsessions: string[],
  run: HerdrRun,
  here: { hsession?: string; workspace?: string } = {},
  ports: (pids: number[]) => Map<number, number[]> = () => new Map(),
): Found {
  const found: Found = { hsessions, skeletons: [], spaces: [], errors: [] };
  for (const hs of hsessions) {
    const wl = run(hs, ["workspace", "list"]);
    const pl = run(hs, ["pane", "list"]);
    const ws: Workspace[] | undefined = json(wl.out)?.result?.workspaces;
    const ps: Pane[] | undefined = json(pl.out)?.result?.panes;
    if (!wl.ok || !pl.ok || !Array.isArray(ws) || !Array.isArray(ps)) {
      found.errors.push(`herdr session ${hs}: ${herdrError(!wl.ok || !Array.isArray(ws) ? wl : pl)}`);
      continue;
    }
    const spaces: Space[] = ws.map((w) => ({
      hsession: hs,
      id: w.workspace_id,
      label: w.label || w.workspace_id,
      agents: ps.filter((p) => p.workspace_id === w.workspace_id && p.agent).map((p) => `${p.pane_id} ${p.agent}${p.agent_status ? ` ${p.agent_status}` : ""}`),
      repo: w.worktree?.repo_key ?? null,
      linked: w.worktree?.is_linked_worktree === true,
    }));
    found.spaces.push(...spaces);
    for (const [i, w] of ws.entries()) {
      const space = spaces[i];
      const panes = ps.filter((p) => p.workspace_id === w.workspace_id);
      // any agent at all (claude, codex, one still at its first-run prompt) means the space is in use
      if (!panes.length || space.agents.length) continue;
      const sk: Skeleton = {
        hsession: hs,
        id: space.id,
        label: space.label,
        checkout: w.worktree?.checkout_path ?? null,
        repo: space.repo,
        linked: space.linked,
        panes: [],
        keep: null,
        worktrees: !space.linked && space.repo ? spaces.filter((s) => s.linked && s.repo === space.repo).map((s) => ({ id: s.id, label: s.label })) : [],
      };
      let server = false;
      for (const p of panes) {
        const r = run(hs, ["pane", "process-info", "--pane", p.pane_id]);
        const d = describePane(r.ok ? (json(r.out)?.result?.process_info ?? null) : null);
        server ||= d.server;
        sk.panes.push({ pane: p.pane_id, cwd: p.foreground_cwd ?? p.cwd ?? "", idle: d.idle, runs: d.runs, pids: d.pids, ports: [] });
      }
      if (here.hsession === hs && here.workspace === space.id) sk.keep = "this command runs in it";
      else if (server) sk.keep = "it runs the purrbot server";
      found.skeletons.push(sk);
    }
  }
  const pids = found.skeletons.flatMap((s) => s.panes.flatMap((p) => p.pids));
  if (pids.length) {
    const m = ports(pids);
    for (const s of found.skeletons) for (const p of s.panes) p.ports = [...new Set(p.pids.flatMap((pid) => m.get(pid) ?? []))].sort((a, b) => a - b);
  }
  return found;
}

/**
 * The skeletons these names point at (a sidebar label, a unique start of one, or a workspace id), or every skeleton
 * that is not kept when no name is given. A name for a space with an agent, a kept space, an unknown or an ambiguous
 * name is a problem: the caller closes nothing then.
 */
export function pick(names: string[], found: Found): { chosen: Skeleton[]; problems: string[] } {
  if (!names.length) return { chosen: found.skeletons.filter((s) => !s.keep), problems: [] };
  const chosen: Skeleton[] = [];
  const problems: string[] = [];
  for (const raw of names) {
    const n = raw.toLowerCase();
    let hits = found.spaces.filter((s) => s.id.toLowerCase() === n || s.label.toLowerCase() === n);
    if (!hits.length) hits = found.spaces.filter((s) => s.label.toLowerCase().startsWith(n));
    if (!hits.length) {
      problems.push(`no herdr space named "${raw}" in ${found.hsessions.join(", ") || "a running herdr session"}`);
      continue;
    }
    if (hits.length > 1) {
      problems.push(`"${raw}" matches ${hits.length} spaces: ${hits.map((s) => `${s.label} (${s.hsession} ${s.id})`).join(", ")}`);
      continue;
    }
    const s = hits[0];
    const sk = found.skeletons.find((k) => k.hsession === s.hsession && k.id === s.id);
    if (!sk) problems.push(`${s.label} (${s.id}) is not a skeleton: ${s.agents.length ? `an agent is open in it (${s.agents.join(", ")})` : "it has no pane"}`);
    else if (sk.keep) problems.push(`${sk.label} (${sk.id}) stays open: ${sk.keep}`);
    else if (!chosen.includes(sk)) chosen.push(sk);
  }
  return { chosen, problems };
}

/**
 * Close the chosen skeletons. herdr is asked again first: a space an agent opened in since the list is skipped, so is
 * one already gone. A worktree's space closes before its repo's main space, and a main space whose worktree spaces
 * stay open is skipped (herdr refuses to close it alone; `--group` would close those too, and is never used here).
 */
export function closeSkeletons(chosen: Skeleton[], run: HerdrRun): Closed[] {
  const done: Closed[] = [];
  const base = (s: Skeleton) => ({ hsession: s.hsession, id: s.id, label: s.label, stopped: s.panes.filter((p) => !p.idle).map((p) => p.runs + (p.ports.length ? ` :${p.ports.join(" :")}` : "")) });
  for (const hs of [...new Set(chosen.map((s) => s.hsession))]) {
    const mine = chosen.filter((s) => s.hsession === hs);
    const wl = run(hs, ["workspace", "list"]);
    const pl = run(hs, ["pane", "list"]);
    const ws: Workspace[] | undefined = json(wl.out)?.result?.workspaces;
    const ps: Pane[] | undefined = json(pl.out)?.result?.panes;
    if (!wl.ok || !pl.ok || !Array.isArray(ws) || !Array.isArray(ps)) {
      const why = `herdr session ${hs}: ${herdrError(!wl.ok || !Array.isArray(ws) ? wl : pl)}`;
      for (const s of mine) done.push({ ...base(s), result: "failed", why });
      continue;
    }
    const closed = new Set<string>();
    for (const s of [...mine].sort((a, b) => Number(b.linked) - Number(a.linked))) {
      if (!ws.some((w) => w.workspace_id === s.id)) {
        done.push({ ...base(s), result: "skipped", why: "already closed" });
        continue;
      }
      const agent = ps.find((p) => p.workspace_id === s.id && p.agent);
      if (agent) {
        done.push({ ...base(s), result: "skipped", why: `an agent opened in it since the list (${agent.pane_id} ${agent.agent})` });
        continue;
      }
      const open = s.linked || !s.repo ? [] : ws.filter((w) => w.worktree?.is_linked_worktree === true && w.worktree.repo_key === s.repo && !closed.has(w.workspace_id));
      if (open.length) {
        done.push({ ...base(s), result: "skipped", why: `its worktree spaces stay open: ${open.map((w) => w.label || w.workspace_id).join(", ")} (herdr closes a repo's main space only after them)` });
        continue;
      }
      const r = run(hs, ["workspace", "close", s.id]);
      if (r.ok) closed.add(s.id), done.push({ ...base(s), result: "closed" });
      else done.push({ ...base(s), result: "failed", why: herdrError(r) });
    }
  }
  return done;
}
