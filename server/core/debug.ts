// Debug log: everything that happens behind the page, kept in memory and streamed to the Debug panel (SSE).
// Never holds secret values: env is logged as variable names only.

import { AsyncLocalStorage } from "node:async_hooks";

export type DebugEvent = { seq: number; t: number; session: string | null; kind: string; data: unknown };

const MAX = 4000;
const ring: DebugEvent[] = [];
const subs = new Set<(e: DebugEvent) => void>();
let seq = 0;

export function dlog(kind: string, session: string | null, data: unknown = {}) {
  const e: DebugEvent = { seq: ++seq, t: Date.now(), session, kind, data };
  ring.push(e);
  if (ring.length > MAX) ring.splice(0, ring.length - MAX);
  for (const s of subs) s(e);
}

// The env a child gets, as names grouped by where they matter. Values never leave the server.
export function envNames(env: Record<string, string>) {
  const keys = Object.keys(env).sort();
  return {
    count: keys.length,
    claude: keys.filter((k) => /^(ANTHROPIC_|CLAUDE_|API_TIMEOUT_MS$)/.test(k)),
    tokenName: env.CLAUDE_TOKEN_NAME ?? null,
  };
}

// GET /api/debug?session=<id>: replay what is kept for that session (or everything), then stream live.
export function debugStream(req: Request, session: string | null) {
  const match = (e: DebugEvent) => !session || e.session === session || e.session === null;
  const enc = new TextEncoder();
  let unsub = () => {};
  const stream = new ReadableStream({
    start(ctrl) {
      const send = (e: DebugEvent) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      for (const e of ring) if (match(e)) send(e);
      const fn = (e: DebugEvent) => match(e) && send(e);
      subs.add(fn);
      const ping = setInterval(() => ctrl.enqueue(enc.encode(": ping\n\n")), 15000);
      unsub = () => {
        subs.delete(fn);
        clearInterval(ping);
      };
      req.signal.addEventListener("abort", () => {
        unsub();
        try {
          ctrl.close();
        } catch {}
      });
    },
    cancel() {
      unsub();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
}

// Claude Code's own OpenTelemetry, exported as OTLP http/json to this server (never anywhere else).
// Turned on per process when debug is on; see otelEnv().
export function otelEnv(port: number): Record<string, string> {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: "1",
    OTEL_LOGS_EXPORTER: "otlp",
    OTEL_METRICS_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}/otel`,
    OTEL_LOGS_EXPORT_INTERVAL: "1000",
    OTEL_METRIC_EXPORT_INTERVAL: "5000",
    OTEL_LOG_USER_PROMPTS: "1",
    OTEL_LOG_TOOL_DETAILS: "1",
  };
}

type AnyValue = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean; arrayValue?: { values?: AnyValue[] } };
type KV = { key: string; value: AnyValue };
const val = (v?: AnyValue): unknown =>
  v?.stringValue ?? (v?.intValue !== undefined ? Number(v.intValue) : undefined) ?? v?.doubleValue ?? v?.boolValue ?? v?.arrayValue?.values?.map(val);
const attrs = (list?: KV[]) => Object.fromEntries((list ?? []).map((a) => [a.key, val(a.value)]));

// POST /otel/v1/logs and /otel/v1/metrics
export async function otelIngest(kind: "logs" | "metrics", req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  let n = 0;
  if (kind === "logs") {
    for (const rl of (body.resourceLogs as { scopeLogs?: { logRecords?: { body?: AnyValue; attributes?: KV[] }[] }[] }[]) ?? [])
      for (const sl of rl.scopeLogs ?? [])
        for (const r of sl.logRecords ?? []) {
          const a = attrs(r.attributes);
          const name = String(a["event.name"] ?? val(r.body) ?? "log").replace(/^claude_code\./, "");
          dlog(`otel.${name}`, (a["session.id"] as string) ?? null, a);
          n++;
        }
  } else {
    for (const rm of (body.resourceMetrics as { scopeMetrics?: { metrics?: Record<string, unknown>[] }[] }[]) ?? [])
      for (const sm of rm.scopeMetrics ?? [])
        for (const m of sm.metrics ?? []) {
          const data = (m.sum ?? m.gauge ?? m.histogram) as { dataPoints?: { asDouble?: number; asInt?: string; attributes?: KV[] }[] } | undefined;
          for (const p of data?.dataPoints ?? []) {
            const a = attrs(p.attributes);
            dlog("otel.metric", (a["session.id"] as string) ?? null, { name: m.name, value: p.asDouble ?? Number(p.asInt ?? 0), ...a });
            n++;
          }
        }
  }
  return new Response(JSON.stringify({ partialSuccess: {}, accepted: n }), { headers: { "content-type": "application/json" } });
}

// Call tracing: which function called which, how long each took. A span knows its parent through
// AsyncLocalStorage, so nested calls (route -> turn -> envFor -> direnv) form a tree in the Debug panel.
const ctx = new AsyncLocalStorage<{ span: string; session: string | null }>();
let spanSeq = 0;

// The same span as traced(), opened by one hook and closed by another (the Elysia shell in http.ts): the rest of the
// request runs inside it, so calls made by the route handler nest under it in the Debug panel.
export function openSpan(name: string, info: Record<string, unknown>, session?: string | null) {
  const parent = ctx.getStore();
  const span = `s${++spanSeq}`;
  const sid = session !== undefined ? session : (parent?.session ?? null);
  const t0 = performance.now();
  dlog("call", sid, { span, parent: parent?.span ?? null, name, phase: "start", info });
  ctx.enterWith({ span, session: sid });
  let done = false;
  return (error?: unknown) => {
    if (done) return;
    done = true;
    dlog("call", sid, {
      span,
      parent: parent?.span ?? null,
      name,
      phase: "end",
      ms: Math.round((performance.now() - t0) * 10) / 10,
      ...(error ? { error: String((error as Error)?.message ?? error) } : {}),
    });
  };
}

export function traced<T>(name: string, info: Record<string, unknown>, fn: () => T, session?: string | null): T {
  const parent = ctx.getStore();
  const span = `s${++spanSeq}`;
  const sid = session !== undefined ? session : (parent?.session ?? null);
  const t0 = performance.now();
  dlog("call", sid, { span, parent: parent?.span ?? null, name, phase: "start", info });
  const end = (error?: unknown) =>
    dlog("call", sid, {
      span,
      parent: parent?.span ?? null,
      name,
      phase: "end",
      ms: Math.round((performance.now() - t0) * 10) / 10,
      ...(error ? { error: String((error as Error)?.message ?? error) } : {}),
    });
  return ctx.run({ span, session: sid }, () => {
    try {
      const out = fn();
      if (out instanceof Promise) return out.then((v) => (end(), v), (e) => (end(e), Promise.reject(e))) as T;
      end();
      return out;
    } catch (e) {
      end(e);
      throw e;
    }
  });
}

// Mark the session of the current span once it becomes known (a new chat learns its id from init).
export const currentSpan = () => ctx.getStore()?.span ?? null;
