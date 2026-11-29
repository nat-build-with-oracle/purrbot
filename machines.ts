// The other machines' agents, read-only (Nat 2026-11-29: "see the agent box"): every saved herdr machine (herdr machine
// list) with its agents (herdr --machine X agent list), and a pane's last lines (herdr --machine X pane read). Only
// reads; nothing is sent to another machine from here (fleet rule: changes go through that machine's own agent).
const sh = (args: string[], timeout = 15000) => {
  try {
    const r = Bun.spawnSync(["herdr", ...args], { stdout: "pipe", stderr: "pipe", timeout });
    return r.exitCode === 0 ? r.stdout.toString() : "";
  } catch {
    return "";
  }
};
type Agent = { pane: string; status: string; title: string; cwd: string; agent: string; session?: string };
type Machine = { label: string; host: string; session?: string; agents: Agent[]; ok: boolean };
let cache: { at: number; list: Machine[] } | null = null;
/** the Claude session a pane runs (herdr's agent_session, kind "id"), so the app can open it as a chat */
function sessionOf(a: Record<string, unknown>): string | undefined {
  const s = a.agent_session as { kind?: string; value?: string } | undefined;
  return s?.kind === "id" && /^[0-9a-f-]{36}$/.test(String(s.value)) ? String(s.value) : undefined;
}
export function machines(): Machine[] {
  if (cache && Date.now() - cache.at < 10_000) return cache.list;
  const rows = sh(["machine", "list"]).trim().split("\n").filter(Boolean).map((l) => l.split("\t"));
  const list: Machine[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const [, label, host, session, state] = r;
    if (!label || state !== "enabled" || seen.has(host + "|" + session)) continue;
    seen.add(host + "|" + session);
    let agents: Agent[] = [], ok = false;
    try {
      const d = JSON.parse(sh(["--machine", label, "agent", "list"]) || "{}") as { result?: { agents?: Record<string, unknown>[] } };
      agents = (d.result?.agents ?? []).map((a) => ({
        pane: String(a.pane_id ?? ""), status: String(a.agent_status ?? ""), agent: String(a.agent ?? ""),
        title: String((a.terminal_title_stripped as string) ?? "").slice(0, 80), cwd: String(a.cwd ?? ""), session: sessionOf(a),
      }));
      ok = Boolean(d.result);
    } catch {}
    list.push({ label, host, session, agents, ok });
  }
  // this Mac first: its own herdr (no --machine)
  try {
    const d = JSON.parse(sh(["agent", "list"]) || "{}") as { result?: { agents?: Record<string, unknown>[] } };
    list.unshift({ label: "local", host: "this Mac", ok: Boolean(d.result), agents: (d.result?.agents ?? []).map((a) => ({
      pane: String(a.pane_id ?? ""), status: String(a.agent_status ?? ""), agent: String(a.agent ?? ""),
      title: String((a.terminal_title_stripped as string) ?? "").slice(0, 80), cwd: String(a.cwd ?? ""), session: sessionOf(a),
    })) });
  } catch {}
  cache = { at: Date.now(), list };
  return list;
}
export function paneText(label: string, pane: string, lines = 60): string {
  if (!/^[\w.-]+$/.test(label) || !/^w\w+:p\w+$/.test(pane)) return "";
  return sh([...(label === "local" ? [] : ["--machine", label]), "pane", "read", pane, "--source", "recent-unwrapped", "--lines", String(Math.min(200, lines))]);
}
