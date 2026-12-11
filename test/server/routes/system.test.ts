// The system routes behind purrbot's shell, with a fake purr: pure answers only (no tailscale, no herdr, no git).
import { beforeAll, expect, test } from "bun:test";
import { harness, ID } from "./harness";
import { systemRoutes } from "../../../server/routes/system";

let h: Awaited<ReturnType<typeof harness>>;
const where = (cwd: string) => (cwd.endsWith("demo-app") ? { git: true, branch: "main", worktree: null } : { git: false, branch: null, worktree: null });
beforeAll(async () => {
  h = await harness((purr) => systemRoutes(purr), {
    host: "127.0.0.1",
    port: 4799,
    defaultPort: 4747,
    machine: "alpha",
    version: "26.12.11",
    claude: () => undefined,
    claudeVersion: () => null,
    working: () => [ID],
    sessionStates: async () => [{ session: ID, state: "work", cwd: "/home/you/Code/demo-app", internal: "dropped" }],
    gitWhere: where,
  });
});

test("GET /api/info answers every Info field", async () => {
  const r = await h.call("GET", "/api/info");
  expect(r.status).toBe(200);
  const b = r.body as Record<string, unknown>;
  expect(b).toMatchObject({ host: "127.0.0.1", port: 4799, machine: "alpha", version: "26.12.11", claude: "bundled", claudeVersion: null, terminals: [] });
  expect(Object.keys(b).sort()).toEqual(["charter", "claude", "claudeVersion", "configFile", "gateway", "host", "machine", "port", "sites", "terminals", "uploads", "version"]);
});

test("GET /api/working answers the fake's ids", async () => {
  const r = await h.call("GET", "/api/working");
  expect(r.status).toBe(200);
  expect(r.body).toEqual([ID]);
});

test("GET /api/session-states keeps the SessionState fields and drops others", async () => {
  const r = await h.call("GET", "/api/session-states");
  expect(r.status).toBe(200);
  expect(r.body).toEqual([{ session: ID, state: "work", cwd: "/home/you/Code/demo-app" }]);
});

test("GET /api/peer: this machine and an unknown peer", async () => {
  expect((await h.call("GET", "/api/peer?machine=ALPHA")).body).toEqual({ local: true, host: "alpha" });
  expect((await h.call("GET", "/api/peer")).body).toEqual({ local: true, host: "alpha" });
  expect((await h.call("GET", "/api/peer?machine=beta")).body).toEqual({ local: false, machine: "beta", url: null });
});

test("GET /api/where: one cwd, several, and a relative one left out", async () => {
  expect((await h.call("GET", "/api/where?cwd=/home/you/Code/demo-app")).body).toEqual({ "/home/you/Code/demo-app": { git: true, branch: "main", worktree: null } });
  const r = await h.call("GET", "/api/where?cwd=/home/you/Code/demo-app&cwd=/tmp/x&cwd=relative");
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ "/home/you/Code/demo-app": { git: true, branch: "main", worktree: null }, "/tmp/x": { git: false, branch: null, worktree: null } });
  expect((await h.call("GET", "/api/where")).body).toEqual({});
});

test("GET /api/audit: an empty log, and a bad limit is 422 on query", async () => {
  const ok = await h.call("GET", "/api/audit?limit=5");
  expect(ok.status).toBe(200);
  expect(Array.isArray(ok.body)).toBe(true);
  const bad = await h.call("GET", "/api/audit?limit=lots");
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "query", property: expect.stringContaining("limit") });
});

test("GET /api/pool and /api/pool/omp: nothing warm", async () => {
  const r = await h.call("GET", "/api/pool");
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ warm: [] });
  expect(typeof (r.body as { engine: unknown }).engine).toBe("string");
  expect((await h.call("GET", "/api/pool/omp")).body).toEqual([]);
});

test("POST /api/pool/release: nothing warm is released; a non-list is 422", async () => {
  const ok = await h.call("POST", "/api/pool/release", { sessions: [ID, "not-a-uuid"] });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ released: [] });
  // lenient: an empty body is {} and still answers
  expect((await h.call("POST", "/api/pool/release")).body).toEqual({ released: [] });
  const bad = await h.call("POST", "/api/pool/release", { sessions: ID });
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "body", property: expect.stringContaining("sessions") });
});

test("POST /api/pair: renew that is not a boolean is 422 on body", async () => {
  const r = await h.call("POST", "/api/pair", { renew: "yes" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: expect.stringContaining("renew") });
});
