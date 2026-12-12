// Plugins and machines: purrbot's plugin library (each plugin its own process), maw plugins as an API, and the
// machines this purrbot can see with their herdr panes.
import { Elysia, t } from "elysia";
import { dlog, traced } from "../core/debug";
import { Fail, parsers, whoOf } from "../http/http";
import { proxyOffRefusal } from "../http/signin-proxy";
import { machines, paneText, peerMachines, peerPaneText } from "../herdr/machines";
import { discover, pluginAction, PluginError, pluginDirs, pluginViews, setPlugin } from "../host/plugin-manager";
import { callPlugin, listPlugins } from "../host/plugins";
import { commonModels } from "../models/common";
import { pluginModels } from "../models/plugins";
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
  new Elysia({ name: "purr/plugins", prefix: "/api", tags: ["Plugins"] })
    .use(parsers)
    .use(macros)
    .model({ ...commonModels, ...pluginModels })
    .decorate("purr", purr)
    // The plugin library (plugin-manager.ts, plugins/README.md): MQTT, the Cloudflare tunnel, any plugin folder. Each
    // runs as its own process while it is on. (GET/POST /api/plugins further down are maw plugins, a different thing.)
    .get("/plugin-library", {
      response: { 200: "PluginLibrary" },
      detail: { summary: "List the plugin library", description: "Every library plugin (purrbot's plugins/ and ~/.config/purrbot/plugins) with its switch, settings, state and newest log lines, plus the folders searched. Settings > Plugins and the sdk call it." },
    }, ({ purr }) => ({ plugins: pluginViews(), dirs: pluginDirs(), machine: purr.machine }))
    .put("/plugin-library/:id", {
      match: { id: ID },
      parse: "lenient",
      body: t.Object(
        {
          on: t.Optional(t.Boolean({ description: "turn the plugin on or off" })),
          settings: t.Optional(
            t.Record(t.String(), t.Nullable(t.String()), { description: "REPLACES all settings; keys must be the plugin's fields; empty or null values are dropped" }),
          ),
        },
        { examples: [{ on: true, settings: { broker: "mqtt://broker.example.com" } }] },
      ),
      response: { 200: "PluginView", 400: "ErrorBody", 404: "ErrorBody", 409: "ErrorBody" },
      detail: {
        summary: "Switch a plugin or change its settings",
        description: "Saves the switch and/or settings in config.json (checked against the plugin's plugin.json) and starts, restarts or stops its process. 400 for a setting it does not have or a secret where a pass name belongs; 404 for an unknown plugin (one that went away can still be switched off); 409 for switching off the sign-in you came in by (tailnet sign-in, for a tailnet login): you would be locked out.",
      },
    }, ({ params, body, request, status }) => {
      const p = body.on === false ? discover().find((x) => x.id === params.id) : undefined;
      const refused = p?.signin?.kind === "proxy" ? proxyOffRefusal(p.signin.provider, p.name, whoOf(request)!) : null;
      return refused ? status(409, { error: refused }) : pluginCall(() => setPlugin(params.id, body));
    })
    .post("/plugin-library/:id/action/:action", {
      match: { id: ID, action: ID },
      response: { 200: "PluginActionResult", 404: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Run a plugin's action", description: "Sends one of the plugin's plugin.json actions to its running process and returns its answer ({ ok: false } when it does not answer in 20 s). 404 for an unknown plugin or action, 409 when the plugin is off." },
    }, ({ params }) => pluginCall(() => pluginAction(params.id, params.action)))
    // maw plugins as purrbot's API (plugins.ts): GET /api/plugins lists the allowed ones; POST /api/plugins/<name>
    // {args: [...]} runs the same handler `maw <name> ...` runs, and returns its output
    .get("/plugins", {
      response: { 200: t.Array(pluginModels.PluginInfo) },
      detail: { summary: "List the maw plugins purrbot may call", description: "Every plugin named in PURRBOT_PLUGINS, found in node_modules or ~/.maw/plugins, or marked missing." },
    }, () => listPlugins())
    .post("/plugins/:name", {
      match: { name: /^[\w.-]+$/ },
      parse: "lenient",
      body: t.Object(
        // any values: each is passed as its string (String(x)), as `maw <name> <args...>` would get them
        { args: t.Optional(t.Array(t.Unknown(), { description: "the command line arguments, each turned into a string" })) },
        { examples: [{ args: ["status", "--json"] }] },
      ),
      response: { 200: "PluginRun", 403: "PluginRun", 404: "PluginRun" },
      detail: { summary: "Run a maw plugin", description: "Runs the handler `maw <name> ...` runs, in its own process (60 s limit), and returns its output and exit code. 403 when the plugin is not in PURRBOT_PLUGINS, 404 when it is not installed." },
    }, async ({ params: { name }, body, status }) => {
      const args = (body.args ?? []).map(String);
      const r = await traced("callPlugin()", { name, args }, () => callPlugin(name, args));
      dlog("plugin.call", null, { name, args, code: r.code });
      return r.code === 403 || r.code === 404 ? status(r.code, r) : r;
    })
    .get("/machines", {
      response: { 200: t.Array(pluginModels.PluginMachine) },
      detail: { summary: "List the machines and their agents", description: "This machine and every enabled herdr machine with its agents, then the machines of each purrbot peer (PURRBOT_PEERS). Each list is cached 10 s. Read only. The team pages, the sdk and the iOS app call it." },
    }, async () => [...(await machines()), ...(await peerMachines())])
    .get("/machines/:machine/pane/:pane", {
      match: { machine: /^[\w.-]+$/, pane: /^w\w+:p\w+$/ },
      query: t.Object({ lines: t.Optional(t.Number({ description: "how many lines from the end (at most 200)", examples: [60] })) }),
      detail: { summary: "Read a pane's last lines", description: "The newest lines of one herdr pane on this machine, a herdr machine or a peer's machine, as plain text. Read only; an unknown pane gives empty text." },
    }, async ({ params, query }) => {
      const n = query.lines ?? 60;
      const text = params.machine.includes("__") ? await peerPaneText(params.machine, params.pane, n) : paneText(params.machine, params.pane, n);
      // plain text, not JSON: a Response keeps its own content-type
      return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
    });
