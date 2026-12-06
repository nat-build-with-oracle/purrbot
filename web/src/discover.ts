// Finding purrbot without typing an address (Nat 2026-12-06: "can you auto detect? dont want to specify? and test for
// vpn? and localhost and 127? vpns https"). The Connect screen tries purrbot's default port on this computer and every
// machine this browser has used; one on this computer under both localhost and 127.0.0.1 (a server on 127.0.0.1 does not
// answer when localhost means ::1). Then it asks the first purrbot that answered for the others on its tailnet
// (/api/peers, tailnet.ts): that server tries each online machine's https address itself.
// The hosted bundle is public (scripts/build-site.ts checks it). Its one port is the default on this computer (Nat asked
// again, "auto detect?", after being told so): it reaches nothing but the visitor's own machine, since purrbot listens on
// 127.0.0.1. The tailnet port, IPs and tailnet names are never in it; those come from /api/peers at runtime.
import { useEffect, useState } from "react";
import { blockedByHttps, isLoopback, recentHosts } from "./host";

export type FoundState = "checking" | "ok" | "pair" | "site" | "none";
export type Found = {
  key: string; // the address it was found under first (rows keep their place when 127.0.0.1 answers for localhost)
  origin: string; // the address that answers
  name: string | null; // the tailnet's name for it (tailnet rows)
  machine: string | null; // the machine name its purrbot reports
  local: boolean; // on this computer
  state: FoundState; // ok = usable here; pair = asks for pairing; site = does not allow this site; none = no answer
  from: "default" | "recent" | "tailnet"; // default = purrbot's default port on this computer, tried in every browser
};
export type Discovery = {
  found: Found[];
  localDone: boolean; // every machine this browser used has answered, or not
  done: boolean; // and the tailnet's list is in
  tailnet: { online: number; via: string } | null; // the tailnet as seen from `via` (the purrbot that was asked)
  lna: PermissionState | null; // Chrome's local network access for this site ("prompt": it will ask the person)
};

type Peer = { name: string; machine: string | null; url: string; state: "ok" | "pair" | "site" };

// localhost <-> 127.0.0.1 ([::1] -> 127.0.0.1), same port
function twin(origin: string) {
  const u = new URL(origin);
  u.hostname = u.hostname === "127.0.0.1" ? "localhost" : "127.0.0.1";
  return u.origin;
}

// purrbot's own default on this computer (server.ts DEFAULT_PORT): what a browser that never connected can try
const DEFAULT_LOCAL = "http://localhost:4747";

// recent machines, one row per port on this computer, then the default one if no recent machine is on that port
function candidates(): Found[] {
  const seen = new Set<string>();
  const out: Found[] = [];
  for (const origin of [...recentHosts(), DEFAULT_LOCAL]) {
    let local = false;
    try {
      local = isLoopback(origin);
    } catch {
      continue;
    }
    const id = local ? `loopback:${new URL(origin).port}` : origin;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ key: origin, origin, name: null, machine: null, local, state: "checking", from: origin === DEFAULT_LOCAL && !recentHosts().includes(origin) ? "default" : "recent" });
  }
  return out;
}

async function probe(origin: string, wait: number): Promise<Pick<Found, "state" | "machine">> {
  if (blockedByHttps(origin)) return { state: "none", machine: null };
  try {
    const r = await fetch(`${origin}/api/info`, { cache: "no-store", signal: AbortSignal.timeout(wait) });
    if (r.status === 401) return { state: "pair", machine: null };
    const info = r.ok ? ((await r.json().catch(() => null)) as { port?: unknown; machine?: unknown } | null) : null;
    if (!info || typeof info.port !== "number") return { state: "none", machine: null };
    return { state: "ok", machine: typeof info.machine === "string" ? info.machine : null };
  } catch (e) {
    if ((e as Error).name === "TimeoutError") return { state: "none", machine: null };
    // no answer this page may read: nothing listens there, or a purrbot that does not allow this site. A no-cors
    // request reads nothing, but it resolves whenever anything answers, which tells the two apart
    try {
      await fetch(`${origin}/api/info`, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(wait) });
      return { state: "site", machine: null };
    } catch {
      return { state: "none", machine: null };
    }
  }
}

async function lnaState(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: "local-network-access" as PermissionName })).state;
  } catch {
    return null; // a browser without the permission (or an older name): nothing to show
  }
}

export function useDiscovery(): Discovery {
  const [d, setD] = useState<Discovery>(() => ({ found: candidates(), localDone: false, done: false, tailnet: null, lna: null }));
  useEffect(() => {
    let live = true;
    const set = (f: (x: Discovery) => Discovery) => live && setD(f);
    const patch = (key: string, p: Partial<Found>) => set((x) => ({ ...x, found: x.found.map((y) => (y.key === key ? { ...y, ...p } : y)) }));
    void (async () => {
      const list = candidates();
      const lna = location.protocol === "https:" && list.some((c) => c.local) ? await lnaState() : null;
      set((x) => ({ ...x, lna }));
      // Chrome holds a request to this computer until the person answers its prompt: do not give up meanwhile
      const waitLocal = lna === "prompt" ? 120_000 : 3000;
      const answered = await Promise.all(
        list.map(async (c) => {
          let origin = c.origin;
          let r = await probe(origin, c.local ? waitLocal : 4000);
          if (r.state === "none" && c.local) {
            const r2 = await probe(twin(c.origin), waitLocal);
            if (r2.state !== "none") {
              origin = twin(c.origin);
              r = r2;
            }
          }
          patch(c.key, { origin, ...r });
          return { ...c, origin, ...r };
        }),
      );
      set((x) => ({ ...x, localDone: true }));
      // the tailnet, as the first purrbot that answered sees it (this computer's first)
      const via = answered.filter((c) => c.state === "ok").sort((a, b) => Number(b.local) - Number(a.local))[0];
      if (!via) return set((x) => ({ ...x, done: true }));
      try {
        const r = await fetch(`${via.origin}/api/peers`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        const t = r.ok ? ((await r.json()) as { tailnet?: { online: number; peers: Peer[] } | null }).tailnet : null; // an older purrbot has no /api/peers
        set((x) => {
          const known = new Set(x.found.map((f) => f.origin));
          const peers: Found[] = (t?.peers ?? [])
            .filter((p) => !known.has(p.url))
            .map((p) => ({ key: p.url, origin: p.url, name: p.name, machine: p.machine, local: false, state: p.state, from: "tailnet" }));
          return { ...x, found: [...x.found, ...peers], tailnet: t ? { online: t.online, via: via.machine ?? new URL(via.origin).host } : null, done: true };
        });
      } catch {
        set((x) => ({ ...x, done: true }));
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return d;
}
