// Workspaces and teams: the list, new / import / check, a workspace's bots, its charter, team control (wake, sleep,
// live, start, rooms: team-control.ts), the same control for one member asked by another purrbot (/api/local), new
// bots and their icons, the charter's teams, the keeper's list.
import { Elysia, t } from "elysia";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { charterAddMember, type NewMember } from "../workspaces/charter-write";
import { dlog, traced } from "../core/debug";
import { herdrEnv } from "../core/env";
import { herdrAgents, herdrAgentsAsync, herdrArgs, herdrWaiting } from "../herdr/herdr";
import { or, parsers } from "../http/http";
import { clearIcon, identityOf, serveIcon, setIcon } from "../workspaces/identity";
import { readKeep } from "../sessions/keep";
import { machines } from "../herdr/machines";
import { expandDir } from "../core/paths";
import { checkTeamFile } from "../herdr/team-check";
import { teamControl, type TeamWhat } from "../herdr/team-control";
import { readTeams, type Member } from "../workspaces/teams";
import { addExistingBot, createBot, createWorkspace, deleteWorkspace, getWorkspace, importWorkspace, listWorkspaces, updateBot, type Workspace } from "../workspaces/workspaces";
import { commonModels } from "../models/common";
import { teamModels } from "../models/team";
import { macros, NAME } from "./macros";
import type { Purr } from "../app";

const ID = /^[\w-]+$/; // the stricter id some old routes used
const WHAT = /^(live|wake-all|sleep-all|start|room-in|room-out)$/;
const ACT = /^(wake|sleep)$/;
const noWorkspace = { error: "no such workspace" };

const wsParam = t.String({ description: "The workspace id.", examples: ["demo-team"] });
const botParam = t.String({ description: "The bot id.", examples: ["alpha"] });
const wsOnly = t.Object({ ws: wsParam });
const wsBot = t.Object({ ws: wsParam, bot: botParam });
// ?by=keeper: a wake the keeper asked for (it counts its own tries); ?pane=: where the keeper last saw the member
const controlQuery = t.Object({
  by: t.Optional(t.String({ description: "`keeper` when the keeper itself asks.", examples: ["keeper"] })),
  pane: t.Optional(t.String({ description: "The pane the keeper last saw this member in.", examples: ["w1:p2"] })),
});
const iconQuery = t.Object({
  key: t.Optional(t.String({ description: "The bot's key.", examples: ["oracle:alpha-oracle"] })),
  folder: t.Optional(t.String({ description: "The bot's folder (~ allowed).", examples: ["/home/you/Code/alpha-oracle"] })),
});
const iconScope = t.Object({
  ...iconQuery.properties,
  scope: t.Optional(t.String({ description: "`local`: this machine only; anything else: the repo's .purrbot/.", examples: ["repo"] })),
});
const botFields = {
  title: t.Optional(t.String({ examples: ["Reviewer"] })),
  soul: t.Optional(t.String({ description: "At most 2000 characters are kept.", examples: ["You review pull requests of demo-app, short and kind."] })),
  model: t.Optional(t.String({ examples: ["sonnet"] })),
  token: t.Optional(t.String({ description: "A maw token NAME, never the key." })),
};
// the team control answers (rows of members, what was done) vary by action and by where the member lives: no 200
// schema, so nothing in them is cut (an absent 200 is undocumented but never normalized)
const controlErrors = { 404: "ErrorBody", 405: "ErrorBody" } as const;

export const teamRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/team", prefix: "/api", tags: ["Team"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .model({ ...commonModels, ...teamModels })
    .get("/workspaces", {
      response: { 200: t.Array(teamModels.WorkspaceItem) },
      detail: { summary: "List workspaces", description: "This computer first (`local`), then every imported or hand-made team, with its bot count." },
    }, () => [{ id: "local", name: "This computer", kind: "local" as const }, ...listWorkspaces()])
    .post("/workspaces/new", {
      parse: "strict400",
      body: t.Object({ name: t.Optional(t.String({ description: "Required (400 when empty); at most 80 characters.", examples: ["Demo team"] })) }),
      response: { 200: "Workspace", 400: "ErrorBody" },
      detail: { summary: "Make a workspace", description: "An empty team workspace made by hand; its id is the name's slug. Bots are added to it from this computer." },
    }, ({ body }) => or(400, () => createWorkspace(body.name ?? "")))
    .post("/workspaces/import", {
      parse: "strict400",
      body: t.Object({
        type: t.Optional(t.Union([t.Literal("fleet"), t.Literal("charter"), t.Literal("openbot")], { description: "Default: fleet (a team file).", examples: ["fleet"] })),
        path: t.String({ description: "The team file, OpenBot import (.json or .zip) or charter repo (~ allowed).", examples: ["/home/you/Code/demo-app/team.yaml"] }),
        name: t.Optional(t.String({ examples: ["Demo team"] })),
        save: t.Optional(t.Boolean({ description: "false or absent: only a preview, nothing is written." })),
        team: t.Optional(t.String({ description: "A charter: import only this team.", examples: ["demo"] })),
      }),
      response: { 200: "Workspace", 400: "ErrorBody" },
      detail: { summary: "Import a team", description: "Reads a team file, an OpenBot agent import or a charter repo into a workspace; with save it is kept (and a team file's bot folders are made)." },
    }, ({ body }) => or(400, () => importWorkspace({ ...body, type: body.type ?? "fleet" })))
    // the "compile check" of a dropped team file (team-check.ts): its kind, errors (no import) and warnings
    .post("/workspaces/check", {
      parse: "lenient",
      body: t.Object({ path: t.Optional(t.String({ description: "The dropped file (~ allowed).", examples: ["/home/you/Downloads/team.zip"] })) }),
      response: { 200: "TeamCheck", 400: "ErrorBody" },
      detail: { summary: "Check a team file", description: "Says what kind of file it is and what is wrong with it, like a compiler: errors stop an import, warnings do not. A zip holding one team file is unpacked next to it." },
    }, ({ body, status }) => (body.path ? checkTeamFile(body.path) : status(400, { error: "path?" })))
    .get("/workspaces/:ws", {
      match: { ws: ID },
      params: wsOnly,
      response: { 200: "Workspace", 404: "ErrorBody" },
      detail: { summary: "Get a workspace", description: "One workspace with its teams and bots." },
    }, ({ params, status }) => getWorkspace(params.ws) ?? status(404, noWorkspace))
    .delete("/workspaces/:ws", {
      match: { ws: ID },
      params: wsOnly,
      response: { 200: "Ok" },
      detail: { summary: "Delete a workspace", description: "Removes the workspace file. The bots' folders and sessions stay." },
    }, ({ params }) => {
      deleteWorkspace(params.ws);
      return { ok: true };
    })
    .post("/workspaces/:ws/add", {
      match: { ws: ID },
      params: wsOnly,
      parse: "strict400",
      body: t.Object({
        cwd: t.String({ description: "An existing absolute folder on this computer (~ allowed).", examples: ["/home/you/Code/demo-app"] }),
        name: t.Optional(t.String({ description: "Else the folder's .purrbot/bot.json name, its CLAUDE.md heading, or the folder name.", examples: ["Demo App"] })),
        ...botFields,
      }),
      response: { 200: "WsBot", 400: "ErrorBody" },
      detail: { summary: "Add a folder as a bot", description: "Adds a folder that already exists on this computer as a bot of the workspace. Nothing is written into the folder." },
    }, ({ params, body }) => or(400, () => addExistingBot(params.ws, body)))
    .put("/workspaces/:ws/bots/:bot", {
      match: { ws: ID, bot: ID },
      params: wsBot,
      parse: "strict400",
      body: t.Object({
        name: t.Optional(t.String({ description: "Not empty." })),
        cwd: t.Optional(t.String({ description: "Not empty." })),
        ...botFields,
        aliases: t.Optional(t.Union([t.Array(t.String()), t.String()], { description: "A list, or one string split at commas and new lines; at most 12.", examples: ["alfa, a"] })),
        mainSession: t.Optional(t.Nullable(t.String({ description: "A session id; null or anything else clears it.", examples: ["11111111-2222-3333-4444-555555555555"] }))),
      }),
      response: { 200: "WsBot", 400: "ErrorBody" },
      detail: { summary: "Change a bot", description: "Bot settings: name, title, soul, model, token, folder, aliases and its main session. Fields left out stay as they are." },
    }, ({ params, body }) => or(400, () => updateBot(params.ws, params.bot, body)))
    // answer Claude Code's first-run "trust this folder?" for a member waiting on it (Nat pressed Wake all and four sat
    // at the question, 2026-11-29). Only when the pane really shows that question; a person clicks it, nothing automatic.
    .post("/workspaces/:ws/bots/:bot/trust", {
      match: { ws: NAME, bot: NAME },
      params: wsBot,
      response: { 200: t.Object({ did: t.String() }), 404: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Trust a member's folder", description: "Answers Claude Code's first-run \"trust this folder?\" in the pane of a member waiting at it. 409 when no pane of the member waits at that question." },
    }, async ({ params, status }) => {
      const b = getWorkspace(params.ws)?.bots.find((x) => x.id === params.bot);
      if (!b) return status(404, { error: "no such member" });
      await herdrAgentsAsync();
      const w = herdrWaiting().find((a) => a.cwd && (a.cwd === b.cwd || a.cwd.startsWith(`${b.cwd}/`)));
      if (!w) return status(409, { error: "no pane of this member is waiting at a prompt" });
      const read = Bun.spawnSync(["herdr", ...herdrArgs(w.hsession), "pane", "read", w.pane, "--source", "recent-unwrapped", "--lines", "12"], { env: herdrEnv(), stdout: "pipe", timeout: 4000 }).stdout.toString();
      if (!/trust this folder/i.test(read)) return status(409, { error: `pane ${w.pane} is waiting, but not at the trust question: answer it there` });
      Bun.spawnSync(["herdr", ...herdrArgs(w.hsession), "pane", "send-keys", w.pane, "Down", "Enter"], { env: herdrEnv(), timeout: 4000 });
      return { did: `trusted ${b.cwd} in ${w.hsession} ${w.pane}` };
    })
    // team control: GET live, POST the rest (a GET to anything else is the old 405 { error: "POST" })
    .all("/workspaces/:ws/:what", {
      match: { ws: NAME, what: WHAT },
      params: t.Object({ ws: wsParam, what: t.String({ description: "live (GET), wake-all, sleep-all, start, room-in or room-out (POST).", examples: ["live"] }) }),
      query: controlQuery,
      response: controlErrors,
      detail: {
        summary: "Control a team",
        description: "GET live: each member awake or asleep, where. POST wake-all / sleep-all / start (as the team file says) / room-in / room-out (the awake members side by side in one herdr space). The Team page calls it.",
      },
    }, async ({ purr, params, query, request, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      return await teamControl(purr, ws, params.what as TeamWhat, undefined, undefined, request.method, query);
    })
    .all("/workspaces/:ws/bots/:bot/:act", {
      match: { ws: NAME, bot: NAME, act: ACT },
      params: t.Object({ ws: wsParam, bot: botParam, act: t.String({ description: "wake or sleep.", examples: ["wake"] }) }),
      query: controlQuery,
      response: controlErrors,
      detail: { summary: "Wake or put one member to sleep", description: "POST: wakes one member in its herdr session (resuming its conversation), or puts it to sleep (transcript kept). A member on another machine is asked through that machine's purrbot." },
    }, async ({ purr, params, query, request, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      return await teamControl(purr, ws, "bot", params.bot, params.act as "wake" | "sleep", request.method, query);
    })
    // status of members on THIS machine, asked by another purrbot's team page: herdr agents in any session here,
    // plus claude processes in the member's folder that herdr does not recognise
    .post("/local/status", {
      parse: "lenient",
      body: t.Object({
        members: t.Optional(t.Array(t.Object({ name: t.String({ examples: ["Alpha"] }), cwd: t.String({ examples: ["/home/you/Code/alpha-oracle"] }) }), { description: "At most 100 are looked at." })),
      }),
      response: {
        200: t.Array(
          t.Object({
            name: t.String(),
            awake: t.Boolean(),
            pane: t.Optional(t.String()),
            status: t.Nullable(t.String()),
            herdr: t.Optional(t.String({ description: "The herdr session it is in." })),
            pids: t.Optional(t.Array(t.Number(), { description: "claude processes in its folder that herdr does not see." })),
          }),
        ),
      },
      detail: { summary: "Members' status on this machine", description: "Asked by another purrbot's team page: which of these members run here, in herdr or outside its view." },
    }, ({ purr, body }) => {
      const ms = (body.members ?? []).slice(0, 100);
      const here = herdrAgents(true);
      return ms.map((m) => {
        const a = here.find((x) => x.cwd && (x.cwd === m.cwd || x.cwd.split("/").pop() === m.cwd.split("/").pop()));
        if (a) return { name: m.name, awake: true, pane: a.pane, status: a.status, herdr: a.hsession };
        const pids = purr.claudeIn(m.cwd);
        return { name: m.name, awake: pids.length > 0, pids, status: pids.length ? `running outside herdr (pid ${pids.join(", ")})` : null };
      });
    })
    // the same wake / sleep for one member on THIS machine, asked by another purrbot (its team page hands remote
    // members to the purrbot on their own machine: each machine only touches its own agents)
    .post("/local/:act", {
      match: { act: ACT },
      params: t.Object({ act: t.String({ description: "wake or sleep.", examples: ["wake"] }) }),
      parse: "lenient",
      body: t.Object({
        name: t.Optional(t.String({ description: "Required (400 without it).", examples: ["Alpha"] })),
        cwd: t.Optional(t.String({ description: "Required (400 without it).", examples: ["/home/you/Code/alpha-oracle"] })),
        session: t.Optional(t.String({ description: "The herdr session to wake it in." })),
        token: t.Optional(t.String({ description: "A token NAME; anything that is not a name is dropped." })),
        tokenRef: t.Optional(t.String({ description: "A pass entry NAME; anything that is not a name is dropped." })),
        stateDir: t.Optional(t.String({ description: "An absolute folder, else dropped." })),
        discord: t.Optional(t.Boolean()),
      }),
      query: controlQuery,
      response: { 400: "ErrorBody", ...controlErrors },
      detail: { summary: "Wake or put to sleep a member here", description: "Asked by another purrbot: wakes or puts to sleep one member that lives on this machine. Names only, never a key." },
    }, async ({ purr, params, body: m, query, status }) => {
      if (!m.name || !m.cwd) return status(400, { error: "name and cwd" });
      // names only (pass entries, account names): never a key
      const okName = (x?: string) => (x && /^[\w./@-]{1,120}$/.test(x) ? x : undefined);
      // a one-member stand-in workspace: teamControl reads only id, name and bots, so the rest of Workspace is left out
      const ws = { id: "__local__", name: "local", bots: [{ id: "m", name: m.name, cwd: m.cwd, session: m.session, token: okName(m.token), tokenRef: okName(m.tokenRef), stateDir: m.stateDir?.startsWith("/") ? m.stateDir : undefined, discord: m.discord === true }] } as unknown as Workspace;
      return await teamControl(purr, ws, "bot", "m", params.act as "wake" | "sleep", "POST", query);
    })
    // Charter build: a new member goes into the charter as a commit on its own branch (charter-write.ts), and into this
    // workspace right away (when its folder exists here). POST {name, role?, body?, machine?, token?}
    // the charter itself, read-only (Nat 2026-11-29: "it should have team charter file display yaml?"): the team file and
    // each member's oracles/<name>/config.yaml as they are in the charter repo, with its HEAD commit
    // the workspace's own team file as a download (only that one file, never a path from the request): a Response, for
    // the file body and its content-disposition
    .get("/workspaces/:ws/charter/file", {
      match: { ws: NAME },
      params: wsOnly,
      response: { 404: "ErrorBody" },
      detail: { summary: "Download a workspace's team file", description: "The team file the workspace was imported from, as a download. 404 for a charter workspace or a file that is gone." },
    }, ({ params, status }) => {
      const ws = getWorkspace(params.ws);
      const f = ws && ws.source.type !== "charter" && ws.source.path ? expandDir(ws.source.path) : "";
      if (!f || !existsSync(f) || statSync(f).isDirectory()) return status(404, { error: "this workspace has no team file" });
      const name = (f.split("/").pop() ?? "team-file").replace(/[^\w.-]/g, "_");
      return new Response(Bun.file(f), { headers: { "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
    })
    .get("/workspaces/:ws/charter", {
      match: { ws: NAME },
      params: wsOnly,
      response: { 200: "TeamCharter", 404: "ErrorBody" },
      detail: { summary: "Show a workspace's charter", description: "Read-only: the team file and each member's config.yaml as they are in the charter repo, with its HEAD commit; for a team-file workspace, that one file (a file that is not text: its kind and a download link)." },
    }, async ({ params, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      // a team file (fleet YAML) is its own charter: show that one file as it is
      if (ws.source.type !== "charter") {
        const f = ws.source.path ? expandDir(ws.source.path) : "";
        if (!f || !existsSync(f) || statSync(f).isDirectory()) return status(404, { error: "this workspace has no team file" });
        const name = f.split("/").pop() ?? f;
        // an OpenBot import .zip printed as garbage text (Nat 2026-12-06): a file that is not text gets its kind, size
        // and a download link instead of its bytes
        const head = new Uint8Array(await Bun.file(f).slice(0, 8000).arrayBuffer());
        if (/\.(zip|gz|tgz|7z|rar)$/i.test(f) || head.includes(0)) {
          const kind = name.match(/\.(zip|gz|tgz|7z|rar)$/i)?.[1].toLowerCase() ?? "binary";
          return { repo: f, head: "team file", files: [{ path: name, kind, size: statSync(f).size, download: `/api/workspaces/${params.ws}/charter/file` }] };
        }
        return { repo: f, head: "team file", files: [{ path: name, text: readFileSync(f, "utf8") }] };
      }
      const root = ws.source.path;
      const team = readTeams(root).teams.find((t) => t.name === ws.teams[0]?.name);
      if (!team) return status(404, { error: "team not found in the charter" });
      const files: { path: string; text: string }[] = [];
      const add = (rel: string) => {
        const f = join(root, rel);
        if (existsSync(f) && statSync(f).size < 200_000) files.push({ path: rel, text: readFileSync(f, "utf8") });
      };
      add(join("teams", team.file));
      for (const m of team.members) add(join("oracles", m.name, "config.yaml"));
      const head = Bun.spawnSync(["git", "-C", root, "log", "-1", "--format=%h %ad %s", "--date=format:%Y-%m-%d %H:%M"], { stdout: "pipe" }).stdout.toString().trim();
      return { repo: root, head, files };
    })
    .post("/workspaces/:ws/charter/members", {
      match: { ws: NAME },
      params: wsOnly,
      parse: "lenient",
      body: t.Object({
        name: t.Optional(t.String({ description: "Lowercase letters, digits and - (400 otherwise).", examples: ["alpha"] })),
        role: t.Optional(t.String({ examples: ["Reviewer"] })),
        body: t.Optional(t.String({ description: "Its folder; when it exists here the member joins this workspace too.", examples: ["/home/you/Code/alpha-oracle"] })),
        machine: t.Optional(t.String({ examples: ["alpha-box"] })),
        token: t.Optional(t.String({ description: "A Claude token NAME." })),
      }),
      response: { 200: "TeamCharterCommit", 400: "ErrorBody", 404: "ErrorBody" },
      detail: { summary: "Add a member to the charter", description: "Commits the new member to the charter on a branch of its own (nothing is pushed), and adds it to this workspace when its folder is here." },
    }, ({ purr, params, body, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      if (ws.source.type !== "charter") return status(400, { error: "not a charter workspace" });
      const m: NewMember = { ...body, name: body.name ?? "" };
      const team = ws.teams[0]?.name;
      const teamFile = readTeams(ws.source.path).teams.find((t) => t.name === team)?.file;
      if (!teamFile) return status(400, { error: `team ${team} not in ${ws.source.path}` });
      return or(400, () => {
        const r = charterAddMember(ws.source.path, teamFile, m, `purrbot on ${purr.machine}`);
        let added: unknown = null;
        if (m.body && existsSync(m.body)) added = addExistingBot(ws.id, { cwd: m.body, name: m.name, title: m.role, token: m.token });
        dlog("charter.add", null, { ws: ws.id, name: m.name, branch: r.branch, commit: r.commit });
        return { ...r, inWorkspace: Boolean(added) };
      });
    })
    .post("/bots", {
      parse: "strict400",
      body: t.Object({
        name: t.Optional(t.String({ description: "Required (400 when empty).", examples: ["Alpha"] })),
        id: t.Optional(t.String({ description: "English letters; names the folder (<id>-oracle). Default: from the name.", examples: ["alpha"] })),
        ...botFields,
        cwd: t.Optional(t.String({ description: "An absolute folder. Default: ~/.purrbot-bots/<workspace or local>/<id>-oracle." })),
        workspace: t.Optional(t.String({ description: "A workspace id; none or `local`: a bot of this computer.", examples: ["demo-team"] })),
        team: t.Optional(t.String()),
        chief: t.Optional(t.Boolean()),
      }),
      response: { 200: "BotCreated", 400: "ErrorBody" },
      detail: { summary: "Make a new bot", description: "Makes the bot's folder with .purrbot/bot.json, adds it to the workspace, and in a charter workspace commits it to the charter on a branch of its own. The web's New bot calls it." },
    }, ({ purr, body }) =>
      or(400, async () => {
        const r = await traced("createBot()", {}, async () => createBot({ ...body, name: body.name ?? "" }));
        dlog("app.bot.created", null, { id: r.bot.id, workspace: r.workspace, folder: r.folder });
        // a bot made in a charter workspace goes into the charter too, as a commit on its own branch
        // (Nat 2026-11-29: "ตอนสร้าง bot ใหม่มันก็ต้องไปอัปเดตใน Charter File ด้วย")
        const ws = r.workspace ? getWorkspace(String(r.workspace)) : null;
        if (ws?.source.type === "charter") {
          try {
            const team = ws.teams[0]?.name;
            const file = readTeams(ws.source.path).teams.find((t) => t.name === team)?.file;
            const name = String(r.folder).split("/").pop() ?? r.bot.id;
            if (file) return { ...r, charter: charterAddMember(ws.source.path, file, { name, role: r.bot.title, body: String(r.folder), machine: purr.machine, token: r.bot.token }, `purrbot New bot on ${purr.machine}`) };
          } catch (e) {
            return { ...r, charter: { error: (e as Error).message } };
          }
        }
        return r;
      }),
    )
    .post("/bots/identities", {
      parse: "strict",
      body: t.Array(
        t.Object({
          key: t.String({ examples: ["oracle:alpha-oracle"] }),
          folder: t.Optional(t.String({ description: "The bot's folder (~ allowed); none: only this computer's prefs.", examples: ["/home/you/Code/alpha-oracle"] })),
        }),
        { description: "At most 500 are looked at." },
      ),
      response: { 200: t.Record(t.String(), teamModels.BotIdentity) },
      detail: { summary: "Look up bots' icons and names", description: "Each bot's identity (icon URL, display name, color) by its key, from its folder's .purrbot/bot.json or this computer's prefs." },
    }, ({ body }) => Object.fromEntries(body.slice(0, 500).map((b) => [b.key, identityOf(b.key, b.folder ? expandDir(b.folder) : "")])))
    // a bot's icon: key + folder name the bot, scope=local keeps it on this machine only
    // the icon itself: a Response (an image, or a text 404 "no icon")
    .get("/bots/icon", {
      query: iconQuery,
      detail: { summary: "Get a bot's icon", description: "The icon image (cached a year: the URL carries its version); a text 404 when it has none." },
    }, ({ query }) => serveIcon(query.key ?? "", query.folder ? expandDir(query.folder) : ""))
    .put("/bots/icon", {
      parse: "none",
      query: iconScope,
      response: { 200: "BotIdentity" },
      detail: { summary: "Set a bot's icon", description: "The request body is the image (png, jpeg, webp, gif or svg, under 4 MB, its type in content-type). Saved in the bot's repo (.purrbot/icon.<ext>) or, with scope=local, on this machine only." },
    }, async ({ request, query }) => await setIcon(request, query.key ?? "", query.folder ? expandDir(query.folder) : "", query.scope === "local" ? "local" : "repo"))
    .delete("/bots/icon", {
      query: iconScope,
      response: { 200: "BotIdentity" },
      detail: { summary: "Remove a bot's icon", description: "Drops the icon from the repo (bot.json keeps its other fields) or, with scope=local, from this machine's prefs." },
    }, ({ query }) => clearIcon(query.key ?? "", query.folder ? expandDir(query.folder) : "", query.scope === "local" ? "local" : "repo"))
    // the teams of a charter (teams.ts); live=1 matches each member to a live agent
    .get("/teams", {
      query: t.Object({
        path: t.Optional(t.String({ description: "A charter repo (~ allowed); default: this machine's.", examples: ["/home/you/Code/demo-team"] })),
        // any value turns it on, as before ("0" too)
        live: t.Optional(t.String({ description: "Any value: match each member to a live agent.", examples: ["1"] })),
      }),
      response: { 200: "TeamList" },
      detail: { summary: "List a charter's teams", description: "The teams and members of a charter repo (teams/*.yaml, oracles/*/config.yaml); with live, each member's live agent on its machine." },
    }, async ({ purr, query }) => {
      const cp = query.path;
      const r = traced("readTeams()", {}, () => (cp ? readTeams(cp.replace(/^~(?=\/|$)/, homedir())) : readTeams()));
      if (!query.live) return r;
      // the charter is the model; herdr is what runs. Each member is matched to a live agent by its folder name on
      // the charter's machine (any herdr session there); a session name that differs from the charter's is flagged.
      const ms = await machines();
      const hostOf = (m: string | null) => (m ?? "").toLowerCase();
      for (const t of r.teams)
        for (const m of t.members as (Member & { live?: unknown })[]) {
          const want = hostOf(m.machine);
          for (const mc of ms) {
            const onIt = mc.label === "local" ? !want || want === purr.machine : want && mc.host.toLowerCase().includes(want);
            if (!onIt) continue;
            const a = mc.agents.find((x) => x.cwd.split("/").pop() === m.name);
            if (a) {
              m.live = { machine: mc.label, pane: a.pane, status: a.status, session: a.session ?? null, herdrSession: mc.session ?? null, drift: m.session && mc.session && m.session !== mc.session ? `charter says ${m.session}, live is ${mc.session}` : null };
              break;
            }
          }
        }
      return r;
    })
    // the keeper's list (keep.ts): every session and member kept awake, with its state
    .get("/keep", {
      response: { 200: t.Record(t.String(), teamModels.TeamKeep) },
      detail: { summary: "List kept sessions", description: "Every saved Sleep choice, by session id or member:<workspace>/<bot>, with a long run's state as the keeper sees it. The Office page reads it." },
    }, () => readKeep());
