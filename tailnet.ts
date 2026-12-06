// The other purrbots on this machine's tailnet (Nat 2026-12-06: "can you auto detect? dont want to specify? and test
// for vpn? and localhost and 127? vpns https"). A hosted Connect page (ginger/lilac/flame.buildwithoracle.com) asks the purrbot it
// reached; this server reads `tailscale status`, then tries every online machine's https address (tailscale serve)
// itself: port 443, this server's own convention (PORT+1), the default one (4748), and every PURRBOT_PEERS URL. This
// machine is tried too, for another purrbot on it (a second port); the address that leads back to this server is left out.
// The probe carries the asking page's Origin, so each answer says whether that page may use the machine.
// Tailnet names and ports reach the browser only here, at runtime: the hosted bundle holds none (it is public).
export type Peer = {
  name: string; // the tailnet's name for the machine (HostName), else the first label of its address
  machine: string | null; // the machine name that purrbot reports (/api/info), when it is new enough to send one
  url: string; // https://<machine>.<tailnet>[:port]
  state: "ok" | "pair" | "site"; // ok = usable from the asking page; pair = asks for pairing; site = the page is not allowed there
};
export type Tailnet = { online: number; peers: Peer[] } | null; // null: no tailscale on this machine, or it is stopped

type Node = { DNSName?: string; HostName?: string; Online?: boolean };
type Status = { BackendState?: string; Self?: Node; Peer?: Record<string, Node> };

async function status(): Promise<Status | null> {
  try {
    const p = Bun.spawn(["tailscale", "status", "--json"], { stdout: "pipe", stderr: "ignore" });
    const t = setTimeout(() => p.kill(), 4000);
    const out = await new Response(p.stdout).text();
    clearTimeout(t);
    return (await p.exited) === 0 ? (JSON.parse(out) as Status) : null;
  } catch {
    return null;
  }
}

// one address: is a purrbot there, and may the asking page use it?
async function probe(url: string, origin: string | null): Promise<(Pick<Peer, "machine" | "state"> & { port?: number }) | null> {
  try {
    const r = await fetch(`${url}/api/info`, { headers: origin ? { origin } : {}, redirect: "manual", signal: AbortSignal.timeout(2500) });
    const body = (await r.json().catch(() => null)) as { port?: unknown; claude?: unknown; machine?: unknown; error?: unknown } | null;
    if (!body) return null;
    if (r.status === 401 && String(body.error ?? "").startsWith("not paired")) return { machine: null, state: "pair" };
    if (r.status === 403 && body.error === "origin not allowed") return { machine: null, state: "site" };
    if (!r.ok || typeof body.port !== "number" || !("claude" in body)) return null;
    const machine = typeof body.machine === "string" ? body.machine : null;
    // an older purrbot has no CORS for hosted sites: it answers, but the page could not read the answer
    const allowed = !origin || r.headers.get("access-control-allow-origin") === origin;
    return { machine, state: allowed ? "ok" : "site", port: body.port };
  } catch {
    return null;
  }
}

let cache: { at: number; origin: string; value: Tailnet } | null = null;

export async function tailnetPeers(origin: string | null, ownPort: number, defaultPort: number): Promise<Tailnet> {
  if (cache && cache.origin === (origin ?? "") && Date.now() - cache.at < 15_000) return cache.value;
  const st = await status();
  if (!st || (st.BackendState && st.BackendState !== "Running")) return null;
  const online = Object.values(st.Peer ?? {}).filter((p) => p.Online && p.DNSName);
  const self = st.Self?.DNSName ? st.Self.DNSName.replace(/\.$/, "") : null;
  const ports = [...new Set([ownPort + 1, defaultPort + 1, 443])];
  const addresses = [...(st.Self ? [st.Self] : []), ...online]
    .filter((p) => p.DNSName)
    .flatMap((p) => {
      const host = p.DNSName!.replace(/\.$/, "");
      return ports.map((port) => ({ name: p.HostName || host.split(".")[0], host, url: port === 443 ? `https://${host}` : `https://${host}:${port}` }));
    });
  for (const raw of (process.env.PURRBOT_PEERS ?? "").split(",")) {
    const url = raw.trim().replace(/\/+$/, "");
    if (!/^https:\/\//.test(url) || addresses.some((a) => a.url === url)) continue;
    const host = new URL(url).hostname;
    addresses.push({ name: host.split(".")[0], host, url });
  }
  const answers = await Promise.all(addresses.map(async (a) => ({ ...a, found: await probe(a.url, origin) })));
  // one row per machine: its best answer (usable first), then the first port in the order above
  const rank = { ok: 0, pair: 1, site: 2 } as const;
  const best = new Map<string, Peer>();
  for (const a of answers) {
    if (!a.found || (a.host === self && a.found.port === ownPort)) continue; // this server itself, through its own serve
    const had = best.get(a.host);
    if (!had || rank[a.found.state] < rank[had.state]) best.set(a.host, { name: a.name, url: a.url, machine: a.found.machine, state: a.found.state });
  }
  const peers = [...best.values()];
  peers.sort((x, y) => Number(y.state === "ok") - Number(x.state === "ok") || x.name.localeCompare(y.name));
  const value = { online: online.length, peers };
  cache = { at: Date.now(), origin: origin ?? "", value };
  return value;
}
