// Which Claude Code sessions are live in herdr panes right now, across every running herdr session
// (herdr runs several at once: laris-co, nexus, ...). Pane ids repeat between herdr sessions, so a live
// pane is always (herdr session, pane).
import { dlog, traced } from "./debug";
import { herdrEnv } from "./env";

export type HerdrAgent = { sessionId: string; pane: string; hsession: string; status: string; title: string; name?: string; cwd?: string };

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

export const herdrArgs = (hsession: string) => (hsession && hsession !== "default" ? ["--session", hsession] : []);

export function herdrAgents(fresh = false): HerdrAgent[] {
  if (!fresh && Date.now() - cache.at < 3000) return cache.agents;
  const agents: HerdrAgent[] = [];
  for (const hs of traced("herdrSessions()", {}, () => herdrSessions())) {
    const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), "agent", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
    try {
      for (const a of JSON.parse(r.stdout.toString())?.result?.agents ?? []) {
        if (a.agent !== "claude" || a.agent_session?.kind !== "id") continue;
        agents.push({ sessionId: a.agent_session.value, pane: a.pane_id, hsession: hs, status: a.agent_status ?? "unknown", title: a.terminal_title_stripped ?? "", name: a.name, cwd: a.cwd });
      }
    } catch {
      /* that herdr session did not answer */
    }
  }
  cache = { at: Date.now(), agents };
  return agents;
}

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
