// Settings: config.json, per-folder prefs, reset, the credentials a folder can use, and the models they offer.
import { Elysia } from "elysia";
import { readConfig, writeConfig } from "../workspaces/config";
import { dlog, traced } from "../core/debug";
import { authOptions, parseAuth } from "../core/env";
import { or, parsers } from "../http/http";
import { ompModels } from "../engines/omp";
import { expandDir } from "../core/paths";
import { readPrefs, writePrefs } from "../workspaces/prefs";
import { resetPurrbot } from "../workspaces/workspaces";
import type { Purr } from "../app";

export const configRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/config", prefix: "/api" , tags: ["Config"] })
    .use(parsers)
    .decorate("purr", purr)
    .get("/config", () => readConfig())
    .put(
      "/config",
      { parse: "strict400" },
      ({ purr, body }) => or(400, () => {
        const c = writeConfig(body as never);
        purr.configChanged(); // provider model names may have changed; the claude binary too
        dlog("app.config", null, c);
        return c;
      }),
    )
    .get("/prefs", () => readPrefs())
    .put("/prefs", { parse: "strict" }, ({ purr, body }) => {
      const saved = writePrefs(body as never);
      purr.settleSkipped(); // a folder just set to Skip all: its waiting cards are allowed now
      return saved;
    })
    .post("/reset", { parse: "strict" }, ({ body }) => {
      const r = resetPurrbot(body as never);
      dlog("app.reset", null, r);
      return r;
    })
    .get("/auth", ({ query }) => traced("authOptions()", { dir: query.cwd ?? null }, () => authOptions(query.cwd ? expandDir(query.cwd) : null)))
    .get("/omp/models", async () => await traced("omp.models()", {}, () => ompModels()))
    .get("/models", async ({ purr, query, status }) => {
      const dir = expandDir(query.cwd);
      try {
        return await traced("models()", { dir }, () => purr.models(dir, parseAuth(query.auth ?? null)));
      } catch (e) {
        return status(502, { error: (e as Error).message });
      }
    });
