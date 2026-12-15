// Sign-in plugins (Google) and the sign-in mode (Nat 2026-12-12: "bundle google login too", "it can use no user pass
// mode too", "make plugin interface but start with the user and roles"). Two routes per sign-in plugin, both public:
//
//   GET /api/auth/signin/<plugin>           purrbot makes the state, the nonce and the PKCE verifier, keeps them here for
//                                           10 minutes and the state in a cookie of this browser, asks the plugin for
//                                           the provider's address (signin/start) and sends the browser there
//   GET /api/auth/signin/<plugin>/callback  the provider sends the browser back: the state must match this browser's
//                                           cookie and is used once; the plugin turns the code into a checked identity
//                                           (signin/finish); purrbot alone decides who that is here (identityUser)
//
// The plugin is never asked who may do what: it answers a provider, an account id and a verified e-mail, nothing more.
// The way back is the address the browser used (the state cookie lives there): https://<its tailnet name, or the
// Cloudflare tunnel's name>, or http://localhost:<port> on this computer. The provider only sends a code to an address
// registered with it, so a made-up Host header gets nowhere. Settings > People > Sign-in lists the addresses to register.
import { Elysia, t } from "elysia";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parsers, whoOf } from "../http/http";
import { audit } from "../http/audit";
import { clientIp, cookie, esc, page } from "../http/identity";
import { isRemote, servedBase, viaCloudflare } from "../http/pair";
import { closed, EMAIL, envMode, isSigninMode, open, setSignin, SigninError, signinAdmins, signinMode, waysOf } from "../http/signin";
import { identityUser, sessionCookie, startSession, type Identity } from "../http/users";
import { callPlugin, discover, pluginOn, proxyProvidersOn, signinButtons, signinPlugin } from "../host/plugin-manager";
import { proxyWayOff } from "../http/signin-proxy";
import { SigninKind } from "../models/plugins";
import { commonModels } from "../models/common";
import { readConfig } from "../workspaces/config";
import type { Purr } from "../app";

type Flow = { plugin: string; nonce: string; verifier: string; redirectUri: string; until: number; from: string };
const flows = new Map<string, Flow>();
const FLOW_MS = 10 * 60_000;
const PER_ADDRESS = 20; // sign-ins one address may have open at once: a stranger cannot push everyone else's out
const COOKIE = "purrbot_signin";
const rand = (n: number) => randomBytes(n).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const flowCookie = (state: string, maxAge = 600) => `${COOKIE}=${state}; Path=/api/auth/signin; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const back = `<p><a href="/" style="color:#e0a458">Back to sign-in</a></p>`;

// false: this address has too many sign-ins open already
function keep(state: string, f: Flow): boolean {
  const now = Date.now();
  for (const [k, v] of flows) if (v.until < now) flows.delete(k);
  if ([...flows.values()].filter((v) => v.from === f.from).length >= PER_ADDRESS) return false;
  if (flows.size >= 1000) flows.delete(flows.keys().next().value!); // and all of them together cannot grow without end
  flows.set(state, f);
  return true;
}

// a name a browser can come back to over https: a domain, not this computer and not a bare IPv4 address
const PUBLIC_HOST = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+(:\d{1,5})?$/;
const callbackPath = (plugin: string) => `/api/auth/signin/${plugin}/callback`;
// Where the provider sends the browser back: the address this browser used. On this computer http://localhost:<port>;
// from anywhere else https://<the name it came by> (tailscale serve and cloudflared keep the Host header), else
// PURRBOT_PAIR_BASE. Never the `tailscale serve status` lookup: that blocks the server, and this route is public.
// Behind Cloudflare -> a gateway Kong -> tailscale serve, Host and X-Forwarded-Host are rewritten to the tailnet name; the
// gateway passes the name the visitor typed in X-Original-Host (laris-co/gateway-oracle). Read it only on a request that
// came through Cloudflare. A forged value is no risk: Google sends a code only to an address registered with it.
export function wayBack(req: Request, ip: string | undefined, port: number, plugin: string): string | null {
  const typed = viaCloudflare(req) ? req.headers.get("x-original-host") : null;
  const host = (typed ?? req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").trim().toLowerCase();
  if (!isRemote(req, ip)) return host === `localhost:${port}` || host === `127.0.0.1:${port}` ? `http://${host}${callbackPath(plugin)}` : null;
  if (PUBLIC_HOST.test(host) && !/^localhost(:|$)/.test(host) && !/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(host)) return `https://${host}${callbackPath(plugin)}`;
  const forced = process.env.PURRBOT_PAIR_BASE?.trim().replace(/\/+$/, "");
  return forced ? forced + callbackPath(plugin) : null;
}
// every address worth registering at the provider: this browser's, the tailnet one, this computer's
function waysBack(req: Request, ip: string | undefined, port: number, plugin: string): string[] {
  const served = servedBase(port);
  return [...new Set([wayBack(req, ip, port, plugin), served ? served + callbackPath(plugin) : null, `http://localhost:${port}${callbackPath(plugin)}`].filter((x): x is string => !!x))];
}
// the provider's reason for stopping, only when it is one of its short codes (never text from the address, shown back)
const stopWords = (e: string) => (e === "access_denied" ? "You stopped the sign-in." : /^[a-z_]{1,40}$/.test(e) ? `The sign-in stopped (${e}).` : "The sign-in stopped.");

// the plugin's answer, as purrbot takes it: an account id and a VERIFIED e-mail; the provider is the manifest's
function identityOf(v: unknown, provider: string): Identity | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const subject = typeof o.subject === "string" ? o.subject.trim() : "";
  const email = typeof o.email === "string" ? o.email.trim().toLowerCase() : "";
  if (!subject || subject.length > 200 || o.emailVerified !== true || !EMAIL.test(email)) return null;
  return { provider, subject, email, name: typeof o.name === "string" ? o.name.slice(0, 80) : undefined };
}

const Mode = t.Union([t.Literal("owner"), t.Literal("nopassword"), t.Literal("everything")], { description: "owner | nopassword | everything" });
const SigninSettings = t.Object({
  mode: Mode,
  from: t.Union([t.Literal("env"), t.Literal("config"), t.Literal("default")], { description: "env: PURRBOT_SIGNIN fixes it where purrbot starts" }),
  admins: t.Array(t.String(), { description: "e-mails a sign-in plugin makes admin" }),
  ways: t.Array(t.String(), { description: "the ways in the mode leaves open, besides the owner's (this computer, pair, tailnet owner); tailnet logins only while the tailnet sign-in plugin is on" }),
  plugins: t.Array(
    t.Object({
      id: t.String({ examples: ["signin-google"] }),
      name: t.String(),
      label: t.String(),
      kind: SigninKind,
      on: t.Boolean(),
      ready: t.Boolean({ description: "redirect: on and says it is set up, its button is on the sign-in page; proxy: on" }),
      waysBack: t.Array(t.String(), { description: "the redirect addresses to register at the provider: this browser's, the tailnet one, this computer's (none for a proxy)" }),
    }),
  ),
});

export const signinRoutes = (purr: Purr) => {
  const settingsOf = (req: Request, ip: string | undefined) => {
    const c = readConfig();
    const ready = new Set(signinButtons().map((b) => b.id));
    return {
      mode: signinMode(),
      from: (envMode() ? "env" : isSigninMode(c.signin?.mode) ? "config" : "default") as "env" | "config" | "default",
      admins: signinAdmins(),
      ways: waysOf().filter((w) => !proxyWayOff(w, proxyProvidersOn())),
      plugins: discover().flatMap((p) => {
        if (!p.signin) return [];
        const on = pluginOn(p, c.plugins?.[p.id]);
        // a proxy sign-in (tailnet) has no button and no way back: its proxy names the person on every request
        const proxy = p.signin.kind === "proxy";
        return [{ id: p.id, name: p.name, label: p.signin.label, kind: p.signin.kind, on, ready: proxy ? on : ready.has(p.id), waysBack: proxy ? [] : waysBack(req, ip, purr.port, p.id) }];
      }),
    };
  };
  return new Elysia({ name: "purr/signin", prefix: "/api", tags: ["People"] })
    .use(parsers)
    .model({ ...commonModels })
    .get("/auth/signin/:id", {
      params: t.Object({ id: t.String({ maxLength: 40 }) }),
      detail: { summary: "Sign in with a sign-in plugin", description: "Public. Sends the browser to the plugin's provider (Google), or answers a page that says why not." },
    }, async ({ params, request, server }) => {
      const from = clientIp(request, server?.requestIP(request)?.address);
      if (!open("signin")) return page(403, "Sign-in is off", `<p>${esc(closed("signin"))}.</p>${back}`);
      if ([...flows.values()].filter((v) => v.from === from && v.until > Date.now()).length >= PER_ADDRESS)
        return page(429, "Try later", `<p>Too many sign-ins were started from here. Try again in a few minutes.</p>${back}`);
      const p = signinButtons().find((b) => b.id === params.id);
      if (!p) return page(404, "No such sign-in", `<p>No sign-in plugin <b>${esc(params.id)}</b> is ready here.</p>${back}`);
      const redirectUri = wayBack(request, server?.requestIP(request)?.address, purr.port, p.id);
      if (!redirectUri) return page(400, "Open purrbot at its address", `<p>${esc(p.label)} works at this purrbot's https address (its tailnet or tunnel name) or on this computer at localhost.</p>${back}`);
      const state = rand(24), nonce = rand(24), verifier = rand(48);
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      let to = "";
      try {
        const r = await callPlugin<{ redirect?: unknown }>(p.id, "signin/start", { state, nonce, challenge, redirectUri }, null, 10_000);
        to = typeof r?.redirect === "string" ? r.redirect : "";
      } catch (e) {
        return page(502, "Sign-in failed", `<p>${esc((e as Error).message)}</p>${back}`);
      }
      if (!/^https:\/\/[^\s]+$/.test(to)) return page(502, "Sign-in failed", `<p>${esc(p.id)} gave no https address to sign in at.</p>${back}`);
      if (!keep(state, { plugin: p.id, nonce, verifier, redirectUri, until: Date.now() + FLOW_MS, from }))
        return page(429, "Try later", `<p>Too many sign-ins were started from here. Try again in a few minutes.</p>${back}`);
      return new Response(null, { status: 302, headers: { location: to, "set-cookie": flowCookie(state), "cache-control": "no-store" } });
    })
    .get("/auth/signin/:id/callback", {
      params: t.Object({ id: t.String({ maxLength: 40 }) }),
      query: t.Object({ code: t.Optional(t.String({ maxLength: 4000 })), state: t.Optional(t.String({ maxLength: 200 })), error: t.Optional(t.String({ maxLength: 300 })) }, { additionalProperties: true }),
      detail: { summary: "The way back from a sign-in plugin's provider", description: "Public. Checks the state against this browser's cookie (once), lets the plugin check the code, and signs the person in, or says they wait for approval." },
    }, async ({ params, query, request, server }) => {
      const from = clientIp(request, server?.requestIP(request)?.address);
      // every way back is written to the audit log (a GET, so http.ts does not): who, from where, and how it ended
      const answer = (r: Response, who?: string, result?: string) => (
        audit({ who: who ?? null, from, action: `sign in with ${params.id}`, result: result ?? `refused (${r.status})`, status: r.status, machine: purr.machine }),
        r.headers.append("set-cookie", flowCookie("", 0)),
        r
      );
      const state = query.state ?? "";
      const flow = state ? flows.get(state) : undefined;
      if (flow) flows.delete(state); // a state is good once
      if (query.error) return answer(page(401, "Sign-in stopped", `<p>${esc(stopWords(query.error))}</p>${back}`));
      const mine = cookie(request, COOKIE);
      if (!state || !mine || !same(state, mine) || !flow || flow.until < Date.now() || flow.plugin !== params.id || !query.code)
        return answer(page(400, "Sign-in expired", `<p>That sign-in is too old, was used already, or was started in another browser. Try again.</p>${back}`));
      if (!open("signin")) return answer(page(403, "Sign-in is off", `<p>${esc(closed("signin"))}.</p>${back}`));
      const plugin = signinPlugin(params.id);
      if (!plugin?.signin) return answer(page(404, "No such sign-in", back));
      let said: unknown;
      try {
        said = await callPlugin(params.id, "signin/finish", { code: query.code, verifier: flow.verifier, nonce: flow.nonce, redirectUri: flow.redirectUri }, null, 20_000);
      } catch (e) {
        return answer(page(502, "Sign-in failed", `<p>${esc((e as Error).message)}</p>${back}`));
      }
      const id = identityOf(said, plugin.signin.provider);
      if (!id) return answer(page(502, "Sign-in failed", `<p>${esc(plugin.name)} did not say who you are: a verified e-mail is needed.</p>${back}`));
      const r = identityUser(id, signinAdmins());
      if ("error" in r) return answer(page(r.status, "Not signed in", `<p>${esc(r.error)}</p>${back}`), id.email, r.error);
      const u = r.user;
      if (u.status === "blocked") return answer(page(403, "Not allowed", `<p>${esc(u.login)} may not use this purrbot. Ask its admin.</p>`), u.login, "blocked");
      if (u.status === "pending")
        return answer(page(403, "Waiting for approval", `<p>Hello <b>${esc(u.login)}</b>. The admin of this purrbot has been asked to let you in.</p><p>Sign in again once you are approved.</p>${back}`), u.login, "waiting for approval");
      const res = new Response(null, { status: 302, headers: { location: "/", "cache-control": "no-store" } });
      res.headers.append("set-cookie", sessionCookie(startSession(u.id, "signin", params.id)));
      return answer(res, u.login, `signed in as ${u.role}`);
    })
    // ── the sign-in mode (admins) ──
    .get("/users/signin", {
      response: { 200: SigninSettings },
      detail: { summary: "Read the sign-in mode", description: "Which ways in are open (owner, nopassword, everything), the e-mails a sign-in plugin makes admin, and the sign-in plugins with the address each must have registered at its provider." },
    }, ({ request, server }) => settingsOf(request, server?.requestIP(request)?.address))
    .put("/users/signin", {
      parse: "strict400",
      body: t.Object({ mode: t.Optional(Mode), admins: t.Optional(t.Array(t.String({ maxLength: 200 }), { maxItems: 50 })) }),
      response: { 200: SigninSettings, 400: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Set the sign-in mode", description: "409 when PURRBOT_SIGNIN fixes the mode, or when the new mode would close the way you came in (you would be locked out)." },
    }, ({ body, request, server, status }) => {
      try {
        setSignin(body, whoOf(request)!);
      } catch (e) {
        if (e instanceof SigninError) return e.status === 409 ? status(409, { error: e.message }) : status(400, { error: e.message });
        throw e;
      }
      return settingsOf(request, server?.requestIP(request)?.address);
    });
};
