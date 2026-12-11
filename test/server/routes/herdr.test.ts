// The herdr routes behind purrbot's shell. Never reaches a real herdr, tailscale or claude: every answer route of this
// group reads herdr, so the route calls here stop at validation (422) or the handler's own 400. The 200 shapes are
// proved apart: each model behind a tiny Elysia route that returns a realistic answer (nulls and absent fields as
// herdr gives them), so a field the model forgot or a null it refuses shows up here, not as a live 500.
import { beforeAll, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { harness, ID } from "./harness";
import { herdrRoutes } from "../../../server/routes/herdr";
import { herdrModels } from "../../../server/models/herdr";

let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  // the routes under test read nothing from purr; anything they touch throws
  h = await harness((purr) => herdrRoutes(purr));
});

// the answer, after Elysia's response schema had it: equal to what went in = no field dropped, nothing refused
const through = async (model: keyof typeof herdrModels, answer: unknown) => {
  const app = new Elysia().model(herdrModels).get("/x", { response: { 200: model } }, () => answer as never); // the sample is unknown here: the route's schema is what is under test
  const res = await app.handle(new Request("http://x/x"));
  return { status: res.status, body: await res.json() };
};

test("HerdrAgent keeps every field, and a null name from herdr", async () => {
  const a = { sessionId: ID, pane: "w1A:p2", hsession: "alpha", status: "idle", title: "demo", name: null, cwd: "/home/you/Code/demo-app", workspace: "demo-app", branch: "main" };
  expect(await through("HerdrAgent", a)).toEqual({ status: 200, body: a });
});

test("AgentsResponse: a pane row, a background row with no pane, a headless row", async () => {
  const b = {
    at: 1,
    daemon: false,
    rows: [
      { kind: "pane", agent: "claude", status: "working", flag: "STALLED", ageMin: 12.5, sessionId: ID, hsession: "alpha", pane: "w1A:p2", name: "demo", cwd: "/home/you/Code/demo-app", title: "fix the build" },
      { kind: "background", agent: "claude", status: "busy", flag: "DEADREC", ageMin: null, sessionId: ID, cwd: "/home/you/Code/demo-app" },
      { kind: "headless", agent: "claude", status: "headless", flag: "", ageMin: 0.5, sessionId: ID, cwd: "/home/you/Code/demo-app", programmatic: true },
    ],
    throwaway: { probe: 2 },
  };
  expect(await through("AgentsResponse", b)).toEqual({ status: 200, body: b });
});

test("SpacesResponse keeps spaces, panes, closed worktrees and RAM groups", async () => {
  const pane = { pane: "w1A:p2", agent: null, status: "shell", sessionId: "", rssMb: 40, top: "bun server.ts", parts: [{ what: "bun server.ts", rssMb: 38, n: 1 }], pid: 0, agentMb: 0, cwd: "/home/you/Code/demo-app" };
  const b = {
    at: 1,
    spaces: [{ hsession: "alpha", id: "w1A", label: "demo-app", repo: "demo-app", checkout: "/home/you/Code/demo-app", linked: false, root: "/home/you/Code/demo-app", number: 1, status: "", branch: "main", dirty: 2, panes: [pane], rssMb: 40 }],
    closed: [{ repo: "demo-app", path: "/home/you/Code/demo-app/wt/old", branch: "old" }],
    outside: [{ pid: 9, rssMb: 300, cmd: "claude -p" }],
    top: [{ what: "claude (agent)", where: "outside herdr", rssMb: 300, n: 1, pids: [9] }],
    totalMb: 16384,
  };
  expect(await through("SpacesResponse", b)).toEqual({ status: 200, body: b });
});

test("HerdrLayout, HerdrMap and HerdrTargets keep their cached marks and nulls", async () => {
  const layout = {
    sessions: [{ name: "alpha", workspaces: [{ id: "w1A", label: "demo-app", branch: null, worktree: false, cwd: "", panes: 1, status: "unknown", focused: true, bot: false, agents: [{ pane: "w1A:p2", kind: "claude", status: "idle", name: null, sessionId: null, current: false }] }] }],
    cachedAt: 1,
    stale: true,
  };
  expect(await through("HerdrLayout", layout)).toEqual({ status: 200, body: layout });
  const map = {
    machine: "alpha",
    sessions: [
      { name: "default", machine: "alpha", via: null, host: null, running: false, error: null, workspaces: [] },
      { name: "default", machine: "beta", via: "beta-label", host: "beta.example", running: true, error: null, workspaces: [{ id: "w1A", label: "demo-app", status: "idle", focused: false, panes: 1, branch: null, agents: [{ pane: "w1A:p1", kind: "claude", status: "idle", title: "", cwd: "", sessionId: ID }] }] },
    ],
    cachedAt: 1,
    stale: false,
  };
  expect(await through("HerdrMap", map)).toEqual({ status: 200, body: map });
  const targets = {
    board: false,
    machine: "alpha",
    sessions: [
      { ref: "alpha:default", machine: "alpha", name: "default", local: true, ok: true, spaces: 2, agents: 1, botSpaces: ["demo-app"], originalHere: true },
      { ref: "alpha:other", machine: "alpha", name: "other", local: true, ok: false, error: "stopped", spaces: 0, agents: 0, botSpaces: [], originalHere: false },
    ],
    suggested: "alpha:default",
    cachedAt: 1,
    stale: false,
  };
  expect(await through("HerdrTargets", targets)).toEqual({ status: 200, body: targets });
});

test("HerdrMoveResult and HerdrShowResult", async () => {
  const moved = { moved: [{ sessionId: ID, pane: "w1A:p2", hsession: "alpha" }], skipped: [{ sessionId: ID, reason: "not open in herdr" }], filed: [{ sessionId: ID, workspace: "local", bot: "demo", name: "Demo" }] };
  expect(await through("HerdrMoveResult", moved)).toEqual({ status: 200, body: moved });
  const shown = { hsession: "alpha", pane: "w1A:p2", how: "raised" };
  expect(await through("HerdrShowResult", shown)).toEqual({ status: 200, body: shown });
});

test("GET /api/agents with a non-number minutes is 422 on query", async () => {
  const r = await h.call("GET", "/api/agents?minutes=soon");
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "query", property: expect.stringContaining("minutes") });
  expect(typeof (r.body as { error: unknown }).error).toBe("string");
});

test("POST /api/herdr/show: a bad session name is still the handler's 400", async () => {
  const r = await h.call("POST", "/api/herdr/show", { hsession: "no spaces allowed" });
  expect(r.status).toBe(400);
  expect(r.body).toEqual({ error: "bad herdr session, workspace or pane" });
});

test("POST /api/herdr/show: a missing session is still 400", async () => {
  const r = await h.call("POST", "/api/herdr/show", {});
  expect(r.status).toBe(400);
});

test("POST /api/herdr/show: a number for hsession is 422 on body", async () => {
  const r = await h.call("POST", "/api/herdr/show", { hsession: 5 });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: expect.stringContaining("hsession") });
});

test("POST /api/herdr/move: sessionIds that is not a list is 422 on body", async () => {
  const r = await h.call("POST", "/api/herdr/move", { sessionIds: ID });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: expect.stringContaining("sessionIds") });
});
