// Plugin routes (server/routes/plugins.ts) behind the real shell. The library is pointed at a temp folder with one
// made-up plugin (PURRBOT_PLUGIN_DIRS), and every call stops before a plugin process starts or herdr runs: listings,
// validation (422), and the plugin's own 400/404 checks. /api/machines (herdr) is not called.
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "./harness";

let h: Awaited<ReturnType<typeof harness>>;

beforeAll(async () => {
  const lib = mkdtempSync(join(tmpdir(), "purr-plugin-lib-"));
  mkdirSync(join(lib, "demo"));
  writeFileSync(
    join(lib, "demo", "plugin.json"),
    JSON.stringify({ id: "demo", name: "Demo", entry: "index.ts", fields: [{ key: "broker", label: "Broker URL" }, { key: "token", label: "Token", type: "pass" }], actions: [{ id: "ping", label: "Ping" }] }),
  );
  writeFileSync(join(lib, "demo", "index.ts"), "// never started by these tests\n");
  process.env.PURRBOT_PLUGIN_DIRS = lib;
  process.env.PURRBOT_PLUGINS = "missing-one";
  const { pluginRoutes } = await import("../../../server/routes/plugins");
  h = await harness((purr) => pluginRoutes(purr), { machine: "alpha" });
});

test("GET /api/plugin-library answers the PluginLibrary shape", async () => {
  const r = await h.call("GET", "/api/plugin-library");
  expect(r.status).toBe(200);
  const b = r.body as { plugins: Record<string, unknown>[]; dirs: string[]; machine: string };
  expect(b.machine).toBe("alpha");
  expect(b.dirs).toEqual([process.env.PURRBOT_PLUGIN_DIRS!]);
  expect(b.plugins).toHaveLength(1);
  expect(b.plugins[0]).toMatchObject({
    id: "demo",
    name: "Demo",
    fields: [{ key: "broker", label: "Broker URL", type: "text" }, { key: "token", label: "Token", type: "pass" }],
    actions: [{ id: "ping", label: "Ping" }],
    from: "library",
    on: false,
    settings: {},
    status: { state: "off" },
    log: [],
    since: null,
  });
  expect(b.plugins[0]).not.toHaveProperty("entry"); // not in the view, not in the answer
});

test("PUT /api/plugin-library/:id with a malformed body is 422", async () => {
  const r = await h.call("PUT", "/api/plugin-library/demo", { on: "yes" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "on" });
  const s = await h.call("PUT", "/api/plugin-library/demo", { settings: { broker: 42 } });
  expect(s.status).toBe(422);
  expect(s.body).toMatchObject({ on: "body", property: "settings.broker" });
});

test("PUT /api/plugin-library/:id keeps the plugin's own 400 and 404", async () => {
  const unknownKey = await h.call("PUT", "/api/plugin-library/demo", { settings: { nope: "x" } });
  expect(unknownKey.status).toBe(400);
  expect(unknownKey.body).toEqual({ error: 'Demo has no setting "nope"' });
  const secret = await h.call("PUT", "/api/plugin-library/demo", { settings: { token: "sk live secret value" } });
  expect(secret.status).toBe(400);
  const none = await h.call("PUT", "/api/plugin-library/nothere", { on: true });
  expect(none.status).toBe(404);
  expect(none.body).toEqual({ error: 'no plugin "nothere"' });
  // a path id the old router never matched is still the catch-all 404
  const badId = await h.call("PUT", "/api/plugin-library/Not_An_Id", { on: true });
  expect(badId.status).toBe(404);
});

test("POST /api/plugin-library/:id/action/:action: unknown action 404, plugin off 409", async () => {
  const r = await h.call("POST", "/api/plugin-library/demo/action/nope");
  expect(r.status).toBe(404);
  expect(r.body).toEqual({ error: 'Demo has no action "nope"' });
  const off = await h.call("POST", "/api/plugin-library/demo/action/ping");
  expect(off.status).toBe(409);
  expect(off.body).toEqual({ error: "Demo is off" });
});

test("GET /api/plugins lists PURRBOT_PLUGINS, a missing one marked", async () => {
  const r = await h.call("GET", "/api/plugins");
  expect(r.status).toBe(200);
  expect(r.body).toEqual([{ name: "missing-one", missing: true }]);
});

test("POST /api/plugins/:name: args not a list is 422, a plugin not allowed is 403 PluginRun", async () => {
  const bad = await h.call("POST", "/api/plugins/demo", { args: "status" });
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "body", property: "args" });
  const r = await h.call("POST", "/api/plugins/demo", { args: ["status", 2] });
  expect(r.status).toBe(403);
  expect(r.body).toEqual({ ok: false, code: 403, output: "", error: 'plugin "demo" is not allowed (PURRBOT_PLUGINS)' });
});

test("GET /api/machines/:machine/pane/:pane with lines not a number is 422 (herdr never runs)", async () => {
  const r = await h.call("GET", "/api/machines/local/pane/w1:p2?lines=many");
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "query", property: "lines" });
});
