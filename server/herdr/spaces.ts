// GET /api/spaces: every herdr space on this machine, the way the sidebar groups them, with what each holds and what it
// costs (Nat 2026-12-11: "ไม่ครบ ในแต่ละ workspace มี worktree ด้วยหรือเปล่า? list ด้วยว่าใครกิน RAM เท่าไหร่").
//
// Per space: its checkout (main or a linked worktree), branch and uncommitted file count, its panes (agent or plain
// shell, status, the pane's RAM = RSS of its whole process tree from the pane's shell down), and the repo's other
// worktrees on disk that no open space shows (closed ones). Then the RAM of Claude processes no pane holds (purrbot's
// warm pool, background sessions, headless turns) and the machine's total, so "who eats RAM" has a full answer.
import { existsSync } from "node:fs";
import { herdrEnv } from "../core/env";
import { herdrArgs, herdrSessions } from "./herdr";

export type RamPart = { what: string; rssMb: number; n: number }; // processes of one kind, summed
export type SpacePane = { pane: string; agent: string | null; status: string; sessionId: string; rssMb: number; top: string; parts: RamPart[]; pid: number; agentMb: number; cwd: string };
export type RamGroup = { what: string; where: string; rssMb: number; n: number; pids: number[] };
export type Space = {
  hsession: string;
  id: string;
  label: string;
  repo: string; // repo name, "" when the space is not in a git checkout
  checkout: string;
  linked: boolean; // a linked git worktree (wt/...), not the repo's main checkout
  root: string; // the repo's main checkout: a linked space nests under the open space whose checkout this is
  number: number; // herdr's order in the sidebar
  status: string; // herdr's status for the whole space (working / done / idle / blocked), "" when none
  branch: string;
  dirty: number; // uncommitted files
  panes: SpacePane[];
  rssMb: number;
};
export type ClosedWorktree = { repo: string; path: string; branch: string };
export type SpacesResponse = {
  at: number;
  spaces: Space[];
  closed: ClosedWorktree[]; // worktrees on disk of a repo that has an open space, with no open space of their own
  outside: { pid: number; rssMb: number; cmd: string }[]; // claude/bun processes no pane holds, biggest first
  top: RamGroup[]; // the whole machine, by what it is and where it runs (a pane, or "outside herdr"), biggest first
  totalMb: number; // physical memory of the machine
};

export type Proc = { pid: number; ppid: number; rss: number; cmd: string }; // rss in KB, as ps prints it

/** ps -axo pid=,ppid=,rss=,command= → rows. Pure. */
export function parsePs(out: string): Proc[] {
  const rows: Proc[] = [];
  for (const line of out.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), rss: Number(m[3]), cmd: m[4] });
  }
  return rows;
}

/** the RSS (KB) of pid and everything under it, and the pids it covers. Pure. */
export function treeRss(procs: Proc[], root: number): { kb: number; pids: Set<number> } {
  const kids = new Map<number, Proc[]>();
  for (const p of procs) (kids.get(p.ppid) ?? kids.set(p.ppid, []).get(p.ppid)!).push(p);
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const pids = new Set<number>();
  let kb = 0;
  const stack = [root];
  while (stack.length) {
    const pid = stack.pop()!;
    if (pids.has(pid)) continue;
    pids.add(pid);
    kb += byPid.get(pid)?.rss ?? 0;
    for (const c of kids.get(pid) ?? []) stack.push(c.pid);
  }
  return { kb, pids };
}

/** the biggest process under a pane, by name: what a person would call it ("claude", "bun server.ts"). Pure. */
export function topProcess(procs: Proc[], pids: Set<number>, shell: number): string {
  const under = procs.filter((p) => pids.has(p.pid) && p.pid !== shell).sort((a, b) => b.rss - a.rss)[0];
  if (!under) return "";
  const [exe, ...args] = under.cmd.split(/\s+/);
  const name = exe.split("/").pop() ?? exe;
  const arg = args.find((a) => !a.startsWith("-"))?.split("/").pop() ?? "";
  return name === "bun" || name === "node" || name.startsWith("python") ? `${name} ${arg}`.trim() : name;
}

/** what a process is, in a person's words: an app by its .app name (its helpers summed under it), claude, an MCP server
 * or a script by repo/file, else the program's name. Pure. (Nat 2026-12-11: "ใครกิน RAM เท่าไหร่ คืออะไร") */
export function describe(cmd: string): string {
  const app = cmd.match(/\/([^/]+)\.app\//);
  if (app) return `${app[1]} (app)`;
  const [exe, ...args] = cmd.trim().split(/\s+/);
  const name = exe.split("/").pop() ?? exe;
  if (name === "claude") return args.some((a) => a.startsWith("--channels")) ? "claude (agent, discord channel)" : "claude (agent)";
  const script = args.find((a) => /\.(m?[jt]s|py)$/.test(a) || (/\/\.?bin\/[\w.-]+$/.test(a) && !a.startsWith("-"))) ?? "";
  const repo = (script || exe).match(/github\.com\/[^/]+\/([^/]+)\//)?.[1];
  const file = script.split("/").pop() ?? "";
  const kind = /mcp/i.test(script) ? "MCP " : "";
  if (["bun", "node", "deno", "uv", "uvx"].includes(name) || /^python/i.test(name)) {
    if (repo) return `${kind}${repo}/${file}`;
    if (file) return `${kind}${name} ${file}`;
    return name;
  }
  if (repo && repo !== name) return `${name} (${repo})`;
  return name;
}

/** sum processes by what they are. Pure. */
export function groupParts(procs: Proc[], minKb = 10 * 1024): RamPart[] {
  const m = new Map<string, RamPart>();
  for (const p of procs) {
    const w = describe(p.cmd);
    const g = m.get(w) ?? m.set(w, { what: w, rssMb: 0, n: 0 }).get(w)!;
    g.rssMb += p.rss;
    g.n++;
  }
  return [...m.values()].filter((g) => g.rssMb >= minKb).map((g) => ({ ...g, rssMb: Math.round(g.rssMb / 1024) })).sort((a, b) => b.rssMb - a.rssMb);
}

/** the agent's own process in a pane (the biggest one named like the agent: claude, omp, codex) and its RSS. Pure. */
export function agentProc(procs: Proc[], pids: Set<number>, agent?: string | null): { pid: number; agentMb: number } {
  if (!agent) return { pid: 0, agentMb: 0 };
  const own = procs.filter((p) => pids.has(p.pid) && (p.cmd.split(/\s+/)[0].split("/").pop() ?? "") === agent).sort((a, b) => b.rss - a.rss)[0];
  return own ? { pid: own.pid, agentMb: Math.round(own.rss / 1024) } : { pid: 0, agentMb: 0 };
}

/** `git worktree list --porcelain` → { path, branch }[]. Pure. */
export function parseWorktrees(out: string): { path: string; branch: string }[] {
  const res: { path: string; branch: string }[] = [];
  let cur: { path: string; branch: string } | null = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) res.push((cur = { path: line.slice(9), branch: "" }));
    else if (line.startsWith("branch ") && cur) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
    else if (line === "detached" && cur) cur.branch = "(detached)";
  }
  return res;
}

async function run(argv: string[], timeoutMs: number, cwd?: string): Promise<string> {
  try {
    const p = Bun.spawn(argv, { cwd, env: argv[0] === "herdr" ? herdrEnv() : process.env, stdout: "pipe", stderr: "ignore", timeout: timeoutMs });
    const out = await new Response(p.stdout).text();
    await p.exited;
    return out;
  } catch {
    return "";
  }
}
const parse = <T>(s: string): T | null => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
};
const mb = (kb: number) => Math.round(kb / 1024);

type WsRaw = { workspace_id: string; label: string; number?: number; agent_status?: string; worktree?: { checkout_path?: string; is_linked_worktree?: boolean; repo_name?: string; repo_root?: string } };
type PaneRaw = { pane_id: string; workspace_id: string; agent?: string | null; agent_status?: string; cwd?: string; agent_session?: { kind?: string; value?: string } };

export async function listSpaces(): Promise<SpacesResponse> {
  const [psOut, memOut] = await Promise.all([run(["ps", "-axo", "pid=,ppid=,rss=,command="], 8000), run(["sysctl", "-n", "hw.memsize"], 3000)]);
  const procs = parsePs(psOut);
  const covered = new Set<number>();
  const where = new Map<number, string>(); // pid -> "herdr-session pane"
  const sessions = Bun.which("herdr") ? herdrSessions() : [];
  const spaces: Space[] = [];
  await Promise.all(
    sessions.map(async (hs) => {
      const [wsOut, paneOut] = await Promise.all([run(["herdr", ...herdrArgs(hs), "workspace", "list"], 8000), run(["herdr", ...herdrArgs(hs), "pane", "list"], 8000)]);
      const wss = parse<{ result?: { workspaces?: WsRaw[] } }>(wsOut)?.result?.workspaces ?? [];
      const panes = parse<{ result?: { panes?: PaneRaw[] } }>(paneOut)?.result?.panes ?? [];
      const infos = await Promise.all(
        panes.map(async (p) => ({ p, shell: parse<{ result?: { process_info?: { shell_pid?: number } } }>(await run(["herdr", ...herdrArgs(hs), "pane", "process-info", "--pane", p.pane_id], 8000))?.result?.process_info?.shell_pid ?? 0 })),
      );
      for (const w of wss) {
        // a space herdr made without a worktree link (workspace create) has no worktree object: ask git about the folder
        // its first pane sits in (jelly, glm-oracle, solis showed no branch before, 2026-12-11)
        let checkout = w.worktree?.checkout_path ?? panes.find((p) => p.workspace_id === w.workspace_id)?.cwd ?? "";
        let repo = w.worktree?.repo_name ?? "";
        let linked = Boolean(w.worktree?.is_linked_worktree);
        let root = w.worktree?.repo_root ?? "";
        if (!w.worktree && checkout && existsSync(checkout)) {
          const [top, common] = (await run(["git", "-C", checkout, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], 4000)).trim().split("\n");
          if (top && common) {
            checkout = top;
            repo = (common.endsWith("/.git") ? common.slice(0, -5) : common).split("/").pop() ?? "";
            linked = common !== `${top}/.git`;
            root = common.endsWith("/.git") ? common.slice(0, -5) : common;
          }
        }
        const inGit = Boolean(repo) && existsSync(checkout);
        const [branch, status] = inGit ? await Promise.all([run(["git", "-C", checkout, "branch", "--show-current"], 4000), run(["git", "-C", checkout, "status", "--porcelain"], 6000)]) : ["", ""];
        const sp: Space = {
          hsession: hs,
          id: w.workspace_id,
          label: w.label,
          repo,
          checkout,
          linked,
          root: root || checkout,
          number: w.number ?? 0,
          status: w.agent_status ?? "",
          branch: branch.trim(),
          dirty: status.split("\n").filter(Boolean).length,
          panes: [],
          rssMb: 0,
        };
        for (const { p, shell } of infos.filter((x) => x.p.workspace_id === w.workspace_id)) {
          const t = shell ? treeRss(procs, shell) : { kb: 0, pids: new Set<number>() };
          for (const pid of t.pids) (covered.add(pid), where.set(pid, `${hs} ${p.pane_id}`));
          sp.panes.push({ pane: p.pane_id, agent: p.agent ?? null, status: p.agent ? (p.agent_status ?? "unknown") : "shell", sessionId: p.agent_session?.kind === "id" ? (p.agent_session.value ?? "") : "", rssMb: mb(t.kb), top: p.agent ? p.agent : shell ? topProcess(procs, t.pids, shell) : "" , parts: groupParts(procs.filter((x) => t.pids.has(x.pid) && x.pid !== shell)) , ...agentProc(procs, t.pids, p.agent), cwd: p.cwd ?? "" });
          sp.rssMb += mb(t.kb);
        }
        spaces.push(sp);
      }
    }),
  );
  spaces.sort((a, b) => a.hsession.localeCompare(b.hsession) || a.number - b.number);

  // worktrees of these repos that no open space shows
  const open = new Set(spaces.map((s) => s.checkout));
  const roots = new Map<string, string>(); // repo root -> repo name
  for (const s of spaces) if (s.repo && s.checkout) roots.set(s.linked ? s.checkout : s.checkout, s.repo);
  const closed: ClosedWorktree[] = [];
  const seenRoot = new Set<string>();
  for (const [checkout, repo] of roots) {
    const all = parseWorktrees(await run(["git", "-C", checkout, "worktree", "list", "--porcelain"], 6000));
    const main = all[0]?.path ?? checkout;
    if (seenRoot.has(main)) continue;
    seenRoot.add(main);
    for (const w of all) if (!open.has(w.path) && existsSync(w.path)) closed.push({ repo, path: w.path, branch: w.branch });
  }

  // the heavy processes no pane holds: claude (pool, background, headless) and bun/node servers
  const outside = procs
    .filter((p) => !covered.has(p.pid) && /(^|\/)(claude|bun|node)( |$)/.test(p.cmd.split(" ")[0]) && p.rss > 50 * 1024)
    .map((p) => ({ pid: p.pid, rssMb: mb(p.rss), cmd: p.cmd.replace(/\s+/g, " ").slice(0, 120) }))
    .sort((a, b) => b.rssMb - a.rssMb);
  // the whole machine by what + where: a pane's processes stay with that pane, everything else is "outside herdr"
  const groups = new Map<string, RamGroup>();
  for (const p of procs) {
    const what = describe(p.cmd);
    const at = where.get(p.pid) ?? "outside herdr";
    const k = `${at}\u0000${what}`;
    const g = groups.get(k) ?? groups.set(k, { what, where: at, rssMb: 0, n: 0, pids: [] }).get(k)!;
    g.rssMb += p.rss;
    g.n++;
    if (g.pids.length < 8) g.pids.push(p.pid);
  }
  const top = [...groups.values()].map((g) => ({ ...g, rssMb: mb(g.rssMb) })).filter((g) => g.rssMb >= 100).sort((a, b) => b.rssMb - a.rssMb).slice(0, 40);
  return { at: Date.now(), spaces, closed, outside, top, totalMb: Math.round(Number(memOut.trim() || 0) / 1048576) };
}
