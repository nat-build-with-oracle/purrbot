// /api/brain behind the real shell. Only routes that stop before maw brain runs: status, on/off, overview, node and
// graph on throwaway folders, and the validation of search and build (those spawn maw brain, never reached here).
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "./harness";

let h: Awaited<ReturnType<typeof harness>>;
let dir = "";
beforeAll(async () => {
  const { brainRoutes } = await import("../../../server/routes/brain");
  h = await harness(() => brainRoutes);
  dir = mkdtempSync(join(tmpdir(), "purr-brain-"));
});
const q = (path: string, cwd: string, extra = "") => `/api/brain${path}?cwd=${encodeURIComponent(cwd)}${extra}`;

test("status of a folder with no brain: the fields it has, none it lacks", async () => {
  const r = await h.call("GET", q("", dir));
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ here: true, project: false, built: false, on: false });
});

test("status of a built brain keeps every field, pending included", async () => {
  const b = mkdtempSync(join(tmpdir(), "purr-brain-built-"));
  mkdirSync(join(b, ".brain"));
  mkdirSync(join(b, "ψ"));
  writeFileSync(join(b, ".brain", "brain.json"), JSON.stringify({ inputs: ["ψ"], last_build: { built: "2026-12-01T09:30:00+0700", points: 12, total_seconds: 3.5 }, serve: { port: 7000 } }));
  writeFileSync(join(b, "ψ", "new.md"), "# new\n");
  const r = await h.call("GET", q("", b));
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ here: true, project: true, built: true, on: true, points: 12, builtAt: "2026-12-01T09:30:00+0700", seconds: 3.5, port: 7000, pending: 1, newest: "ψ/new.md" });
});

test("PUT turns recall off in the folder's own bot.json", async () => {
  const r = await h.call("PUT", "/api/brain", { cwd: dir, on: false });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ project: false, on: false });
  expect(JSON.parse(readFileSync(join(dir, ".purrbot", "bot.json"), "utf8"))).toEqual({ brain: false });
});

test("PUT with on as a string is a 422", async () => {
  const r = await h.call("PUT", "/api/brain", { cwd: dir, on: "yes" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "on" });
});

test("PUT with a broken body is still the old 400", async () => {
  const r = await h.call("PUT", "/api/brain", "{nope");
  expect(r.status).toBe(400);
  expect(typeof (r.body as { error: string }).error).toBe("string");
});

test("overview of a brain never built is {}", async () => {
  const r = await h.call("GET", q("/overview", dir));
  expect(r.status).toBe(200);
  expect(r.body).toEqual({});
});

test("node with a non-number index is a 422; a missing brain is a 400", async () => {
  const bad = await h.call("GET", q("/node", dir, "&i=abc"));
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "query", property: "i" });
  const none = await h.call("GET", q("/node", dir, "&i=3"));
  expect(none.status).toBe(400);
});

test("graph of a brain never built is a 400 { error }", async () => {
  const r = await h.call("GET", q("/graph", dir));
  expect(r.status).toBe(400);
  expect(Object.keys(r.body as object)).toEqual(["error"]);
});

test("search with k as a string is a 422 (before maw brain runs)", async () => {
  const r = await h.call("POST", "/api/brain/search", { cwd: dir, q: "x", k: "5" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "k" });
});

test("build with a number for a name is a 422, streamed or not (before maw brain runs)", async () => {
  for (const path of ["/api/brain/build", "/api/brain/build?stream=1"]) {
    const r = await h.call("POST", path, { cwd: dir, name: 5 });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ on: "body", property: "name" });
  }
});

test("build of a folder that is not there is the old 400", async () => {
  const r = await h.call("POST", "/api/brain/build", { cwd: join(dir, "not-here") });
  expect(r.status).toBe(400);
  expect((r.body as { error: string }).error).toStartWith("no such folder:");
});

test("a streamed build stays NDJSON: a folder that is not there is one error line (maw brain never runs)", async () => {
  const r = await h.call("POST", "/api/brain/build?stream=1", { cwd: join(dir, "not-here") });
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toBe("application/x-ndjson");
  expect(r.body).toEqual({ type: "error", message: `this bot's folder is not on this machine: ${join(dir, "not-here")}` });
});

test("node: a memory, and null past the end of its shard", async () => {
  const b = mkdtempSync(join(tmpdir(), "purr-brain-node-"));
  mkdirSync(join(b, ".brain", "p"), { recursive: true });
  writeFileSync(join(b, ".brain", "meta.json"), JSON.stringify({ shard: 64, groups: [{ title: "#notes" }] }));
  writeFileSync(join(b, ".brain", "p", "0.json"), JSON.stringify([[Date.UTC(2026, 0, 2), 0, null, [[0, "Rollback", "How we roll back.", null]]]]));
  const one = await h.call("GET", q("/node", b, "&i=0"));
  expect(one.status).toBe(200);
  expect(one.body).toEqual({ i: 0, title: "Rollback", text: "How we roll back.", at: "2026-01-02" });
  const past = await h.call("GET", q("/node", b, "&i=5"));
  expect(past.status).toBe(200);
  expect(past.body).toBeNull();
});
