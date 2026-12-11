// herdr: its agents, layout, sessions map and targets, bringing a space to the front, moving sessions out of herdr;
// and the machine-wide views built on it (spaces, agents).
import { Elysia, t } from "elysia";
import { tagSession } from "@anthropic-ai/claude-agent-sdk";
import { listAgents } from "../herdr/agents";
import { dlog, traced } from "../core/debug";
import { cachedRead, herdrAgents, herdrLayout, herdrMap, moveFromHerdr, nativeTargets, showInWezterm } from "../herdr/herdr";
import { parsers } from "../http/http";
import { listSpaces } from "../herdr/spaces";
import { botForPath, sessionTag } from "../workspaces/workspaces";
import { commonModels } from "../models/common";
import { HerdrMoveBody, HerdrShowBody, herdrModels } from "../models/herdr";
import type { Purr } from "../app";

const repoOf = (cwd?: string) => cwd?.split("/").find((x) => x.endsWith("-oracle"));

const fresh = t.Optional(t.String({ description: 'exactly "1" skips the cache and waits for a new read', examples: ["1"] }));
const session = t.Optional(t.String({ description: "the asking Claude Code session id", examples: ["11111111-2222-3333-4444-555555555555"] }));

export const herdrRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/herdr", prefix: "/api", tags: ["Herdr"] })
    .use(parsers)
    .model({ ...commonModels, ...herdrModels })
    .decorate("purr", purr)
    // every herdr space: its checkout/worktree and branch, its panes with their RAM, closed worktrees, RAM outside herdr
    .get("/spaces", {
      response: { 200: "SpacesResponse" },
      detail: {
        summary: "List herdr spaces with their worktrees and RAM",
        description: "Every herdr space on this machine with its checkout, branch, uncommitted files and panes (each with its RAM), the closed worktrees of those repos, and the RAM no pane holds. Read by `purrbot spaces` / `purrbot who`.",
      },
    }, async () => await traced("listSpaces()", {}, () => listSpaces()))
    // every agent on this machine, whatever holds it: herdr panes of any kind, background sessions, headless turns
    .get("/agents", {
      query: t.Object({
        minutes: t.Optional(t.Number({ description: "headless turns: transcripts written in the last N minutes (default 15)", examples: [15] })),
        stalledMin: t.Optional(t.Number({ description: "a working pane whose transcript is older than this is STALLED (default 10)" })),
        staleHours: t.Optional(t.Number({ description: "an agent whose transcript is older than this is stale (default 12)" })),
        sdk: t.Optional(t.String({ description: '"0" skips titles and the programmatic check (Agent SDK)', examples: ["0"] })),
      }),
      response: { 200: "AgentsResponse" },
      detail: {
        summary: "List every agent on this machine",
        description: "herdr panes of any agent kind, Claude Code background sessions and headless turns, each flagged (STALLED, BLOCKED, GHOST, ...). Read by `purrbot who` and the sdk's agents().",
      },
    }, async ({ query }) =>
      await traced("listAgents()", {}, () => listAgents({ minutes: query.minutes, stalledMin: query.stalledMin, staleHours: query.staleHours, sdk: query.sdk !== "0" })),
    )
    // ?fresh=1 looks past the 3 s cache: talk decides on it, and a pane closed a moment ago must not be typed into (#84)
    .get("/herdr", {
      query: t.Object({ fresh }),
      response: { 200: t.Array(herdrModels.HerdrAgent) },
      detail: {
        summary: "List Claude Code sessions live in herdr panes",
        description: "Every Claude Code session with a session id in a pane of any running herdr session. Cached 3 s; fresh=1 asks herdr again. Read by talk, the web and the CLI.",
      },
    }, ({ query }) => traced("herdrAgents()", {}, () => herdrAgents(query.fresh === "1")))
    // the herdr tab: the gang's layout in herdr, and "bring it to the front" (WezTerm attached, workspace focused)
    .get("/herdr/layout", {
      query: t.Object({ session, cwd: t.Optional(t.String({ description: "the folder whose oracle repo marks bot workspaces", examples: ["/home/you/Code/demo-oracle"] })), fresh }),
      response: { 200: "HerdrLayout" },
      detail: {
        summary: "Show the herdr layout",
        description: "Every running herdr session on this machine with its workspaces and agents; the asking session's repo and pane are marked. Answers at once from the last read and refreshes behind it unless fresh=1.",
      },
    }, async ({ purr, query }) => {
      const sid = query.session;
      const repo = repoOf(query.cwd ?? (sid ? await purr.cwdOfSession(sid) : undefined));
      return await cachedRead(`layout:${repo}:${sid}`, query.fresh === "1", () => herdrLayout(repo, sid));
    })
    // the Sessions page: every herdr session (local + remote machines) and what runs in each
    .get("/herdr/map", {
      query: t.Object({ fresh }),
      response: { 200: "HerdrMap" },
      detail: {
        summary: "Map every herdr session, local and remote",
        description: "Every herdr session this machine knows, running or stopped, plus every enabled remote herdr machine, with the workspaces and agents in each. The web's Sessions page reads it.",
      },
    }, async ({ query }) => await cachedRead("map", query.fresh === "1", () => herdrMap()))
    .post("/herdr/show", {
      parse: "strict",
      body: HerdrShowBody,
      response: { 200: "HerdrShowResult", 400: "ErrorBody" },
      detail: {
        summary: "Bring a herdr session to the front",
        description: "Focuses the workspace or pane in herdr, then raises the WezTerm window attached to that herdr session, or opens a new one. Runs on the machine purrbot runs on; the web's herdr views call it.",
      },
    }, ({ body, status }) => {
      if (!body.hsession || !/^[\w.-]+$/.test(body.hsession) || (body.workspace && !/^\w+$/.test(body.workspace)) || (body.pane && !/^\w+:\w+$/.test(body.pane))) return status(400, { error: "bad herdr session, workspace or pane" });
      return showInWezterm(body.hsession, body.workspace, body.pane);
    })
    // where Fork → run in herdr can go: herdr sessions on this machine (and what is in them), remote machines
    .get("/herdr/targets", {
      query: t.Object({ session, fresh }),
      response: { 200: "HerdrTargets" },
      detail: {
        summary: "List where a session can run in herdr",
        description: "herdr sessions on this machine and enabled remote machines, best first for the asking session (where it is live, then where its repo has spaces). The Fork → run in herdr picker reads it.",
      },
    }, async ({ purr, query }) => {
      const sid = query.session;
      const repo = repoOf(sid ? await purr.cwdOfSession(sid) : undefined);
      // the bot's last answer at once (any of its sessions), then the client asks again with fresh=1
      return await cachedRead(`targets:${repo}`, query.fresh === "1", () => nativeTargets(repo, sid));
    })
    // close the herdr panes, then file each session under its team bot (same session id: it continues here)
    .post("/herdr/move", {
      parse: "strict",
      body: HerdrMoveBody,
      response: { 200: "HerdrMoveResult" },
      detail: {
        summary: "Move sessions out of herdr",
        description: "Closes the herdr panes of these sessions (never one still working) so purrbot becomes their only writer, then files each under its team bot by folder. Same session ids: they continue in purrbot.",
      },
    }, async ({ body }) => {
      const ids = (body.sessionIds ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 50);
      const live = herdrAgents(true);
      const r = traced("moveFromHerdr()", { n: ids.length }, () => moveFromHerdr(ids));
      const filed: { sessionId: string; workspace: string; bot: string; name: string }[] = [];
      for (const m of r.moved) {
        const cwd = live.find((a) => a.sessionId === m.sessionId)?.cwd ?? "";
        const hit = botForPath(cwd, body.workspace && body.workspace !== "local" ? body.workspace : undefined);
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
