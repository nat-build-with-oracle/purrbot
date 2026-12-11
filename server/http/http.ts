// The HTTP shell around every purrbot route (Elysia v2, 2026-12-11). What the old `Bun.serve` fetch did before and
// after its hand-written router now runs as global hooks, in the same order:
//   onRequest      CORS preflight for an allowed site, the pair gate (pair.ts, audited), OpenTelemetry ingest
//   beforeHandle   a call span for /api/ routes (debug.ts), then the same-origin check
//   mapResponse    Server-Timing, the per-route timing table, app.http telemetry, the audit line, CORS
// Routes register on the app this returns. Behaviour is the old server's: same statuses, headers and bodies.
import { Elysia, ElysiaStatus, ValidationError } from "elysia";
import { trace } from "elysia/trace";
import type { Server } from "bun";
import { audit, bodyOf, isAction, whoIs } from "./audit";
import { dlog, openSpan, otelIngest } from "../core/debug";
import { identify } from "./identity";
import { allowed, ruleFor } from "./roles";
import type { Who } from "./users";

// The hosted copies of this page (Nat 2026-12-06: ginger = Classic, lilac = Purple, flame = Claude look, each on its own subdomain,
// pointed at a machine with ?host=). Exact origins only, never a wildcard: a page on one of these sites can drive this
// purrbot like a page served by it. PURRBOT_SITES="" turns them all off.
export const SITES = new Set(
  (process.env.PURRBOT_SITES ?? "https://ginger.buildwithoracle.com,https://lilac.buildwithoracle.com,https://flame.buildwithoracle.com")
    .split(",")
    .map((x) => x.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);
const siteOf = (req: Request) => {
  const o = req.headers.get("origin");
  return o && SITES.has(o) ? o : null;
};
// CORS for an allowed site: no cookies (credentials stay off), so pairing still decides by address / tailnet login
function withCors(res: Response, site: string | null) {
  if (!site) return res;
  try {
    res.headers.set("access-control-allow-origin", site);
    res.headers.append("vary", "Origin");
    return res;
  } catch {
    // immutable headers (a fetched or static Response): copy it
    const h = new Headers(res.headers);
    h.set("access-control-allow-origin", site);
    h.append("vary", "Origin");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
}
const preflight = (req: Request, site: string) =>
  new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": site,
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": req.headers.get("access-control-request-headers") ?? "content-type",
      // Chrome's Private Network Access / Local Network Access: a public site asking a loopback or tailnet address
      "access-control-allow-private-network": "true",
      "access-control-max-age": "600",
      vary: "Origin",
    },
  });

// Only pages served from this machine (or an allowed hosted site, above) may drive the API. A WebSocket has no CORS,
// so without this any website open in the browser could type into the Claude Code terminal.
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // curl and other non-browser clients
  if (SITES.has(origin)) return true;
  const o = new URL(origin);
  if (o.hostname === "127.0.0.1" || o.hostname === "localhost") return true;
  // the page's own address (a paired phone through tailscale serve: Origin = Host). Pairing (pair.ts) already
  // decided this request may come in; this only refuses pages from OTHER sites (cross-site requests).
  const own = [req.headers.get("host"), req.headers.get("x-forwarded-host")].filter(Boolean);
  return own.includes(o.host);
}

// Time per route since start: ids become ":id" so one route is one row. GET /api/debug/routes lists them slowest
// first (count, p50, p95, max, total ms): the baseline any server change is measured against.
const routeTimes = new Map<string, number[]>();
const ROUTE_SAMPLES = 500; // newest samples kept per route
const routeKey = (method: string, path: string) =>
  `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ":id").replace(/\/\d+(?=\/|$)/g, "/:n")}`;
function routeTime(method: string, path: string, ms: number) {
  const k = routeKey(method, path);
  const xs = routeTimes.get(k) ?? [];
  xs.push(ms);
  if (xs.length > ROUTE_SAMPLES) xs.shift();
  routeTimes.set(k, xs);
}
// handler time per Elysia route (its path pattern, e.g. /api/sessions/:id), from elysia/trace
const handleTimes = new Map<string, number[]>();
export function routeStats() {
  const q = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return [...routeTimes]
    .map(([route, xs]) => {
      const s = [...xs].sort((a, b) => a - b);
      return { route, count: s.length, p50: r1(q(s, 0.5)), p95: r1(q(s, 0.95)), max: r1(s[s.length - 1]), totalMs: Math.round(s.reduce((a, b) => a + b, 0)) };
    })
    .sort((a, b) => b.p95 - a.p95);
}
export function handlerStats() {
  const q = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return [...handleTimes]
    .map(([route, xs]) => {
      const s = [...xs].sort((a, b) => a - b);
      return { route, count: s.length, p50: r1(q(s, 0.5)), p95: r1(q(s, 0.95)), max: r1(s[s.length - 1]) };
    })
    .sort((a, b) => b.p95 - a.p95);
}

// what onRequest learned about a request, for the hooks after it
type Meta =
  | { kind: "preflight" }
  | { kind: "gate"; site: string | null } // the pair gate or OTel ingest answered: CORS only, as before
  | {
      kind: "app";
      site: string | null;
      url: URL;
      t0: number;
      sid: string | null;
      traceIt: boolean;
      act: boolean;
      actBody: unknown;
      endSpan?: (error?: unknown) => void;
      handleMs?: number;
    };
const metas = new WeakMap<Request, Meta>();
// who each request is (identity.ts), for the hooks and for any route that needs it (whoOf)
const whos = new WeakMap<Request, Who | null>();
export const whoOf = (req: Request): Who | null => whos.get(req) ?? null;

// Request bodies are JSON whatever the content-type says (the web page, the CLI and curl all post JSON, not all of
// them say so). Two named parsers keep the two ways the old router read a body:
//   strict   `await req.json()`: an empty or broken body is an error (the route's error answer, else 500)
//   lenient  `await req.json().catch(() => ({}))`: an empty or broken body is {}
//   strict400  strict, but a broken body is a 400 (the route's old try/catch answered 400)
// Routes name one with `parse: "strict" | "lenient" | "strict400"`; a route that never reads `body` parses nothing.
export const parsers = new Elysia({ name: "purr/parsers" })
  // request.json() itself, so a broken body fails with the very message the old router sent
  .parser("strict", ({ request }) => request.json())
  .parser("lenient", ({ request }) => request.json().catch(() => ({})))
  // strict, inside a route that answers a broken body with 400 (the old read sat in that route's try)
  .parser("strict400", ({ request }) => request.json().catch((e: Error) => Promise.reject(new Fail(400, e.message))))
  .as("global");

// An error that knows its HTTP status. The shell's onError answers it as `{ error }` with that status; anything else is
// a 500 `{ error }`, as the old router's catch-all. (Elysia runs a global onError before a route's own `error` hook and
// the first answer wins, so a route says its status through the error, not through a hook.)
export class Fail extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
// inside a handler whose old code caught its own errors (`catch (e) { return json({ error }, 400) }`):
// `({ body }) => or(400, () => work(body))` answers the same
export async function or<R>(code: number, fn: () => R | Promise<R>): Promise<R> {
  try {
    return await fn();
  } catch (e) {
    throw e instanceof Fail ? e : new Fail(code, messageOf(e));
  }
}
// a body the strict parser could not read arrives as Elysia's ParseError ("Bad Request"): its cause is the JSON error
const messageOf = (e: unknown) => {
  const x = e as Error & { code?: string; cause?: Error };
  return String((x?.code === "parse" && x.cause?.message) || x?.message || e);
};
// the Fail inside an error: itself, or the cause of Elysia's ParseError when a parser failed with one
const failOf = (e: unknown) => (e instanceof Fail ? e : (e as { cause?: unknown })?.cause instanceof Fail ? ((e as { cause: Fail }).cause) : null);

// The 422 body: `{ error, on, property }`. `error` reads like the old answers ("body.title: Expected string"),
// `on` is the slot (params, query, body, headers), `property` the dotted field ("root" for the whole value).
export type ValidationAnswer = { error: string; on: string; property: string };
function validationAnswer(e: ValidationError) {
  const first = e.all[0];
  const p = e.payload as { on?: string; property?: string };
  const on = p.on ?? "body";
  const at = (first?.path ?? "").replace(/^\//, "").replaceAll("/", ".").replace(/^root$/, "");
  // a missing field fails on its parent object ("must have required properties text"): name the field itself
  const missing = (first?.params as { requiredProperties?: string[] } | undefined)?.requiredProperties?.[0];
  const property = (missing ? [at, missing].filter(Boolean).join(".") : at) || p.property || "root";
  const message = missing ? "required" : String(first?.message ?? "invalid");
  const body: ValidationAnswer = { error: `${on}${property === "root" ? "" : `.${property}`}: ${message}`, on, property };
  if (e.status === 500) dlog("app.response-invalid", null, body);
  return new Response(JSON.stringify(e.status === 500 ? { error: `the server's answer did not fit its schema (${body.error})` } : body), {
    status: e.status,
    headers: { "content-type": "application/json" },
  });
}

export type ShellOptions = { machine: string; websocket: unknown };

export function shell(o: ShellOptions) {
  const ipOf = (server: unknown, req: Request) => (server as Server<unknown> | null)?.requestIP(req)?.address;
  return (
    // strictPath: /api/info/ is not /api/info (the old router compared pathnames exactly)
    new Elysia({ name: "purr/shell", strictPath: true, serve: { idleTimeout: 0, websocket: o.websocket } as never })
      .use(parsers)
      // handler time per route, from Elysia's own lifecycle trace (shown in Server-Timing as handle;dur=)
      .use(trace())
      .trace("global", ({ context, onHandle }) => {
        onHandle(({ onStop }) => {
          onStop(({ elapsed }) => {
            const m = metas.get(context.request);
            if (m?.kind !== "app") return;
            m.handleMs = elapsed;
            const k = `${context.request.method} ${(context as { route?: string }).route ?? "?"}`;
            const xs = handleTimes.get(k) ?? [];
            xs.push(elapsed);
            if (xs.length > ROUTE_SAMPLES) xs.shift();
            handleTimes.set(k, xs);
          });
        });
      })
      .onRequest(async ({ request: req, server }) => {
        const url = new URL(req.url);
        const site = siteOf(req);
        if (site && req.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
          metas.set(req, { kind: "preflight" });
          return preflight(req, site);
        }
        // who is this (identity.ts): a signed-in person, a paired device, this computer, a tailnet login; or the page
        // to show instead (sign in, waiting for approval, pair)
        const door = identify(req, url, ipOf(server, req));
        const gate = door.res;
        if (!gate) whos.set(req, door.who);
        if (gate) {
          // pairing and refused actions are audited too (the gate answers before any route)
          if (url.searchParams.has("pair") || (isAction(req, url) && gate.status === 401))
            audit({ ...whoIs(req, ipOf(server, req)), action: url.searchParams.has("pair") ? (gate.status === 302 ? "pair (accepted)" : "pair (refused)") : `${req.method} ${url.pathname} (refused: not paired)`, status: gate.status, machine: o.machine });
          metas.set(req, { kind: "gate", site });
          return gate;
        }
        // OpenTelemetry ingest writes into the debug log: admins only (review #7)
        if (url.pathname.startsWith("/otel/") && door.who?.role !== "admin") {
          metas.set(req, { kind: "gate", site });
          return new Response(JSON.stringify({ error: "admins only" }), { status: 403, headers: { "content-type": "application/json" } });
        }
        if (url.pathname.startsWith("/otel/v1/") && req.method === "POST") {
          metas.set(req, { kind: "gate", site });
          return otelIngest(url.pathname.endsWith("/logs") ? "logs" : "metrics", req);
        }
        const t0 = performance.now();
        const act = isAction(req, url);
        metas.set(req, {
          kind: "app",
          site,
          url,
          t0,
          sid: url.pathname.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0] ?? url.searchParams.get("session"),
          traceIt: url.pathname.startsWith("/api/") && url.pathname !== "/api/debug" && url.pathname !== "/api/debug/client",
          act,
          actBody: act ? await bodyOf(req) : null,
        });
      })
      .onBeforeHandle("global", (c) => {
        const { request: req, status } = c;
        const m = metas.get(req);
        if (m?.kind !== "app") return;
        // the role table (roles.ts): deny by default, then the route's own guard for a user (owner checks)
        const who = whoOf(req);
        const rule = ruleFor(req.method, (c as { route?: string }).route ?? "");
        const no = allowed(who, rule);
        if (no) return status(no.status, { error: no.error });
        if (who && who.role !== "admin" && rule?.guard) {
          const g = rule.guard({ who, params: (c.params ?? {}) as Record<string, string>, query: (c.query ?? {}) as Record<string, unknown>, body: c.body });
          if (g) return status(g.status, { error: g.error });
        }
        if (m.traceIt) m.endSpan = openSpan(`${req.method} ${m.url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, ":id")}`, { query: m.url.search.slice(0, 200) }, m.sid);
        // the API document stays with this machine: a hosted site's page may not read it (server/http/openapi.ts)
        if (m.site && (m.url.pathname === "/openapi" || m.url.pathname.startsWith("/openapi/")))
          return status(403, { error: "origin not allowed" });
        if (m.url.pathname.startsWith("/api/") && !sameOrigin(req))
          // a value, not a Response: a Response here would add `Response` to every route's answer type (Eden, #107)
          return status(403, { error: "origin not allowed" });
      })
      // a user's lists carry only their own rows (roles.ts filters)
      .onAfterHandle("global", (c) => {
        const who = whoOf(c.request);
        if (!who || who.role === "admin") return;
        const rule = ruleFor(c.request.method, (c as { route?: string }).route ?? "");
        if (!rule?.filter) return;
        const v = (c as { responseValue?: unknown }).responseValue;
        // a refusal (status()) or a raw Response passes as it is
        if (v instanceof Response || v instanceof ElysiaStatus || v === undefined) return;
        return rule.filter(v, who, { who, params: (c.params ?? {}) as Record<string, string>, query: (c.query ?? {}) as Record<string, unknown>, body: c.body }) as never;
      })
      // a route that throws answers like the old router's catch-all
      .onError("global", ({ error, request }) => {
        const m = metas.get(request);
        if (m?.kind === "app") m.endSpan?.(error);
        // a request that does not fit its route's schema (params, query, body): 422 with the same { error } every
        // other answer uses, plus where it failed. A RESPONSE that does not fit its schema is the server's own bug: 500.
        if (error instanceof ValidationError) return validationAnswer(error);
        const f = failOf(error);
        return new Response(JSON.stringify({ error: f ? f.message : messageOf(error) }), { status: f ? f.status : 500, headers: { "content-type": "application/json" } });
      })
      .mapResponse("global", ({ request: req, server, responseValue, set }) => {
        const m = metas.get(req);
        if (!m || m.kind === "preflight") return;
        // a Response passes through as it is; a plain value (an object, status()) is mapped by Elysia after this hook,
        // with set.headers merged in. undefined is a WebSocket upgrade.
        const res = responseValue instanceof Response ? responseValue : undefined;
        const code = res ? res.status : responseValue instanceof ElysiaStatus ? Number(responseValue.status) : responseValue === undefined ? 101 : typeof set.status === "number" ? set.status : 200;
        const header = (k: string, v: string) => {
          if (!res) return void (set.headers[k] = v);
          try {
            res.headers.set(k, v);
          } catch {
            /* a proxied response keeps its headers immutable */
          }
        };
        if (m.kind === "gate") return res && withCors(res, m.site);
        m.endSpan?.();
        const ms = performance.now() - m.t0;
        // purrbot's own request telemetry (skip the debug stream itself and static files)
        if (m.traceIt) {
          dlog("app.http", null, { method: req.method, path: m.url.pathname + (m.url.search.length < 200 ? m.url.search : ""), status: code, ms: Math.round(ms) });
          routeTime(req.method, m.url.pathname, ms);
          if (code !== 101) header("server-timing", `app;dur=${ms.toFixed(1)}${m.handleMs !== undefined ? `, handle;dur=${m.handleMs.toFixed(1)}` : ""}`); // DevTools > Network > Timing
        }
        if (m.act)
          audit({ ...whoIs(req, ipOf(server, req), whoOf(req)), action: `${req.method} ${m.url.pathname}`, query: m.url.search.replace(/([?&]pair=)[^&]+/, "$1***").slice(0, 200) || undefined, body: m.actBody, status: code, ms: Math.round(performance.now() - m.t0), machine: o.machine });
        if (!m.site) return res;
        if (res) return withCors(res, m.site);
        set.headers["access-control-allow-origin"] = m.site;
        set.headers.vary = "Origin";
      })
  );
}
