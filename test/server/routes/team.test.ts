// Workspaces, bots and teams behind the real shell (harness.ts). workspaces.ts, keep.ts and prefs.ts read their paths
// through dataDir() at call time, so what is written here lands in the harness's throwaway PURRBOT_DATA_DIR. Nothing
// reaches herdr or claude: team control, trust and /api/local are only called with input that stops first (404, 400,
// 422), and New bot only with bodies the handler refuses before it makes a folder.
import { beforeAll, expect, test } from "bun:test";
import { harness } from "./harness";
import { teamRoutes } from "../../../server/routes/team";

let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  delete process.env.PURRBOT_PREFS;
  h = await harness((purr) => teamRoutes(purr));
});

test("a workspace is made, listed after This computer, read back and deleted", async () => {
  const made = await h.call("POST", "/api/workspaces/new", { name: "Demo team" });
  expect(made.status).toBe(200);
  expect(made.body).toMatchObject({ id: "demo-team", name: "Demo team", kind: "team", source: { type: "manual", path: "" }, teams: [{ name: "Demo team" }], bots: [] });
  const list = await h.call("GET", "/api/workspaces");
  expect(list.body).toEqual([
    { id: "local", name: "This computer", kind: "local" },
    { id: "demo-team", name: "Demo team", kind: "team", source: { type: "manual", path: "" }, importedAt: (made.body as { importedAt: string }).importedAt, bots: 0 },
  ]);
  expect((await h.call("GET", "/api/workspaces/demo-team")).body).toEqual(made.body);
  expect(await h.call("DELETE", "/api/workspaces/demo-team")).toMatchObject({ status: 200, body: { ok: true } });
  expect(await h.call("GET", "/api/workspaces/demo-team")).toMatchObject({ status: 404, body: { error: "no such workspace" } });
});

test("a workspace name that is not a string is 422; an empty one stays 400", async () => {
  const r = await h.call("POST", "/api/workspaces/new", { name: 5 });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "name" });
  expect(await h.call("POST", "/api/workspaces/new", { name: " " })).toMatchObject({ status: 400, body: { error: "a workspace needs a name" } });
});

test("import without a path is 422; an unknown type is 422", async () => {
  expect((await h.call("POST", "/api/workspaces/import", { type: "fleet" })).status).toBe(422);
  expect((await h.call("POST", "/api/workspaces/import", { type: "zip", path: "/home/you/team.yaml" })).status).toBe(422);
  expect(await h.call("POST", "/api/workspaces/import", { path: "/home/you/nowhere/team.yaml" })).toMatchObject({ status: 400, body: { error: "not found: /home/you/nowhere/team.yaml" } });
});

test("check: no path stays 400; a missing file is a TeamCheck with an error line", async () => {
  expect(await h.call("POST", "/api/workspaces/check", {})).toMatchObject({ status: 400, body: { error: "path?" } });
  const r = await h.call("POST", "/api/workspaces/check", { path: "/home/you/nowhere/team.yaml" });
  expect(r).toMatchObject({ status: 200, body: { type: null, path: "/home/you/nowhere/team.yaml", bots: 0, teams: 0, ok: false, lines: [{ level: "error", where: "file" }] } });
});

test("add: a cwd that is not a string is 422; bot settings with a bad aliases type are 422", async () => {
  await h.call("POST", "/api/workspaces/new", { name: "Alpha team" });
  expect((await h.call("POST", "/api/workspaces/alpha-team/add", { cwd: 1 })).status).toBe(422);
  expect(await h.call("POST", "/api/workspaces/alpha-team/add", { cwd: "/home/you/nowhere" })).toMatchObject({ status: 400 });
  expect((await h.call("PUT", "/api/workspaces/alpha-team/bots/alpha", { aliases: 3 })).status).toBe(422);
  expect(await h.call("PUT", "/api/workspaces/alpha-team/bots/alpha", { mainSession: null })).toMatchObject({ status: 400, body: { error: "no such bot" } });
});

test("team control, trust and charter stop at 404 for an unknown workspace (no herdr)", async () => {
  expect(await h.call("GET", "/api/workspaces/nowhere/live")).toMatchObject({ status: 404, body: { error: "no such workspace" } });
  expect(await h.call("POST", "/api/workspaces/nowhere/bots/alpha/wake")).toMatchObject({ status: 404, body: { error: "no such workspace" } });
  expect(await h.call("POST", "/api/workspaces/nowhere/bots/alpha/trust")).toMatchObject({ status: 404, body: { error: "no such member" } });
  expect(await h.call("GET", "/api/workspaces/nowhere/charter")).toMatchObject({ status: 404, body: { error: "no such workspace" } });
  expect(await h.call("GET", "/api/workspaces/nowhere/charter/file")).toMatchObject({ status: 404, body: { error: "this workspace has no team file" } });
  expect(await h.call("POST", "/api/workspaces/nowhere/charter/members", { name: "alpha" })).toMatchObject({ status: 404, body: { error: "no such workspace" } });
  expect(await h.call("POST", "/api/workspaces/alpha-team/charter/members", { name: "alpha" })).toMatchObject({ status: 400, body: { error: "not a charter workspace" } });
});

test("/api/local: a member list of the wrong shape is 422; wake without a name stays 400", async () => {
  const r = await h.call("POST", "/api/local/status", { members: [{ name: "Alpha" }] });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "members.0.cwd" });
  expect(await h.call("POST", "/api/local/wake", { cwd: "/home/you/Code/alpha-oracle" })).toMatchObject({ status: 400, body: { error: "name and cwd" } });
  expect((await h.call("POST", "/api/local/wake", { name: "Alpha", cwd: "/home/you/Code/alpha-oracle", discord: "yes" })).status).toBe(422);
});

test("New bot: a name that is not a string is 422; an empty one stays 400", async () => {
  expect((await h.call("POST", "/api/bots", { name: ["Alpha"] })).status).toBe(422);
  expect((await h.call("POST", "/api/bots", { name: "Alpha", chief: "yes" })).status).toBe(422);
  expect(await h.call("POST", "/api/bots", { name: " " })).toMatchObject({ status: 400, body: { error: "a bot needs a name" } });
});

test("identities: a body that is not a list is 422; an unknown bot is the automatic cat", async () => {
  expect((await h.call("POST", "/api/bots/identities", { key: "oracle:alpha-oracle" })).status).toBe(422);
  const r = await h.call("POST", "/api/bots/identities", [{ key: "oracle:alpha-oracle", folder: "/home/you/nowhere/alpha-oracle" }, { key: "beta" }]);
  expect(r).toMatchObject({ status: 200, body: { "oracle:alpha-oracle": { source: null }, beta: { source: null } } });
});

test("teams of a charter that is not there: the error, no teams; keep is empty", async () => {
  expect(await h.call("GET", "/api/teams?path=/home/you/nowhere")).toMatchObject({ status: 200, body: { charter: "/home/you/nowhere", teams: [], error: "no charter repo at /home/you/nowhere" } });
  expect(await h.call("GET", "/api/keep")).toMatchObject({ status: 200, body: {} });
});
