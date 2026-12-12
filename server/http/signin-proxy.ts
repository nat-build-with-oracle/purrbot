// Sign-in plugins of kind "proxy" (plugin.json "signin": { "kind": "proxy", "provider": "tailnet" }). Nat 2026-12-12:
// "make tailnet user like a plugin that have interface tailnet is one of the kind".
//
// A sign-in plugin proves who someone is in one of two ways (SigninKind, plugin-manager.ts):
//   redirect  the browser goes to the provider and comes back with a code (Google): a button on the sign-in page,
//             and purrbot asks the plugin's process (signin/start, signin/finish; server/routes/signin.ts)
//   proxy     a front proxy names the person on every request (tailnet: tailscale serve's Tailscale-User-Login):
//             no button, no round trip, nothing to ask the plugin's process. purrbot reads the request itself.
//
// Which header to trust, and only from which proxy, is purrbot's decision, so every proxy provider is code in this
// file, never data in plugin.json: a plugin.json can switch a provider on, not invent one (readManifest refuses a
// provider that is not here). The plugin itself turns its way on and off (Settings → Plugins) and reports its state.
//
// The owner's doors are not here. The tailnet owner (and PURRBOT_TAILNET_USERS) is admin in every sign-in mode, with
// the tailnet plugin on or off (pair.ts tailnetTrusted, identity.ts step 4): turning the plugin off never locks the
// owner out.
import { viaCloudflare } from "./pair";
import { tailnetUser, type User, type Who } from "./users";
import { type Way, WAY_WORDS, wayOf } from "./signin";

// A front proxy that names the person on every request.
export interface ProxySignin {
  // plugin.json signin.provider
  readonly provider: string;
  // the sign-in mode's way it is: a mode may close it (signin.ts)
  readonly way: Way;
  // how the person came in, on their Who
  readonly how: Who["how"];
  // the login the proxy vouches for, or null: no such header, or the request did not come through that proxy
  login(req: Request): string | null;
  // that login's person: known, or new and waiting for approval; null when too many wait already
  user(login: string): User | null;
}

// tailscale serve adds Tailscale-User-Login for a request from a tailnet user and strips any value a client sends; the
// server listens on 127.0.0.1 only, so serve is the only way in. A Cloudflare tunnel passes any header a visitor
// sends: never through it.
export const tailnetSignin: ProxySignin = {
  provider: "tailnet",
  way: "tailnet",
  how: "tailnet",
  login: (req) => (viaCloudflare(req) ? null : (req.headers.get("tailscale-user-login") ?? "").trim().toLowerCase() || null),
  user: tailnetUser,
};

const PROXIES: readonly ProxySignin[] = [tailnetSignin];
export const proxySignin = (provider: string): ProxySignin | undefined => PROXIES.find((p) => p.provider === provider);
// the providers a plugin.json of kind "proxy" may name
export const proxyProviderNames = (): string[] => PROXIES.map((p) => p.provider);
export const isProxyProvider = (provider: string): boolean => PROXIES.some((p) => p.provider === provider);

// A proxy's way (tailnet logins) is a way in only while a sign-in plugin of its provider is on: the sign-in settings
// list it as open only then.
export const proxyWayOff = (way: Way, on: readonly string[]): boolean => PROXIES.some((p) => p.way === way && !on.includes(p.provider));

// Switching a proxy sign-in off closes its way for everyone who came in by it, the caller too: refused to them (409),
// as a sign-in mode that would close the caller's way is refused (signin.ts setSignin). The owner's doors (this
// computer, a paired device, the tailnet owner) may switch it off: they stay open either way.
export function proxyOffRefusal(provider: string, name: string, who: Who): string | null {
  const proxy = proxySignin(provider);
  if (!proxy || wayOf(who) !== proxy.way) return null;
  return `turning off ${name} closes ${WAY_WORDS[proxy.way]}, the way you came in: you would be locked out. Turn it off from this computer (purrbot plugins off), a paired device or the tailnet owner's login.`;
}
