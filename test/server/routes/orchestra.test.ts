// /api/orchestra behind the real shell. Nothing here reaches a session: unknown bots (404), bad input (400/422), and
// a sync put straight into the in-memory table to check the answer's shape.
import { beforeAll, expect, test } from "bun:test";
import { harness, ID } from "./harness";
import type { Sync } from "../../../server/core/orchestra";

let h: Awaited<ReturnType<typeof harness>>;
let syncs: Map<string, Sync>;
beforeAll(async () => {
  const { orchestraRoutes } = await import("../../../server/routes/orchestra");
  syncs = (await import("../../../server/core/orchestra")).syncs;
  // addReport is handed syncDeps but never uses them for an unknown sync
  h = await harness((purr) => orchestraRoutes(purr), { syncDeps: {} });
});

test("tree of an unknown bot is a 404 { error }", async () => {
  const r = await h.call("GET", "/api/orchestra/tree?ws=nope&bot=alpha");
  expect(r.status).toBe(404);
  expect(r.body).toEqual({ error: "no such bot in that workspace" });
});

test("tree without ws is a 422", async () => {
  const r = await h.call("GET", "/api/orchestra/tree?bot=alpha");
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "query" });
  expect((r.body as { error: string }).error).toContain("ws");
});

test("sync: minutes as a string is a 422; null (the CLI's NaN) passes validation", async () => {
  const bad = await h.call("POST", "/api/orchestra/sync", { ws: "nope", bot: "alpha", minutes: "6" });
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "body", property: "minutes" });
  const nul = await h.call("POST", "/api/orchestra/sync", { ws: "nope", bot: "alpha", minutes: null });
  expect(nul.status).toBe(404);
});

test("send to an unknown bot is a 404; without text a 422", async () => {
  expect((await h.call("POST", "/api/orchestra/send", { ws: "nope", bot: "alpha", text: "hi" })).status).toBe(404);
  const r = await h.call("POST", "/api/orchestra/send", { ws: "nope", bot: "alpha" });
  expect(r.status).toBe(422);
  expect(r.body).toEqual({ error: "body: must have required properties text", on: "body", property: "root" });
});

test("reply keeps its 400 for a bad session id, 422 for a missing text", async () => {
  const r = await h.call("POST", "/api/orchestra/reply", { session: "not-a-uuid", text: "x" });
  expect(r.status).toBe(400);
  expect(r.body).toEqual({ error: "reply needs {session, text}" });
  expect((await h.call("POST", "/api/orchestra/reply", { session: ID })).status).toBe(422);
});

test("a sync's answer keeps every field, each kind of delivered", async () => {
  const report = { session: ID, branch: "feat-x", cwd: "/home/you/Code/demo-app", where: { machine: "demo", herdr: "demo", pane: "w1:p2" }, via: "live" as const, text: null, at: null };
  const base = { bot: { ws: "demo-team", id: "alpha", name: "Alpha" }, main: ID, mainCwd: "/home/you/Code/demo-app", ask: "status?", started: 1, deadline: 2, reports: [report] };
  syncs.set("aaaaaa", { id: "aaaaaa", ...base, delivered: null });
  syncs.set("bbbbbb", { id: "bbbbbb", ...base, delivered: { to: "main (turn)", at: 3 } });
  syncs.set("cccccc", { id: "cccccc", ...base, delivered: { error: "no main" } });
  for (const id of ["aaaaaa", "bbbbbb", "cccccc"]) {
    const r = await h.call("GET", `/api/orchestra/sync/${id}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(JSON.parse(JSON.stringify(syncs.get(id))));
  }
  syncs.delete("aaaaaa"), syncs.delete("bbbbbb"), syncs.delete("cccccc");
});

test("an unknown sync is a 404; a sync id of the wrong shape is the catch-all 404", async () => {
  expect((await h.call("GET", "/api/orchestra/sync/zzzzzz")).body).toEqual({ error: "no such sync" });
  const r = await h.call("POST", "/api/orchestra/sync/zzzzzz/report", { session: "1111", text: "done" });
  expect(r.status).toBe(404);
  expect(r.body).toEqual({ error: "no such sync or session" });
  expect((await h.call("GET", "/api/orchestra/sync/TOO-LONG")).status).toBe(404);
});

test("report without text is a 422", async () => {
  const r = await h.call("POST", "/api/orchestra/sync/zzzzzz/report", { session: "1111" });
  expect(r.status).toBe(422);
  expect(r.body).toEqual({ error: "body: must have required properties text", on: "body", property: "root" });
});
