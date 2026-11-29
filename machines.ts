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

// Peers (Nat 2026-11-29, agent box should see white's nsm): other purrbot servers whose machines are merged into this
// list, so a box that cannot ssh to white still sees white through a purrbot that can. PURRBOT_PEERS is a comma list
// of tailnet https URLs (https://m5.follow-rankine.ts.net:4748). A peer lets us in by our tailnet login (pair.ts), or
// by PURRBOT_PEER_TOKEN. Each peer machine is labelled "<peer>__<label>" (the peer's first host name).
type PeerMachine = Machine & { via: string };
let peerCache: { at: number; list: PeerMachine[] } | null = null;
const peers = () => (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
const peerName = (u: string) => new URL(u).hostname.split(".")[0];
const peerHeaders = (): Record<string, string> => (process.env.PURRBOT_PEER_TOKEN ? { authorization: `Bearer ${process.env.PURRBOT_PEER_TOKEN}` } : {});
export async function peerMachines(): Promise<PeerMachine[]> {
  if (peerCache && Date.now() - peerCache.at < 10_000) return peerCache.list;
  const out: PeerMachine[] = [];
  for (const p of peers()) {
    try {
      const r = await fetch(`${p}/api/machines`, { headers: peerHeaders(), signal: AbortSignal.timeout(8000) });
      if (!r.ok) {
        out.push({ label: `${peerName(p)}__unreachable`, host: `${p} (HTTP ${r.status})`, agents: [], ok: false, via: p });
        continue;
      }
      for (const m of (await r.json()) as Machine[])
        if (!m.label.includes("__")) out.push({ ...m, label: `${peerName(p)}__${m.label}`, host: m.label === "local" ? `${peerName(p)} (peer)` : m.host, via: p });
    } catch (e) {
      out.push({ label: `${peerName(p)}__unreachable`, host: `${p} (${(e as Error).message})`, agents: [], ok: false, via: p });
    }
  }
  peerCache = { at: Date.now(), list: out };
  return out;
}
export async function peerPaneText(label: string, pane: string, lines = 60): Promise<string> {
  const [name, rest] = label.split("__");
  const p = peers().find((u) => peerName(u) === name);
  if (!p || !rest) return "";
  const r = await fetch(`${p}/api/machines/${encodeURIComponent(rest)}/pane/${encodeURIComponent(pane)}?lines=${lines}`, { headers: peerHeaders(), signal: AbortSignal.timeout(8000) }).catch(() => null);
  return r?.ok ? await r.text() : "";
}
