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
// async: a herdr call to another machine can take seconds (ssh), and Bun.spawnSync stopped the whole server meanwhile
// (Nat 2026-11-29: "UI มันดูค้างบ่อยมาก": /api/info waited 2.7 s while /api/machines ran its 6 s of spawnSync)
const shA = async (args: string[], timeout = 15000): Promise<string> => {
  try {
    const p = Bun.spawn(["herdr", ...args], { stdout: "pipe", stderr: "pipe" });
    const t = setTimeout(() => p.kill(), timeout);
    const out = await new Response(p.stdout).text();
    const code = await p.exited;
    clearTimeout(t);
    return code === 0 ? out : "";
  } catch {
    return "";
  }
};
let cache: { at: number; list: Machine[] } | null = null;
let inflight: Promise<Machine[]> | null = null;
/** the Claude session a pane runs (herdr's agent_session, kind "id"), so the app can open it as a chat */
function sessionOf(a: Record<string, unknown>): string | undefined {
  const s = a.agent_session as { kind?: string; value?: string } | undefined;
  return s?.kind === "id" && /^[0-9a-f-]{36}$/.test(String(s.value)) ? String(s.value) : undefined;
}
const toAgents = (d: { result?: { agents?: Record<string, unknown>[] } }): Agent[] =>
  (d.result?.agents ?? []).map((a) => ({
    pane: String(a.pane_id ?? ""), status: String(a.agent_status ?? ""), agent: String(a.agent ?? ""),
    title: String((a.terminal_title_stripped as string) ?? "").slice(0, 80), cwd: String(a.cwd ?? ""), session: sessionOf(a),
  }));
const parse = (t: string) => {
  try {
    return JSON.parse(t || "{}") as { result?: { agents?: Record<string, unknown>[] } };
  } catch {
    return {};
  }
};
export async function machines(): Promise<Machine[]> {
  if (cache && Date.now() - cache.at < 10_000) return cache.list;
  if (inflight) return inflight;
  inflight = (async () => {
    const rows = (await shA(["machine", "list"])).trim().split("\n").filter(Boolean).map((l) => l.split("\t"));
    const seen = new Set<string>();
    const todo = rows.filter(([, label, host, session, state]) => {
      if (!label || state !== "enabled" || seen.has(host + "|" + session)) return false;
      seen.add(host + "|" + session);
      return true;
    });
    // every machine at once, not one after another
    const [local, ...remote] = await Promise.all([shA(["agent", "list"]), ...todo.map(([, label]) => shA(["--machine", label, "agent", "list"]))]);
    const list: Machine[] = todo.map(([, label, host, session], i) => {
      const d = parse(remote[i]);
      return { label, host, session, agents: toAgents(d), ok: Boolean(d.result) };
    });
    const dl = parse(local);
    list.unshift({ label: "local", host: "this Mac", ok: Boolean(dl.result), agents: toAgents(dl) });
    cache = { at: Date.now(), list };
    return list;
  })().finally(() => (inflight = null));
  return inflight;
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
