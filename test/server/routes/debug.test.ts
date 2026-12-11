// /api/debug behind the real shell: the page's telemetry and the timing tables. The SSE stream is not read here
// (it never ends by itself).
import { beforeAll, expect, test } from "bun:test";
import { harness } from "./harness";

let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  const { debugRoutes } = await import("../../../server/routes/debug");
  h = await harness(() => debugRoutes);
});

test("the page's telemetry is logged: { ok: true }", async () => {
  const r = await h.call("POST", "/api/debug/client", { kind: "fetch.failed", session: null, data: { url: "/api/x", status: 502 } });
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ ok: true });
});

test("an empty or broken body is still fine (lenient)", async () => {
  expect((await h.call("POST", "/api/debug/client", "")).status).toBe(200);
  expect((await h.call("POST", "/api/debug/client", "{nope")).body).toEqual({ ok: true });
});

test("a kind that is not a string is a 422", async () => {
  const r = await h.call("POST", "/api/debug/client", { kind: 5 });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "kind" });
});

test("the route table keeps every column", async () => {
  // /api/debug itself is not timed: any other path is, even one no route answers
  await h.call("GET", "/api/nothing-here");
  const r = await h.call("GET", "/api/debug/routes");
  expect(r.status).toBe(200);
  const row = (r.body as Record<string, unknown>[]).find((x) => x.route === "GET /api/nothing-here");
  expect(Object.keys(row!).sort()).toEqual(["count", "max", "p50", "p95", "route", "totalMs"]);
  const hs = await h.call("GET", "/api/debug/handlers");
  expect(hs.status).toBe(200);
  expect(Array.isArray(hs.body)).toBe(true);
});
