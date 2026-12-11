// The typed client for the purrbot API (Eden treaty): every route's params, query, body, answer and typed error
// come from the server's own schemas through `import type { App }`. A type-only import: no server code reaches the
// web bundle (vite drops it; checked in #107 by searching dist/ for server-only strings).
//
// Requests go out as "/api/..." paths through the page's own fetch, so a hosted page (ginger / lilac / flame)
// still reaches the machine it was pointed at: host.ts patches fetch("/api/...") once for the whole app.
import { treaty } from "@elysia/eden";
import type { App } from "../../../server/app";

const here = () => (typeof location === "undefined" ? "http://127.0.0.1" : location.origin);

export const api = treaty<App>(here(), {
  fetcher: ((input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    return fetch(u.pathname + u.search, init);
  }) as typeof fetch,
  // the API sends ISO dates as plain strings on purpose; keep them strings (the schemas say string)
  parseDate: false,
});

// An Eden answer to a value, or a thrown Error carrying the server's `{ error }` text (what asJson() did by hand).
export async function ok<T>(p: Promise<{ data: T; error: null } | { data: null; error: { status: number; value: unknown } }>): Promise<T> {
  const r = await p;
  if (r.error) {
    const v = r.error.value as { error?: string; detail?: string; message?: string } | string | null;
    throw new Error((typeof v === "string" ? v : (v?.error ?? v?.detail ?? v?.message)) ?? `HTTP ${r.error.status}`);
  }
  return r.data as T;
}
