// The page's own telemetry, sent to the server's debug log (POST /api/debug/client).
import { apiUrl, backend, hosted } from "./host";
type Payload = { kind: string; session?: string | null; data?: unknown };

export function report(kind: string, data: unknown = {}, session: string | null = null) {
  const body: Payload = { kind, session, data };
  if (hosted && !backend()) return; // a hosted page with no machine chosen yet has nobody to tell
  // a hosted page (another origin) skips sendBeacon: it always sends cookies, and purrbot's CORS allows none
  (!backend() && navigator.sendBeacon?.("/api/debug/client", new Blob([JSON.stringify(body)], { type: "application/json" }))) ||
    fetch(apiUrl("/api/debug/client"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

export function installTelemetry() {
  window.addEventListener("error", (e: ErrorEvent) => report("error", { message: e.message, at: `${e.filename}:${e.lineno}:${e.colno}` }));
  window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) =>
    report("unhandledrejection", { reason: String(e.reason?.message ?? e.reason) }),
  );
  // every fetch from the page: path, status, time, and failures
  const orig = window.fetch.bind(window);
  const wrapped = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/debug")) return orig(input, init);
    const t0 = performance.now();
    try {
      const r = await orig(input, init);
      const ms = Math.round(performance.now() - t0);
      if (!r.ok || ms > 800) report("fetch", { url, method: init?.method ?? "GET", status: r.status, ms, slow: ms > 800 });
      return r;
    } catch (err) {
      if ((err as Error).name !== "AbortError") report("fetch.failed", { url, method: init?.method ?? "GET", error: String((err as Error).message) });
      throw err;
    }
  };
  window.fetch = Object.assign(wrapped, { preconnect: () => {} }) as typeof fetch;
  report("page.load", { url: location.href, viewport: `${innerWidth}x${innerHeight}`, ua: navigator.userAgent.slice(0, 120) });
}
