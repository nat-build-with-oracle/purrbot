// What `tailscale serve status --json` and `tailscale status --json` say, read without running anything: index.ts runs
// the commands, the tests hand these the JSON.

// `tailscale serve status --json`: its web handlers, by host:port and then by path
export interface ServeHandler {
  Proxy?: string;
}
export interface ServeHost {
  Handlers?: Record<string, ServeHandler>;
}
export interface ServeStatus {
  Web?: Record<string, ServeHost>;
}

// `tailscale status --json`: this node's user, and every user's login by id
export interface TailscaleUser {
  LoginName?: string;
}
export interface TailscaleNode {
  UserID?: number;
}
export interface TailscaleStatus {
  Self?: TailscaleNode;
  User?: Record<string, TailscaleUser>;
}

// the https addresses tailscale serve sends to purrbot's port; none: purrbot is not on the tailnet yet
export function servedUrls(st: ServeStatus, port: number): string[] {
  const mine = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  const out = new Set<string>();
  for (const [hostPort, host] of Object.entries(st.Web ?? {}))
    for (const h of Object.values(host.Handlers ?? {})) if (h.Proxy && mine.has(h.Proxy.replace(/\/+$/, ""))) out.add(`https://${hostPort.replace(/:443$/, "")}`);
  return [...out];
}

// the login that owns this node: the tailnet owner, an admin in every sign-in mode
export const ownerLogin = (st: TailscaleStatus): string | null => st.User?.[String(st.Self?.UserID)]?.LoginName?.toLowerCase() ?? null;
