// Settings: config.json, per-folder prefs, reset, the credentials a folder can use, and the models they offer.
import { Elysia, t } from "elysia";
import { readConfig, writeConfig } from "../workspaces/config";
import { dlog, traced } from "../core/debug";
import { authOptions, parseAuth } from "../core/env";
import { or, parsers, whoOf } from "../http/http";
import { ompModels } from "../engines/omp";
import { engineViews } from "../engines/registry";
import { callPlugin, PluginError, pluginWho } from "../host/plugin-manager";
import { expandDir } from "../core/paths";
import { readPrefs, writePrefs } from "../workspaces/prefs";
import { resetPurrbot } from "../workspaces/workspaces";
import { commonModels } from "../models/common";
import { ConfigBody, configModels, type ModelOption, PrefsBody } from "../models/config";
import type { Purr } from "../app";

const cwdQuery = t.String({ description: "the folder; empty or left out = home, ~ expanded", examples: ["/home/you/Code/demo-app"] });

export const configRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/config", prefix: "/api", tags: ["Config"] })
    .use(parsers)
    .model({ ...commonModels, ...configModels })
    .decorate("purr", purr)
    .get("/config", {
      response: { 200: "Config" },
      detail: { summary: "Read the settings", description: "purrbot's settings on this machine (config.json): Claude Code path, defaults, engine, providers, plugin switches. Settings and the awaken page read it." },
    }, () => readConfig())
    .put("/config", {
      parse: "strict400",
      body: ConfigBody,
      response: { 200: "Config", 400: "ErrorBody" },
      detail: {
        summary: "Save the settings",
        description: "Replaces config.json with the known fields of the body (bad values are dropped, plugin switches kept) and reloads what depends on it (model names, the claude binary). 400 when the body is not JSON or claudePath is not a file. Settings' Save calls it.",
      },
    }, ({ purr, body }) => or(400, () => {
      const c = writeConfig(body);
      purr.configChanged(); // provider model names may have changed; the claude binary too
      dlog("app.config", null, c);
      return c;
    }))
    .get("/prefs", {
      response: { 200: "Prefs" },
      detail: { summary: "Read the prefs", description: "Pins, hidden and archived sessions, and per-folder choices (credentials, model, arguments, engine, permission) from prefs.json." },
    }, () => readPrefs())
    .put("/prefs", {
      parse: "strict",
      body: PrefsBody,
      response: { 200: "Prefs" },
      detail: {
        summary: "Save the prefs",
        description: "Merges the body into prefs.json (fields left out keep their saved value; the old file is copied to backups/ first). Waiting cards of a folder just set to Skip all go ahead. The web page calls it on every pin, hide or per-folder choice.",
      },
    }, ({ purr, body }) => {
      const saved = writePrefs(body);
      purr.settleSkipped(); // a folder just set to Skip all: its waiting cards are allowed now
      return saved;
    })
    .post("/reset", {
      parse: "strict",
      body: t.Object(
        {
          workspaces: t.Optional(t.Boolean({ description: "move the workspaces folder aside" })),
          prefs: t.Optional(t.Boolean({ description: "move prefs.json and icons aside" })),
          uploads: t.Optional(t.Boolean({ description: "move the uploads cache aside" })),
        },
        { examples: [{ workspaces: true, prefs: true, uploads: false }] },
      ),
      response: { 200: "ConfigReset" },
      detail: { summary: "Start over", description: "Moves purrbot's own files (workspaces, prefs, uploads) to a dated backup folder; Claude Code sessions and repos stay. Settings > Reset calls it." },
    }, ({ body }) => {
      const r = resetPurrbot(body);
      dlog("app.reset", null, r);
      return r;
    })
    .get("/auth", {
      query: t.Object({ cwd: t.Optional(cwdQuery) }),
      response: { 200: "AuthOptions" },
      detail: { summary: "List the credentials a folder can use", description: "Claude token names in pass, Settings' providers, what the folder's .envrc brings and where its turns go. Names only, never values. The composer and Settings call it." },
    }, ({ query }) => traced("authOptions()", { dir: query.cwd ?? null }, () => authOptions(query.cwd ? expandDir(query.cwd) : null)))
    .get("/omp/models", {
      response: { 200: t.Array(configModels.ModelOption) },
      detail: { summary: "List omp's models", description: "omp's model roles first, then every chat model `omp models ls` knows. Cached 10 minutes. The picker calls it for folders on the omp engine." },
    }, async () => await traced("omp.models()", {}, () => ompModels()))
    // the engines a turn can run on (engines/registry.ts): the built-ins, then every engine plugin, on or off
    .get("/engines", {
      response: { 200: t.Array(configModels.EngineView) },
      detail: { summary: "List the engines a turn can run on", description: "claude -p, the SDK warm pool, the SDK one-shot and omp, then every engine plugin found (on or off) and whether it is ready. Settings, the composer and `purrbot engines` list them." },
    }, () => engineViews())
    .get("/engines/:id/models", {
      params: t.Object({ id: t.String({ examples: ["thclaws"] }) }),
      response: { 200: t.Array(configModels.ModelOption), 404: "ErrorBody", 409: "ErrorBody", 502: "ErrorBody", 504: "ErrorBody" },
      detail: { summary: "List an engine plugin's models", description: "Asks the running engine plugin (its engine/models call) which models it offers, as provider/id. The picker calls it for folders on that engine. 409 when the plugin is off." },
    }, async ({ params, request, status }) => {
      try {
        const v = await callPlugin<unknown>(params.id, "engine/models", {}, pluginWho(whoOf(request) ?? null), 15_000);
        return (Array.isArray(v) ? v : []).slice(0, 200).flatMap((m) => {
          const o = (m ?? {}) as Record<string, unknown>;
          if (typeof o.value !== "string" || !o.value) return [];
          return [{ value: o.value.slice(0, 120), displayName: typeof o.displayName === "string" ? o.displayName.slice(0, 120) : o.value.slice(0, 120), ...(typeof o.description === "string" ? { description: o.description.slice(0, 300) } : {}) }];
        });
      } catch (e) {
        if (!(e instanceof PluginError)) throw e;
        const code = e.status === 404 ? 404 : e.status === 409 ? 409 : e.status === 504 ? 504 : 502;
        return status(code, { error: e.message });
      }
    })
    .get("/models", {
      query: t.Object({
        cwd: t.Optional(cwdQuery),
        auth: t.Optional(t.String({ description: "server | folder | token:<name> | provider:<id>; anything else = server", examples: ["server"] })),
      }),
      response: { 200: t.Array(configModels.ModelOption), 502: "ErrorBody" },
      detail: { summary: "List the models these credentials offer", description: "Asks Claude Code (a throwaway query that sends nothing) which models it offers for this folder and credentials. Cached 10 minutes per folder and credentials. 502 when Claude Code does not answer." },
    }, async ({ purr, query, status }) => {
      const dir = expandDir(query.cwd);
      try {
        // app.ts models() caches its slim rows as unknown[]; they are { value, displayName, description } (app.ts slim)
        return (await traced("models()", { dir }, () => purr.models(dir, parseAuth(query.auth ?? null)))) as ModelOption[];
      } catch (e) {
        return status(502, { error: (e as Error).message });
      }
    });
