// Which Claude Code sessions are live in herdr panes right now (herdr agent list). Read-only.
import { traced } from "./debug";
import { herdrEnv } from "./env";

export type HerdrAgent = { sessionId: string; pane: string; status: string; title: string; name?: string };

let cache: { at: number; agents: HerdrAgent[] } = { at: 0, agents: [] };

export function herdrAgents(): HerdrAgent[] {
  if (Date.now() - cache.at < 3000) return cache.agents;
  const agents: HerdrAgent[] = [];
  if (Bun.which("herdr")) {
    const r = traced("spawn herdr agent list", {}, () => Bun.spawnSync(["herdr", "agent", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 }));
    try {
      const list = JSON.parse(r.stdout.toString())?.result?.agents ?? [];
      for (const a of list) {
        if (a.agent !== "claude" || a.agent_session?.kind !== "id") continue;
        agents.push({
          sessionId: a.agent_session.value,
          pane: a.pane_id,
          status: a.agent_status ?? "unknown",
          title: a.terminal_title_stripped ?? "",
          name: a.name,
        });
      }
    } catch {
      /* herdr not running: no live panes */
    }
  }
  cache = { at: Date.now(), agents };
  return agents;
}

export const PANE = /^w[0-9A-Za-z]+:p[0-9A-Za-z]+$/;
