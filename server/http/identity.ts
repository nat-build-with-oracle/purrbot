// The front door (server/http/http.ts onRequest calls identify() for every request): who is this, or the page to
// show instead. users.ts says who the people are; pair.ts keeps the pairing token and the tailnet checks it always had.
//
//   1. a personal API token (Bearer pbt_...) or a sign-in cookie (purrbot_user)  -> that user (also from this computer)
//   2. ?pair=<token> link, the pair cookie or Bearer <pair token>                -> admin, as before
//   3. this computer (loopback, no proxy headers)                                -> admin ("local")
//   4. tailnet login through tailscale serve (never via Cloudflare): owner and PURRBOT_TAILNET_USERS -> admin, as
//      before, in every mode. Any other login only while a proxy sign-in plugin vouches for it (signin-proxy.ts; the
//      tailnet sign-in plugin, on until turned off): a login in users.json -> that user (pending: the waiting page;
//      blocked: refused); a new login -> pending. With the plugin off they sign in another way (5, 6)
//   5. the sign-in routes (/api/auth/*) answer anyone; an ?invite= link shows the set-password page
//   6. anything else: the sign-in page (HTML) or 401 { error } (API)
// A wrong or revoked token is a 401 even from this computer: a client that sends one meant to be someone.
// The sign-in mode (signin.ts) closes ways in 1, 4 and 5: owner = only 2, 3 and the tailnet owner, as before roles.
import { pairToken, isRemote, tailnetTrusted, viaCloudflare } from "./pair";
import { asWho, inviteUser, sessionUser, tokenUser, type Who } from "./users";
import { closed, MODE_WORDS, open, signinMode } from "./signin";
import { proxySignin, type ProxySignin } from "./signin-proxy";
import { proxyProvidersOn, signinButtons } from "../host/plugin-manager";
import { timingSafeEqual } from "node:crypto";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function cookie(req: Request, name: string) {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  try {
    return m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
}
// the address that asked, from a hop the client cannot write (security review #4): a Cloudflare tunnel's
// Cf-Connecting-Ip; tailscale serve APPENDS the visitor to X-Forwarded-For, so its last hop; else the socket's
export const clientIp = (req: Request, ip: string | undefined) => {
  if (viaCloudflare(req)) return req.headers.get("cf-connecting-ip")?.trim() || "cloudflare";
  const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return hops[hops.length - 1] || ip || "?";
};

// answered for anyone, signed in or not: signing in itself
export const PUBLIC_PATHS = new Set(["POST /api/auth/login", "POST /api/auth/invite", "POST /api/auth/logout", "POST /api/auth/passkey/options", "POST /api/auth/passkey/verify"]);
// a sign-in plugin's two routes (server/routes/signin.ts): the way to Google and the way back
const SIGNIN_PATH = /^GET \/api\/auth\/signin\/[a-z0-9][a-z0-9-]{0,39}(\/callback)?$/;
export const isPublic = (key: string) => PUBLIC_PATHS.has(key) || SIGNIN_PATH.test(key);
// what a pending (or a not yet approved) tailnet login may still call
const PENDING_PATHS = new Set(["GET /api/me", "HEAD /api/me", "POST /api/auth/logout"]);

export type Door = { who: Who | null; res?: undefined; pending?: boolean } | { res: Response; who?: undefined };

// the proxy sign-ins that are on (the tailnet sign-in plugin): the ways in step 4 after the owner's door
const proxiesOn = (): ProxySignin[] => proxyProvidersOn().flatMap((p) => proxySignin(p) ?? []);

const isApi = (url: URL) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws") || url.pathname === "/mcp" || url.pathname.startsWith("/openapi");
const jsonRes = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export function identify(req: Request, url: URL, ip: string | undefined): Door {
  const key = `${req.method === "HEAD" ? "GET" : req.method} ${url.pathname}`;
  const remote = isRemote(req, ip);
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  // 1. a person, by API token or sign-in cookie
  if (bearer.startsWith("pbt_")) {
    if (!open("token")) return { res: jsonRes(401, { error: `${closed("token")}: pair this device instead (purrbot pair)` }) };
    const u = tokenUser(bearer);
    return u ? { who: asWho(u, "token") } : { res: jsonRes(401, { error: "that API token is not valid (revoked, or its user is blocked)" }) };
  }
  const token = pairToken();
  // any other Authorization is wrong, never "nobody, so this computer" (review 2 #1: a junk Bearer next to a user's
  // cookie, replayed to 127.0.0.1, was admin)
  const authz = (req.headers.get("authorization") ?? "").trim();
  if (authz && !(bearer && same(bearer, token))) return { res: jsonRes(401, { error: "that Authorization is not valid: send a purrbot API token (Bearer pbt_...) or the pair token" }) };
  const sid = cookie(req, "purrbot_user");
  if (sid) {
    const s = sessionUser(sid);
    // a cookie made a way the sign-in mode has closed since (a password, under "no password") is a stale one
    if (s && open(s.how)) return { who: asWho(s.user, "session", s.how) };
    // a stale cookie (signed out elsewhere, expired) is a person who must sign in again, never "this computer"
    if (!isPublic(key))
      return {
        res: isApi(url)
          ? jsonRes(401, { error: "signed out: sign in again" }, { "set-cookie": "purrbot_user=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax" })
          : withHeader(page(401, "Sign in", signInPage()), "set-cookie", "purrbot_user=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"),
      };
  }
  // 2. the pair token: as before roles, it is the key to everything
  const q = url.searchParams.get("pair");
  if (q && same(q, token)) {
    url.searchParams.delete("pair");
    return {
      res: new Response(null, {
        status: 302,
        headers: { location: url.pathname + url.search + url.hash, "set-cookie": `purrbot_pair=${encodeURIComponent(token)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` },
      }),
    };
  }
  if ((bearer && same(bearer, token)) || same(cookie(req, "purrbot_pair"), token)) return { who: { id: "pair", login: "pair", name: "Paired device", role: "admin", how: "pair" } };
  // 3. this computer
  if (!remote) return { who: { id: "local", login: "local", name: "This computer", role: "admin", how: "local" } };
  // 4. the tailnet owner, only through tailscale serve (a Cloudflare tunnel passes any header a visitor sends): an
  //    owner's door, open in every mode and with the tailnet sign-in plugin on or off
  if (!viaCloudflare(req)) {
    const admin = tailnetTrusted(req);
    if (admin) return { who: { id: admin, login: admin, name: admin, role: "admin", how: "tailnet" } };
  }
  //    then a login a proxy sign-in that is on vouches for (tailnet logins): that person, or the waiting page
  for (const proxy of proxiesOn()) {
    const login = proxy.login(req);
    if (!login) continue;
    if (!open(proxy.way)) {
      if (isPublic(key)) return { who: null };
      return {
        res: isApi(url)
          ? jsonRes(403, { error: `${closed(proxy.way)}: only its owner gets in` })
          : page(403, "Owner only", `<p>This purrbot is for its owner only, and <b>${esc(login)}</b> is not its owner.</p>`),
      };
    }
    const u = proxy.user(login);
    if (!u) return { res: isApi(url) ? jsonRes(429, { error: "too many logins wait for approval: ask the admin" }) : page(429, "Try later", "<p>Too many people are waiting for approval here. Ask the admin.</p>") };
    if (u.status === "approved") return { who: asWho(u, proxy.how) };
    if (u.status === "pending" && PENDING_PATHS.has(key)) return { who: asWho(u, proxy.how), pending: true };
    if (isPublic(key)) return { who: null };
    const blocked = u.status === "blocked";
    return {
      res: isApi(url)
        ? jsonRes(403, { error: blocked ? "blocked: ask the admin" : "waiting for approval", status: u.status })
        : page(403, blocked ? "Not allowed" : "Waiting for approval", blocked ? `<p>${esc(u.login)} may not use this purrbot. Ask its admin.</p>` : `<p>Hello <b>${esc(u.login)}</b>. The admin of this purrbot has been asked to let you in.</p><p>This page opens purrbot by itself once you are approved.</p><script>setInterval(async()=>{const r=await fetch('/api/me');if(r.ok){const d=await r.json();if(d.status==='approved')location.reload()}},5000)</script>`),
    };
  }
  // 5. signing in
  if (isPublic(key)) return { who: null };
  const inv = url.searchParams.get("invite");
  if (inv && !isApi(url)) {
    if (!open("invite")) return { res: page(403, "Invite links are off", `<p>${esc(closed("invite"))}. Ask the admin how to get in.</p>`) };
    const u = inviteUser(inv);
    return { res: u ? page(200, "Set your password", invitePage(u.name, u.login)) : page(410, "Link not valid", "<p>This invite link is used or too old. Ask the admin for a new one.</p>") };
  }
  // 6. nobody yet
  return {
    res: isApi(url) ? jsonRes(401, { error: "not paired: run `purrbot pair` on the computer, or sign in" }) : page(401, "Sign in", signInPage()),
  };
}

const withHeader = (r: Response, k: string, v: string) => (r.headers.set(k, v), r);
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function page(status: number, title: string, body: string) {
  const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>purrbot · ${esc(title)}</title>
<style>body{font:16px/1.5 system-ui;background:#16130f;color:#f4ead8;display:grid;place-items:center;min-height:100vh;margin:0}
.c{max-width:360px;width:100%;padding:24px;box-sizing:border-box;text-align:center}input{width:100%;box-sizing:border-box;margin:6px 0;padding:10px 12px;border-radius:10px;border:1px solid #4a4033;background:#221d17;color:inherit;font:inherit}
button,a.b{display:block;box-sizing:border-box;width:100%;margin:8px 0 0;padding:10px;border-radius:10px;border:0;background:#e0a458;color:#1d1b2e;font:600 16px system-ui;cursor:pointer;text-decoration:none}button.alt,a.b{background:#2a241c;color:#f4ead8;border:1px solid #4a4033}
code{background:#2a241c;padding:2px 6px;border-radius:6px}.e{color:#ff9b8a;min-height:1.5em}hr{border:0;border-top:1px solid #3a3229;margin:20px 0}small{opacity:.7}</style>
<body><div class=c><div style="font-size:44px">🐱</div><h2 style="margin:.3em 0">${esc(title)}</h2>${body}</div>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
// base64url <-> bytes and the passkey ceremony, for the two pages below (WebAuthn by hand: no bundle before sign-in)
const WEBAUTHN_JS = `const b2u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const u2b=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((s.length+3)%4)),c=>c.charCodeAt(0));
async function post(p,b){const r=await fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d}
async function passkey(){const o=await post('/api/auth/passkey/options',{});const c=await navigator.credentials.get({publicKey:{...o,challenge:u2b(o.challenge),allowCredentials:(o.allowCredentials||[]).map(x=>({...x,id:u2b(x.id)}))}});
const r=c.response;await post('/api/auth/passkey/verify',{id:c.id,rawId:b2u(c.rawId),type:c.type,clientExtensionResults:c.getClientExtensionResults(),authenticatorAttachment:c.authenticatorAttachment,response:{clientDataJSON:b2u(r.clientDataJSON),authenticatorData:b2u(r.authenticatorData),signature:b2u(r.signature),userHandle:r.userHandle?b2u(r.userHandle):undefined}})}
const err=e=>document.getElementById('e').textContent=e.message||String(e);`;
// the sign-in page shows only the ways the sign-in mode leaves open; in "owner only" none: pair, or open it there
function signInPage() {
  const mode = signinMode();
  const pw = open("password", mode), pk = open("passkey", mode);
  const plugins = open("signin", mode) ? signinButtons() : [];
  const form = pw
    ? `<form id=f><input name=login autocomplete=username placeholder="Name" required autocapitalize=none><input name=password type=password autocomplete=current-password placeholder="Password" required><div class=e id=e></div><button>Sign in</button></form>`
    : `<div class=e id=e></div>`;
  const ways = plugins.map((p) => `<a class=b href="/api/auth/signin/${esc(p.id)}">${esc(p.label)}</a>`).join("");
  const passkey = pk ? `<button class=alt id=pk type=button>Sign in with a passkey</button>` : "";
  const owner = mode === "owner" ? `<p>This purrbot is for its owner only (sign-in: ${esc(MODE_WORDS[mode])}).</p>` : "";
  return `${owner}${form}${ways}${passkey}<hr><small>The computer's owner: open purrbot there and pick <b>Pair a phone</b> (or run <code>purrbot pair</code>), then scan its QR code.</small>
<script>${WEBAUTHN_JS}
const f=document.getElementById('f');if(f)f.onsubmit=async ev=>{ev.preventDefault();const d=new FormData(ev.target);try{await post('/api/auth/login',{login:d.get('login'),password:d.get('password')});location.reload()}catch(e){err(e)}};
const pk=document.getElementById('pk');if(pk){if(!window.PublicKeyCredential)pk.style.display='none';pk.onclick=async()=>{try{await passkey();location.reload()}catch(e){err(e)}}};</script>`;
}
function invitePage(name: string, login: string) {
  return `<p>Hello <b>${esc(name)}</b>. Your sign-in name is <code>${esc(login)}</code>. Pick a password (at least 10 characters).</p>
<form id=f><input type=text name=username value="${esc(login)}" autocomplete=username hidden><input name=password type=password autocomplete=new-password placeholder="New password" required minlength=10><input name=again type=password autocomplete=new-password placeholder="Same again" required><div class=e id=e></div><button>Set password and open purrbot</button></form>
<script>${WEBAUTHN_JS}
document.getElementById('f').onsubmit=async ev=>{ev.preventDefault();const f=new FormData(ev.target);if(f.get('password')!==f.get('again'))return err(new Error('the two passwords differ'));
const t=new URLSearchParams(location.search).get('invite');try{await post('/api/auth/invite',{token:t,password:f.get('password')});location.replace('/')}catch(e){err(e)}};</script>`;
}
