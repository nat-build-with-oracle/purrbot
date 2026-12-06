// Pairing: purrbot from a phone (Nat 2026-11-29, mobile app). The server listens on 127.0.0.1 only; a phone reaches it
// through `tailscale serve` (tailnet HTTPS, which iOS needs). purrbot has no login and runs Claude Code for real, so
// every request that did NOT come straight from this computer must carry the pairing token:
//   - a proxied request (tailscale serve adds X-Forwarded-For and Tailscale-* headers) or a non-loopback address
//   - token in the cookie purrbot_pair (set once by opening .../?pair=<token>), or "Authorization: Bearer <token>"
// The token lives in ~/.config/purrbot/pair-token (0600). `purrbot pair` prints the link and a QR code;
// `purrbot pair --new` replaces the token, which unpairs every device.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { timingSafeEqual, randomBytes } from "crypto";
import { renderSVG, renderUnicodeCompact } from "uqr";

const FILE = join(homedir(), ".config", "purrbot", "pair-token");
export function pairToken(renew = false): string {
  if (!renew && existsSync(FILE)) return readFileSync(FILE, "utf8").trim();
  mkdirSync(join(homedir(), ".config", "purrbot"), { recursive: true });
  const t = randomBytes(24).toString("base64url");
  writeFileSync(FILE, t + "\n", { mode: 0o600 });
  chmodSync(FILE, 0o600);
  return t;
}

// Scan to pair (Nat 2026-12-07: "make server scan to pair"): the phone link is this server's tailnet HTTPS address
// (the `tailscale serve` entry that proxies to this port) + the token. The computer's own page shows it as a QR code
// (GET /api/pair), and so does `purrbot pair` in the terminal. null = not served on the tailnet yet.
export function servedBase(port: number): string | null {
  // PURRBOT_PAIR_BASE overrides the lookup (another proxy or name in front of purrbot, or a test server)
  const forced = process.env.PURRBOT_PAIR_BASE?.trim().replace(/\/+$/, "");
  if (forced) return forced;
  try {
    const r = Bun.spawnSync(["tailscale", "serve", "status", "--json"], { stdout: "pipe", stderr: "ignore", timeout: 4000 });
    const st = JSON.parse(r.stdout.toString() || "{}") as { Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }> };
    for (const [hp, v] of Object.entries(st.Web ?? {}))
      for (const h of Object.values(v.Handlers ?? {}))
        if (h.Proxy === `http://127.0.0.1:${port}` || h.Proxy === `http://localhost:${port}`) return `https://${hp.replace(/:443$/, "")}`;
  } catch {}
  return null;
}
export const pairLink = (port: number, renew = false) => {
  const base = servedBase(port);
  return base ? `${base}/?pair=${pairToken(renew)}` : null;
};
// the QR code: an SVG for the page (dark modules on white, a quiet border so any camera finds it), text for a terminal
export const pairQrSvg = (link: string) => renderSVG(link, { ecc: "M", border: 2, pixelSize: 8, whiteColor: "#ffffff", blackColor: "#1d1b2e" });
export const pairQrText = (link: string) => renderUnicodeCompact(link, { ecc: "M", border: 2 });

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function isRemote(req: Request, ip: string | undefined) {
  if (req.headers.get("x-forwarded-for") || req.headers.get("forwarded")) return true;
  for (const k of req.headers.keys()) if (k.toLowerCase().startsWith("tailscale-")) return true;
  return !(ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1");
}

function cookie(req: Request, name: string) {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : "";
}

// Tailnet login, no pairing (Nat 2026-11-29: "can you pair later? just tailnet link?"). `tailscale serve` adds
// Tailscale-User-Login for a request from a tailnet user and strips any value a client sends; the server listens on
// 127.0.0.1 only, so serve is the only way in. Trusted: the login that owns this machine's tailnet node, plus
// PURRBOT_TAILNET_USERS (comma list). Tagged devices and shared-in users have another login: they still pair.
let owner: string | null | undefined;
function tailnetOwner(): string | null {
  if (owner !== undefined) return owner;
  try {
    const r = Bun.spawnSync(["tailscale", "status", "--json"], { stdout: "pipe", stderr: "pipe", timeout: 4000 });
    const d = JSON.parse(r.stdout.toString()) as { Self?: { UserID?: number }; User?: Record<string, { LoginName?: string }> };
    owner = d.User?.[String(d.Self?.UserID)]?.LoginName?.toLowerCase() ?? null;
  } catch {
    owner = null;
  }
  return owner;
}
export function tailnetTrusted(req: Request): string | null {
  const login = (req.headers.get("tailscale-user-login") ?? "").trim().toLowerCase();
  if (!login) return null;
  const extra = (process.env.PURRBOT_TAILNET_USERS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return login === tailnetOwner() || extra.includes(login) ? login : null;
}

// null = let the request through; a Response = answer it here (redirect after pairing, or "pair first")
export function pairGate(req: Request, url: URL, ip: string | undefined): Response | null {
  if (!isRemote(req, ip)) return null;
  if (tailnetTrusted(req)) return null;
  const token = pairToken();
  const q = url.searchParams.get("pair");
  if (q && same(q, token)) {
    url.searchParams.delete("pair");
    return new Response(null, {
      status: 302,
      headers: { location: url.pathname + url.search + url.hash, "set-cookie": `purrbot_pair=${encodeURIComponent(token)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` },
    });
  }
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if ((bearer && same(bearer, token)) || same(cookie(req, "purrbot_pair"), token)) return null;
  const html = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>purrbot · pair</title>
<body style="font:16px/1.5 system-ui;background:#16130f;color:#f4ead8;display:grid;place-items:center;height:100vh;margin:0">
<div style="max-width:360px;padding:24px;text-align:center"><div style="font-size:44px">🐱</div><h2 style="margin:.3em 0">Pair this device</h2>
<p>On the computer running purrbot, open purrbot and pick <b>Pair a phone</b> (or run <code style="background:#2a241c;padding:2px 6px;border-radius:6px">purrbot pair</code>), then scan its QR code with this device.</p></div>`;
  return url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws")
    ? new Response(JSON.stringify({ error: "not paired: run `purrbot pair` on the computer" }), { status: 401, headers: { "content-type": "application/json" } })
    : new Response(html, { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
}
