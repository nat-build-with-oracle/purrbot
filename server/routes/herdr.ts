// herdr: its agents, layout, sessions map and targets, bringing a space to the front, moving sessions out of herdr;
// and the machine-wide views built on it (spaces, agents).
import { Elysia } from "elysia";
import { tagSession } from "@anthropic-ai/claude-agent-sdk";
import { listAgents } from "../herdr/agents";
import { dlog, traced } from "../core/debug";
import { cachedRead, herdrAgents, herdrLayout, herdrMap, moveFromHerdr, nativeTargets, showInWezterm } from "../herdr/herdr";
import { parsers } from "../http/http";
import { listSpaces } from "../herdr/spaces";
import { botForPath, sessionTag } from "../workspaces/workspaces";
import type { Purr } from "../app";

const repoOf = (cwd?: string) => cwd?.split("/").find((x) => x.endsWith("-oracle"));

export const herdrRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/herdr", prefix: "/api" , tags: ["Herdr"] })
    .use(parsers)
    .decorate("purr", purr)
    // every herdr space: its checkout/worktree and branch, its panes with their RAM, closed worktrees, RAM outside herdr
    .get("/spaces", async () => await traced("listSpaces()", {}, () => listSpaces()))
    // every agent on this machine, whatever holds it: herdr panes of any kind, background sessions, headless turns
    .get("/agents", async ({ query }) => {
      const n = (k: "minutes" | "stalledMin" | "staleHours") => (query[k] !== undefined ? Number(query[k]) : undefined);
      return await traced("listAgents()", {}, () => listAgents({ minutes: n("minutes"), stalledMin: n("stalledMin"), staleHours: n("staleHours"), sdk: query.sdk !== "0" }));
    })
    // ?fresh=1 looks past the 3 s cache: talk decides on it, and a pane closed a moment ago must not be typed into (#84)
    .get("/herdr", ({ query }) => traced("herdrAgents()", {}, () => herdrAgents(query.fresh === "1")))
    // the herdr tab: the gang's layout in herdr, and "bring it to the front" (WezTerm attached, workspace focused)
    .get("/herdr/layout", async ({ purr, query }) => {
      const sid = query.session;
      const repo = repoOf(query.cwd ?? (sid ? await purr.cwdOfSession(sid) : undefined));
      return await cachedRead(`layout:${repo}:${sid}`, query.fresh === "1", () => herdrLayout(repo, sid));
    })
    // the Sessions page: every herdr session (local + remote machines) and what runs in each
    .get("/herdr/map", async ({ query }) => await cachedRead("map", query.fresh === "1", () => herdrMap()))
    .post("/herdr/show", { parse: "strict" }, ({ body, status }) => {
      const b = body as { hsession?: string; workspace?: string; pane?: string };
      if (!b.hsession || !/^[\w.-]+$/.test(b.hsession) || (b.workspace && !/^\w+$/.test(b.workspace)) || (b.pane && !/^\w+:\w+$/.test(b.pane))) return status(400, { error: "bad herdr session, workspace or pane" });
      return showInWezterm(b.hsession, b.workspace, b.pane);
    })
    // where Fork → run in herdr can go: herdr sessions on this machine (and what is in them), remote machines
    .get("/herdr/targets", async ({ purr, query }) => {
      const sid = query.session;
      const repo = repoOf(sid ? await purr.cwdOfSession(sid) : undefined);
      // the bot's last answer at once (any of its sessions), then the client asks again with fresh=1
      return await cachedRead(`targets:${repo}`, query.fresh === "1", () => nativeTargets(repo, sid));
    })
    // close the herdr panes, then file each session under its team bot (same session id: it continues here)
    .post("/herdr/move", { parse: "strict" }, async ({ body }) => {
      const b = body as { sessionIds?: string[]; workspace?: string };
      const ids = (b.sessionIds ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 50);
      const live = herdrAgents(true);
      const r = traced("moveFromHerdr()", { n: ids.length }, () => moveFromHerdr(ids));
      const filed: { sessionId: string; workspace: string; bot: string; name: string }[] = [];
      for (const m of r.moved) {
        const cwd = live.find((a) => a.sessionId === m.sessionId)?.cwd ?? "";
        const hit = botForPath(cwd, b.workspace && b.workspace !== "local" ? b.workspace : undefined);
        if (!hit) continue;
        try {
          await tagSession(m.sessionId, sessionTag(hit.workspace, hit.bot.id));
          filed.push({ sessionId: m.sessionId, workspace: hit.workspace, bot: hit.bot.id, name: hit.bot.name });
        } catch (e) {
          dlog("herdr.move.tag-failed", m.sessionId, String(e));
        }
      }
      dlog("herdr.move.filed", null, filed);
      return { ...r, filed };
    });
