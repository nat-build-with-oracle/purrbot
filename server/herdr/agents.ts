// GET /api/agents: every agent on this machine in one list, whatever holds it (Nat 2026-12-10: "you missed some
// session? why?"). /api/herdr only knows Claude Code panes with a session id, so a background session, an omp pane, a
// claude still at its first-run prompt and a headless turn (purrbot talk ad hoc, claude -p) were all invisible.
//
// Live state comes from herdr (panes) and `claude agents --json --all` (background sessions). The transcript's age
// says whether a "working" agent still moves. The Agent SDK adds titles and tells interactive sessions from
// programmatic ones (includeProgrammatic:false); it has no live state of its own.
import { getSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { theSessionIndex } from "../sessions/index";
import { existsSync, readdirSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { herdrEnv } from "../core/env";
import { herdrArgs, herdrSessions } from "./herdr";
import { claudeFile, projectsDir } from "../sessions/session-home";

export type AgentKind = "pane" | "background" | "headless";
export type AgentFlag = "" | "STALLED" | "BLOCKED" | "GHOST" | "WAITING" | "DEADREC" | "stale";
export type AgentRow = {
  kind: AgentKind;
  agent: string; // claude, omp, codex, ...
  status: string; // herdr agent_status, a background state (busy/blocked/done), or "headless"
  flag: AgentFlag;
  ageMin: number | null; // minutes since the transcript was written; null = not found
  sessionId: string; // "" for a claude at its first-run prompt
  hsession?: string; // herdr session, panes only
  pane?: string;
  name?: string; // herdr agent name or the background session's name
  cwd?: string;
  title?: string; // the session's title (Agent SDK)
  programmatic?: boolean; // headless only: its turns came by an SDK app or claude -p
};
export type AgentsQuery = { minutes?: number; stalledMin?: number; staleHours?: number; sdk?: boolean };
export type AgentsResponse = { at: number; daemon: boolean; rows: AgentRow[]; throwaway: Record<string, number> };

// a scripted one-shot run in a temp or probe folder (benchmarks, health probes): counted, never listed
export const THROWAWAY = /^(\/private)?\/(var\/folders|tmp)\/|\/\.oracle\/probe-cwd/;

/** the flag a row gets. Pure, so the rules are tested without a machine. */
export function flagFor(r: {
  kind: AgentKind;
  agent: string;
  status: string;
  sessionId: string;
  ageMin: number | null;
  restoreError?: boolean;
  daemon?: boolean;
  stalledMin?: number;
  staleHours?: number;
}): AgentFlag {
  const stalled = r.stalledMin ?? 10;
  const stale = (r.staleHours ?? 12) * 60;
  if (r.kind === "background") {
    // no `claude daemon run` process = nothing hosts a background session: a busy or blocked record is left over from a
    // restart (2026-12-10: 8bd188d8 read "blocked" 8 days after m5 restarted, its job pid long dead)
    if (!r.daemon && r.status !== "done") return "DEADREC";
    return r.status === "blocked" ? "BLOCKED" : "";
  }
  if (r.kind === "headless") return "";
  if (r.restoreError) return "GHOST"; // herdr restored the pane but its shell never started: listed, nothing behind it
  if (r.status === "blocked") return "BLOCKED";
  if (r.agent === "claude" && !r.sessionId) return "WAITING"; // at a first-run prompt (trust this folder?)
  // a hung turn keeps herdr's "working"; a working agent writes its transcript every few seconds
  if (r.status === "working" && r.ageMin !== null && r.ageMin > stalled) return "STALLED";
  if (r.ageMin !== null && r.ageMin > stale) return "stale";
  return "";
}

const FLAG_ORDER: Record<string, number> = { STALLED: 0, BLOCKED: 1, GHOST: 2, DEADREC: 2, WAITING: 2, "": 3, stale: 4 };
const STATUS_ORDER: Record<string, number> = { working: 0, busy: 0, blocked: 1, headless: 2, done: 3, idle: 4 };
/** flagged first, then working, headless, done, idle; newest first inside each */
export function sortRows(rows: AgentRow[]): AgentRow[] {
  return [...rows].sort(
    (a, b) =>
      (FLAG_ORDER[a.flag] ?? 3) - (FLAG_ORDER[b.flag] ?? 3) ||
      (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
      (a.ageMin ?? 1e9) - (b.ageMin ?? 1e9),
  );
}

const ageOf = (file: string, now: number): number | null => {
  try {
    return Math.max(0, (now - statSync(file).mtimeMs) / 60_000);
  } catch {
    return null;
  }
};

async function run(argv: string[], timeoutMs: number): Promise<string> {
  try {
    const p = Bun.spawn(argv, { env: argv[0] === "herdr" ? herdrEnv() : process.env, stdout: "pipe", stderr: "ignore", timeout: timeoutMs });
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

// the first cwd a transcript names (its first lines), for a headless row
function firstCwd(file: string): string {
  try {
    const fd = openSync(file, "r");
    const buf = Buffer.alloc(16384);
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    for (const line of buf.subarray(0, n).toString("utf8").split("\n")) {
      if (!line.includes('"cwd"')) continue;
      const cwd = parse<{ cwd?: string }>(line)?.cwd;
      if (cwd) return cwd;
    }
  } catch {}
  return "";
}

type HerdrAgentRaw = { agent?: string; agent_status?: string; pane_id: string; cwd?: string; name?: string; agent_session?: { kind?: string; value?: string } };
type BackgroundRaw = { id?: string; kind?: string; state?: string; sessionId?: string; cwd?: string; name?: string };

export async function listAgents(q: AgentsQuery = {}): Promise<AgentsResponse> {
  const now = Date.now();
  const minutes = q.minutes ?? 15;
  const rows: AgentRow[] = [];
  const seen = new Set<string>();

  // 1. herdr panes, every running herdr session, every agent kind
  const sessions = Bun.which("herdr") ? herdrSessions() : [];
  const lists = await Promise.all(sessions.map(async (hs) => ({ hs, agents: parse<{ result?: { agents?: HerdrAgentRaw[] } }>(await run(["herdr", ...herdrArgs(hs), "agent", "list"], 6000))?.result?.agents ?? [] })));
  const ghostChecks: Promise<void>[] = [];
  for (const { hs, agents } of lists) {
    for (const a of agents) {
      const agent = a.agent ?? "?";
      const sessionId = a.agent_session?.kind === "id" ? (a.agent_session.value ?? "") : "";
      const ageMin = sessionId && agent === "claude" && a.cwd ? ageOf(claudeFile(a.cwd, sessionId), now) : null;
      const row: AgentRow = { kind: "pane", agent, status: a.agent_status ?? "unknown", flag: "", ageMin, sessionId, hsession: hs, pane: a.pane_id, name: a.name, cwd: a.cwd };
      row.flag = flagFor({ ...row, stalledMin: q.stalledMin, staleHours: q.staleHours });
      // `agent list` has no restore_error: ask `pane get`, only for rows already stale or with no transcript
      if (row.flag === "stale" || (agent === "claude" && ageMin === null)) {
        ghostChecks.push(
          run(["herdr", ...herdrArgs(hs), "pane", "get", a.pane_id], 6000).then((out) => {
            if (parse<{ result?: { pane?: { restore_error?: string } } }>(out)?.result?.pane?.restore_error) row.flag = "GHOST";
          }),
        );
      }
      if (sessionId) seen.add(sessionId);
      rows.push(row);
    }
  }

  // 2. Claude Code background sessions; the daemon that hosts them may be gone
  const [bgOut, daemonOut] = await Promise.all([run(["claude", "agents", "--json", "--all"], 15000), run(["pgrep", "-f", "claude daemon run"], 3000)]);
  const daemon = daemonOut.trim().length > 0;
  const bgParsed = parse<BackgroundRaw[] | { agents?: BackgroundRaw[] }>(bgOut);
  const bg = Array.isArray(bgParsed) ? bgParsed : (bgParsed?.agents ?? []);
  for (const b of bg) {
    if (b.kind !== "background" || !b.sessionId || seen.has(b.sessionId) || b.state === "stopped") continue;
    const status = b.state ?? "?";
    const ageMin = b.cwd ? ageOf(claudeFile(b.cwd, b.sessionId), now) : null;
    rows.push({ kind: "background", agent: "claude", status, flag: flagFor({ kind: "background", agent: "claude", status, sessionId: b.sessionId, ageMin, daemon }), ageMin, sessionId: b.sessionId, pane: b.id, name: b.name, cwd: b.cwd });
    seen.add(b.sessionId);
  }

  // 3. headless turns: a transcript written in the last `minutes` that no pane and no background session holds
  const throwaway: Record<string, number> = {};
  const cut = now - minutes * 60_000;
  const root = projectsDir();
  const headless: AgentRow[] = [];
  if (existsSync(root)) {
    for (const d of readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      let files: string[] = [];
      try {
        files = readdirSync(join(root, d.name)).filter((f) => f.endsWith(".jsonl") && !f.startsWith("agent-"));
      } catch {
        continue;
      }
      for (const f of files) {
        const file = join(root, d.name, f);
        let mtime = 0;
        try {
          mtime = statSync(file).mtimeMs;
        } catch {
          continue;
        }
        if (mtime < cut) continue;
        const sessionId = f.slice(0, -6);
        if (seen.has(sessionId)) continue;
        seen.add(sessionId);
        const cwd = firstCwd(file);
        if (THROWAWAY.test(cwd)) {
          const k = cwd.includes("/T/") ? cwd.split("/T/").pop()!.split("-")[0] : cwd.split("/").pop() || "?";
          throwaway[k] = (throwaway[k] ?? 0) + 1;
          continue;
        }
        headless.push({ kind: "headless", agent: "claude", status: "headless", flag: "", ageMin: Math.max(0, (now - mtime) / 60_000), sessionId, cwd: cwd || d.name });
      }
    }
  }
  rows.push(...headless);
  await Promise.all(ghostChecks);

  // 4. titles from the Agent SDK (one getSessionInfo per row: far cheaper than listing every transcript), and which
  // headless rows are programmatic: listSessions({includeProgrammatic:false}) over the folders they sit in
  if (q.sdk !== false) {
    await Promise.all(
      rows
        .filter((r) => r.sessionId)
        .map(async (r) => {
          try {
            const i = await getSessionInfo(r.sessionId, r.cwd ? { dir: r.cwd } : undefined);
            if (i) r.title = (i.customTitle || i.summary || (i.firstPrompt ?? "").slice(0, 80)).replace(/\s+/g, " ").trim();
          } catch {}
        }),
    );
    const dirs = [...new Set(headless.map((r) => r.cwd).filter((c): c is string => Boolean(c && c.startsWith("/"))))];
    await Promise.all(
      dirs.map(async (dir) => {
        try {
          const human = new Set((await theSessionIndex().listDir(dir, { limit: 200, includeProgrammatic: false })).map((s) => s.sessionId));
          for (const r of headless) if (r.cwd === dir) r.programmatic = !human.has(r.sessionId);
        } catch {}
      }),
    );
  }
  return { at: now, daemon, rows: sortRows(rows), throwaway };
}
