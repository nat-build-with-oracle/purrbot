// Workspaces and teams: the list, new / import / check, a workspace's bots, its charter, team control (wake, sleep,
// live, start, rooms: team-control.ts), the same control for one member asked by another purrbot (/api/local), new
// bots and their icons, the charter's teams, the keeper's list.
import { Elysia } from "elysia";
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
import { macros, NAME } from "./macros";
import type { Purr } from "../app";

const ID = /^[\w-]+$/; // the stricter id some old routes used
const WHAT = /^(live|wake-all|sleep-all|start|room-in|room-out)$/;
const ACT = /^(wake|sleep)$/;
const noWorkspace = { error: "no such workspace" };

export const teamRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/team", prefix: "/api" , tags: ["Team"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .get("/workspaces", () => [{ id: "local", name: "This computer", kind: "local" }, ...listWorkspaces()])
    .post("/workspaces/new", { parse: "strict400" }, ({ body }) => or(400, () => createWorkspace((body as { name?: string }).name ?? "")))
    .post("/workspaces/import", { parse: "strict400" }, ({ body }) => or(400, () => importWorkspace(body as never)))
    // the "compile check" of a dropped team file (team-check.ts): its kind, errors (no import) and warnings
    .post("/workspaces/check", { parse: "lenient" }, ({ body, status }) => {
      const { path } = body as { path?: string };
      return path ? checkTeamFile(path) : status(400, { error: "path?" });
    })
    .get("/workspaces/:ws", { match: { ws: ID } }, ({ params, status }) => getWorkspace(params.ws) ?? status(404, noWorkspace))
    .delete("/workspaces/:ws", { match: { ws: ID } }, ({ params }) => {
      deleteWorkspace(params.ws);
      return { ok: true };
    })
    .post("/workspaces/:ws/add", { match: { ws: ID }, parse: "strict400" }, ({ params, body }) => or(400, () => addExistingBot(params.ws, body as never)))
    .put("/workspaces/:ws/bots/:bot", { match: { ws: ID, bot: ID }, parse: "strict400" }, ({ params, body }) => or(400, () => updateBot(params.ws, params.bot, body as never)))
    // answer Claude Code's first-run "trust this folder?" for a member waiting on it (Nat pressed Wake all and four sat
    // at the question, 2026-11-29). Only when the pane really shows that question; a person clicks it, nothing automatic.
    .post("/workspaces/:ws/bots/:bot/trust", { match: { ws: NAME, bot: NAME } }, async ({ params, status }) => {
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
    .all("/workspaces/:ws/:what", { match: { ws: NAME, what: WHAT } }, async ({ purr, params, query, request, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      return await teamControl(purr, ws, params.what as TeamWhat, undefined, undefined, request.method, query);
    })
    .all("/workspaces/:ws/bots/:bot/:act", { match: { ws: NAME, bot: NAME, act: ACT } }, async ({ purr, params, query, request, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      return await teamControl(purr, ws, "bot", params.bot, params.act as "wake" | "sleep", request.method, query);
    })
    // status of members on THIS machine, asked by another purrbot's team page: herdr agents in any session here,
    // plus claude processes in the member's folder that herdr does not recognise
    .post("/local/status", { parse: "lenient" }, ({ purr, body }) => {
      const ms = ((body as { members?: { name: string; cwd: string }[] }).members ?? []).slice(0, 100);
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
    .post("/local/:act", { match: { act: ACT }, parse: "lenient" }, async ({ purr, params, body, query, status }) => {
      const m = body as { name?: string; cwd?: string; session?: string; token?: string; tokenRef?: string; stateDir?: string; discord?: boolean };
      if (!m.name || !m.cwd) return status(400, { error: "name and cwd" });
      // names only (pass entries, account names): never a key
      const okName = (x?: string) => (x && /^[\w./@-]{1,120}$/.test(x) ? x : undefined);
      const ws = { id: "__local__", name: "local", bots: [{ id: "m", name: m.name, cwd: m.cwd, session: m.session, token: okName(m.token), tokenRef: okName(m.tokenRef), stateDir: m.stateDir?.startsWith("/") ? m.stateDir : undefined, discord: m.discord === true }] } as unknown as Workspace;
      return await teamControl(purr, ws, "bot", "m", params.act as "wake" | "sleep", "POST", query);
    })
    // Charter build: a new member goes into the charter as a commit on its own branch (charter-write.ts), and into this
    // workspace right away (when its folder exists here). POST {name, role?, body?, machine?, token?}
    // the charter itself, read-only (Nat 2026-11-29: "it should have team charter file display yaml?"): the team file and
    // each member's oracles/<name>/config.yaml as they are in the charter repo, with its HEAD commit
    // the workspace's own team file as a download (only that one file, never a path from the request)
    .get("/workspaces/:ws/charter/file", { match: { ws: NAME } }, ({ params, status }) => {
      const ws = getWorkspace(params.ws);
      const f = ws && ws.source.type !== "charter" && ws.source.path ? expandDir(ws.source.path) : "";
      if (!f || !existsSync(f) || statSync(f).isDirectory()) return status(404, { error: "this workspace has no team file" });
      const name = (f.split("/").pop() ?? "team-file").replace(/[^\w.-]/g, "_");
      return new Response(Bun.file(f), { headers: { "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
    })
    .get("/workspaces/:ws/charter", { match: { ws: NAME } }, async ({ params, status }) => {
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
    .post("/workspaces/:ws/charter/members", { match: { ws: NAME }, parse: "lenient" }, ({ purr, params, body, status }) => {
      const ws = getWorkspace(params.ws);
      if (!ws) return status(404, noWorkspace);
      if (ws.source.type !== "charter") return status(400, { error: "not a charter workspace" });
      const m = body as NewMember;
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
    .post("/bots", { parse: "strict400" }, ({ purr, body }) =>
      or(400, async () => {
        const r = await traced("createBot()", {}, async () => createBot(body as never));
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
    .post("/bots/identities", { parse: "strict" }, ({ body }) => {
      const list = (body as { key: string; folder: string }[]).slice(0, 500);
      return Object.fromEntries(list.map((b) => [b.key, identityOf(b.key, b.folder ? expandDir(b.folder) : "")]));
    })
    // a bot's icon: key + folder name the bot, scope=local keeps it on this machine only
    .get("/bots/icon", ({ query }) => serveIcon(query.key ?? "", query.folder ? expandDir(query.folder) : ""))
    .put("/bots/icon", { parse: "none" }, async ({ request, query }) => await setIcon(request, query.key ?? "", query.folder ? expandDir(query.folder) : "", query.scope === "local" ? "local" : "repo"))
    .delete("/bots/icon", ({ query }) => clearIcon(query.key ?? "", query.folder ? expandDir(query.folder) : "", query.scope === "local" ? "local" : "repo"))
    // the teams of a charter (teams.ts); live=1 matches each member to a live agent
    .get("/teams", async ({ purr, query }) => {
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
    .get("/keep", () => readKeep());
