// Plugins and machines: purrbot's plugin library (each plugin its own process), maw plugins as an API, and the
// machines this purrbot can see with their herdr panes.
import { Elysia } from "elysia";
import { dlog, traced } from "../core/debug";
import { Fail, parsers } from "../http/http";
import { machines, paneText, peerMachines, peerPaneText } from "../herdr/machines";
import { pluginAction, PluginError, pluginDirs, pluginViews, setPlugin } from "../host/plugin-manager";
import { callPlugin, listPlugins } from "../host/plugins";
import { macros } from "./macros";
import type { Purr } from "../app";

const ID = /^[a-z0-9-]+$/;
// a plugin's own error status (PluginError), anything else 500, as { error }
async function pluginCall<R>(fn: () => Promise<R>) {
  try {
    return await fn();
  } catch (e) {
    throw e instanceof PluginError ? new Fail(e.status, e.message) : e;
  }
}

export const pluginRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/plugins", prefix: "/api" , tags: ["Plugins"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    // The plugin library (plugin-manager.ts, plugins/README.md): MQTT, the Cloudflare tunnel, any plugin folder. Each
    // runs as its own process while it is on. (GET/POST /api/plugins further down are maw plugins, a different thing.)
    .get("/plugin-library", ({ purr }) => ({ plugins: pluginViews(), dirs: pluginDirs(), machine: purr.machine }))
    .put("/plugin-library/:id", { match: { id: ID }, parse: "lenient" }, ({ params, body }) => pluginCall(() => setPlugin(params.id, body as never)))
    .post("/plugin-library/:id/action/:action", { match: { id: ID, action: ID } }, ({ params }) => pluginCall(() => pluginAction(params.id, params.action)))
    // maw plugins as purrbot's API (plugins.ts): GET /api/plugins lists the allowed ones; POST /api/plugins/<name>
    // {args: [...]} runs the same handler `maw <name> ...` runs, and returns its output
    .get("/plugins", () => listPlugins())
    .post("/plugins/:name", { match: { name: /^[\w.-]+$/ }, parse: "lenient" }, async ({ params: { name }, body, status }) => {
      const a = (body as { args?: unknown }).args;
      const args = Array.isArray(a) ? a.map(String) : [];
      const r = await traced("callPlugin()", { name, args }, () => callPlugin(name, args));
      dlog("plugin.call", null, { name, args, code: r.code });
      return r.code === 403 || r.code === 404 ? status(r.code, r) : r;
    })
    .get("/machines", async () => [...(await machines()), ...(await peerMachines())])
    .get("/machines/:machine/pane/:pane", { match: { machine: /^[\w.-]+$/, pane: /^w\w+:p\w+$/ } }, async ({ params, query }) => {
      const n = Number(query.lines ?? 60);
      const text = params.machine.includes("__") ? await peerPaneText(params.machine, params.pane, n) : paneText(params.machine, params.pane, n);
      return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
    });
