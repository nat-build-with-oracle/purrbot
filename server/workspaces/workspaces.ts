// Workspaces: like signing in to a different account. "This computer" shows every Claude Code session here;
// an imported team is its own world of bots, each with its soul, model, folder and token, and only the
// sessions purrbot started for those bots (tagged purrbot:<workspace>:<bot>).
// Import sources, the way we moved the team into OpenBot:
//   fleet  — a team file in the OpenMausBot fleet format (teams[], bots[] with name, title, soul, model, cwd)
//   charter — the fleet charter repo (laris-team: teams/*.yaml + oracles/<o>/config.yaml)
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { locate, type LocateOptions } from "maw-cli/sdk";
import { dataDir } from "../core/datadir";
import { memberKey, quietOf, sleepOf, type Sleep, type TeamMember } from "../sessions/keep";
import { readTeams } from "./teams";

export type WsBot = {
  id: string;
  name: string;
  title?: string;
  team?: string;
  chief?: boolean;
  soul?: string; // appended to Claude Code's system prompt for every turn of this bot
  model?: string;
  cwd: string;
  token?: string; // a maw token name
  machine?: string | null;
  aliases?: string[]; // other names it answers to (old name, nickname, Thai name): search, CLI, routing
  mainSession?: string; // the host session: ⌘J and sync talk to it (else the newest session in its own checkout)
  session?: string; // the herdr session the charter puts it in (team session:), where Wake starts it
  tokenRef?: string; // pass entry of its Discord bot key (charter token_ref)
  stateDir?: string; // its Discord state dir (charter state_dir)
  discord?: boolean; // a Discord bot body: Open starts it with --channels and its keys
  // how it lives between messages, from its team file (sleep: per bot, else defaults.sleep) or charter (keep.ts): long
  // run = purrbot keeps it awake in its herdr session, also after a restart; ad hoc / short = it wakes for each message
  sleep?: Sleep;
  quietMin?: number; // long run: falls asleep after this many quiet minutes
};
export type Workspace = {
  id: string;
  name: string;
  kind: "team";
  source: { type: "fleet" | "charter" | "openbot" | "manual"; path: string };
  importedAt: string;
  teams: { name: string; brief?: string }[];
  bots: WsBot[];
};

const wsDir = () => dataDir("workspaces");
const SOUL_MAX = 2000; // OpenBot's limit for instructions; a soul longer than this is cut
const slug = (s: string, fallback = "bot") =>
  s
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || fallback;

// "claude/claude-sonnet-5" (fleet file) -> "sonnet": Claude Code's alias picks the current model of that family
function modelAlias(m?: string) {
  if (m && m.includes("/") && !m.startsWith("claude/")) return undefined; // purrbot runs Claude Code only (codex/... -> default)
  const id = m?.replace(/^claude\//, "");
  const fam = id?.match(/^claude-(opus|sonnet|haiku|fable)/)?.[1];
  return fam ?? id;
}

export function listWorkspaces(): Pick<Workspace, "id" | "name" | "kind" | "source" | "importedAt">[] {
  if (!existsSync(wsDir())) return [];
  return readdirSync(wsDir())
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        const w = JSON.parse(readFileSync(join(wsDir(), f), "utf8")) as Workspace;
        return { id: w.id, name: w.name, kind: w.kind, source: w.source, importedAt: w.importedAt, bots: w.bots.length } as never;
      } catch {
        return null as never;
      }
    })
    .filter(Boolean);
}

export function getWorkspace(id: string): Workspace | null {
  const f = join(wsDir(), `${slug(id)}.json`);
  if (!existsSync(f)) return null;
  const ws = JSON.parse(readFileSync(f, "utf8")) as Workspace;
  // a workspace made by hand has no charter to name its herdr session: it is the workspace's own id ("viral"),
  // so Open / Wake all put its bots together there instead of borrowing whatever session runs (Nat 2026-11-29:
  // "we should create viral session? and i want to bring it up")
  if (ws.source?.type === "manual") ws.bots = ws.bots.map((b) => ({ ...b, session: b.session ?? slug(ws.id) }));
  return ws;
}

export function deleteWorkspace(id: string) {
  rmSync(join(wsDir(), `${slug(id)}.json`), { force: true });
}

function fromFleet(path: string): Omit<Workspace, "id" | "name" | "importedAt"> {
  const d = Bun.YAML.parse(readFileSync(path, "utf8")) as {
    defaults?: { team?: string; session?: string; sleep?: string; quiet?: string | number };
    teams?: { name: string; brief?: string }[];
    bots?: { name: string; title?: string; team?: string; chief?: boolean; soul?: string; model?: string; cwd?: string; session?: string; sleep?: string; quiet?: string | number }[];
  };
  const seen = new Set<string>();
  const bots: WsBot[] = (d.bots ?? []).map((b) => {
    // ids stay ASCII (URLs, tags, file names): the folder name first, like convert.ts did for OpenBot
    let id = slug(b.cwd ? (b.cwd.split("/").pop() ?? "") : b.name, slug(b.name));
    while (seen.has(id)) id += "-2";
    seen.add(id);
    return {
      id,
      name: b.name,
      title: b.title,
      team: b.team ?? d.defaults?.team,
      chief: Boolean(b.chief),
      soul: b.soul?.slice(0, SOUL_MAX),
      model: modelAlias(b.model),
      cwd: (b.cwd ?? join(homedir(), ".purrbot-bots", id)).replace(/^~/, homedir()),
      // the herdr session Open puts it in: its own, else the file's defaults.session
      session: b.session ?? d.defaults?.session ?? undefined,
      sleep: sleepOf(b.sleep) ?? sleepOf(d.defaults?.sleep),
      quietMin: quietOf(b.quiet) ?? quietOf(d.defaults?.quiet),
    };
  });
  return { kind: "team", source: { type: "fleet", path }, teams: d.teams ?? [], bots };
}

// The OpenBot agent import (format "openbot-agent-import", version 1): a zip holding openbot-import.json, or that
// JSON itself. The same file we built for OpenBot (convert.ts, 27 Nov) imports here unchanged:
// agents[].description is the soul, channels[] are teams with a lead and members.
function fromOpenBot(path: string): Omit<Workspace, "id" | "name" | "importedAt"> {
  const text = path.endsWith(".zip")
    ? Bun.spawnSync(["unzip", "-p", path, "openbot-import.json"], { stdout: "pipe", stderr: "pipe" }).stdout.toString()
    : readFileSync(path, "utf8");
  let m: {
    format?: string;
    version?: number;
    agents?: { key: string; name: string; title?: string; description?: string; memories?: string[] }[];
    channels?: { key?: string; name: string; instructions?: string; members?: string[]; lead?: string }[];
  };
  try {
    m = JSON.parse(text);
  } catch {
    throw new Error("no openbot-import.json in that file");
  }
  if (m.format !== "openbot-agent-import") throw new Error(`not an OpenBot agent import (format ${m.format ?? "missing"})`);
  const teamOf = new Map<string, string>();
  const leads = new Set<string>();
  for (const c of m.channels ?? []) {
    for (const k of c.members ?? []) if (!teamOf.has(k)) teamOf.set(k, c.name);
    if (c.lead) leads.add(c.lead);
  }
  const bots: WsBot[] = (m.agents ?? []).map((a) => {
    // our converter wrote the fleet model as a memory line: "... runs on claude/claude-sonnet-5."
    const model = a.memories?.map((x) => x.match(/runs on ([\w./-]+?)\.?$/)?.[1]).find(Boolean);
    return {
      id: slug(a.key),
      name: a.name,
      title: a.title,
      team: teamOf.get(a.key),
      chief: leads.has(a.key),
      soul: a.description?.slice(0, SOUL_MAX),
      model: modelAlias(model),
      // the oracle's own repo when this machine has it (so its live panes and sessions are this bot's); otherwise, like
      // OpenBot, a folder of its own. Office was empty for a 49-bot import whose folders nobody ever worked in (2026-12-11).
      cwd: repoOf(slug(a.key)) ?? join(homedir(), ".purrbot-bots", slug(a.key)),
    };
  });
  return {
    kind: "team",
    source: { type: "openbot", path },
    teams: (m.channels ?? []).map((c) => ({ name: c.name, brief: c.instructions })),
    bots,
  };
}

// The fleet's own repo for an oracle name: maw's locate() (maw-cli/sdk), the same answer `maw locate` gives, preferred orgs
// included. Several repos left (pulse vs pulse-oracle): the one "<name>-oracle". No registry, no match or not on disk: null.
export function repoOf(name: string, opts?: LocateOptions): string | null {
  try {
    const r = locate(name, opts);
    const o = r.kind === "found" ? r.oracle : r.kind === "ambiguous" ? r.candidates.filter((c) => c.repo === `${name}-oracle`).at(0) : undefined;
    return o?.localPath && existsSync(o.localPath) ? o.localPath : null;
  } catch {
    return null;
  }
}

function fromCharter(path: string, team?: string): Omit<Workspace, "id" | "name" | "importedAt"> {
  const r = readTeams(path);
  if (r.error) throw new Error(r.error);
  // one team (Nat 2026-11-29: "Team Charter บอกชื่อบริษัท ... ได้ Session ... Session บอก Team Member"), or all of them
  if (team && !r.teams.some((t) => t.name === team || t.file.replace(/\.yaml$/, "") === team)) throw new Error(`no team "${team}" in ${path}`);
  const pick = team ? r.teams.filter((t) => t.name === team || t.file.replace(/\.yaml$/, "") === team) : r.teams;
  const bots: WsBot[] = [];
  for (const t of pick)
    for (const m of t.members) {
      if (!m.body) continue;
      // the soul is the identity repo's CLAUDE.md "Identity" part, kept short
      const soulFile = join(m.body, "CLAUDE.md");
      const soul = existsSync(soulFile) ? readFileSync(soulFile, "utf8").slice(0, SOUL_MAX) : undefined;
      bots.push({ id: slug(`${t.name}-${m.name}`), name: m.name, title: m.role, team: t.name, chief: m.lead, soul, cwd: m.body, token: m.token ?? undefined, machine: m.machine, session: m.session ?? undefined, tokenRef: m.tokenRef ?? undefined, stateDir: m.stateDir ?? undefined, discord: m.discord || undefined, sleep: m.sleep ?? undefined, quietMin: m.quietMin ?? undefined });
    }
  return { kind: "team", source: { type: "charter", path }, teams: pick.map((t) => ({ name: t.name, brief: t.purpose })), bots };
}

// Import (or preview, when save is false). The bot folders are created for a fleet file (they are sandboxes).
export function importWorkspace(req: { type: "fleet" | "charter" | "openbot"; path: string; name?: string; save?: boolean; team?: string }) {
  const path = req.path.replace(/^~/, homedir());
  if (!existsSync(path)) throw new Error(`not found: ${path}`);
  const base = req.type === "charter" ? fromCharter(path, req.team) : req.type === "openbot" ? fromOpenBot(path) : fromFleet(path);
  if (!base.bots.length) throw new Error("no bots in that source");
  const name = req.name?.trim() || (req.type === "charter" ? (req.team ? base.teams[0]?.name : path.split("/").pop()) : base.teams[0]?.name) || "Imported team";
  const fileId = slug((path.split("/").pop() ?? "").replace(/\.(ya?ml|json|zip)$/, ""), "workspace");
  const ws: Workspace = { id: slug(name, fileId), name, importedAt: new Date().toISOString(), ...base };
  if (req.save) {
    if (req.type !== "charter")
      for (const b of ws.bots) {
        mkdirSync(b.cwd, { recursive: true }); // sandbox folders
        // the soul as the folder's CLAUDE.md, so a member woken in a herdr pane (a long run) is itself too, not only
        // the turns purrbot runs with the soul appended. A CLAUDE.md that is already there is never replaced.
        const md = join(b.cwd, "CLAUDE.md");
        if (b.soul && !existsSync(md)) writeFileSync(md, `<!-- written by purrbot from ${path.replace(homedir(), "~")} (${ws.name}); edit freely, purrbot never overwrites it -->\n\n${b.soul}\n`);
      }
    mkdirSync(wsDir(), { recursive: true });
    writeFileSync(join(wsDir(), `${ws.id}.json.tmp`), JSON.stringify(ws, null, 2));
    renameSync(join(wsDir(), `${ws.id}.json.tmp`), join(wsDir(), `${ws.id}.json`));
  }
  return ws;
}

export const sessionTag = (ws: string, bot: string) => `purrbot:${ws}:${bot}`;

// Reset purrbot's own state. Files move to ~/.config/purrbot/backups/<time>/ (nothing is deleted).
// Never touched: Claude Code's sessions (~/.claude/projects), bot folders, oracle repos, .purrbot/ in repos.
export function resetPurrbot(what: { workspaces?: boolean; prefs?: boolean; uploads?: boolean }) {
  const root = dataDir();
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const backup = join(root, "backups", stamp);
  const moved: string[] = [];
  const move = (from: string, name: string) => {
    if (!existsSync(from)) return;
    mkdirSync(backup, { recursive: true });
    renameSync(from, join(backup, name));
    moved.push(name);
  };
  if (what.workspaces) move(join(root, "workspaces"), "workspaces");
  if (what.prefs) {
    move(join(root, "prefs.json"), "prefs.json");
    move(join(root, "icons"), "icons");
  }
  if (what.uploads) move(join(homedir(), ".cache", "purrbot", "uploads"), "uploads");
  return { backup: moved.length ? backup : null, moved };
}

// Edit one bot of a workspace (Bot settings). Only these fields; the soul keeps OpenBot's 2,000-character cap.
export function updateBot(wsId: string, botId: string, patch: Partial<Pick<WsBot, "name" | "title" | "soul" | "model" | "token" | "cwd">> & { aliases?: string[] | string; mainSession?: string | null }) {
  const ws = getWorkspace(wsId);
  if (!ws) throw new Error("no such workspace");
  const bot = ws.bots.find((b) => b.id === botId);
  if (!bot) throw new Error("no such bot");
  for (const k of ["name", "title", "soul", "model", "token", "cwd"] as const) {
    const v = patch[k];
    if (v === undefined) continue;
    const t = String(v).trim();
    if (k === "name" && !t) throw new Error("a bot needs a name");
    if (k === "cwd" && !t) throw new Error("a bot needs a folder");
    (bot as Record<string, unknown>)[k] = k === "soul" ? t.slice(0, SOUL_MAX) || undefined : t || undefined;
  }
  if (patch.mainSession !== undefined) bot.mainSession = patch.mainSession && /^[0-9a-f-]{36}$/.test(patch.mainSession) ? patch.mainSession : undefined;
  if (patch.aliases !== undefined) {
    const list = (Array.isArray(patch.aliases) ? patch.aliases : String(patch.aliases).split(/[,\n]/)).map((a) => String(a).trim()).filter(Boolean);
    const uniq = [...new Set(list)].filter((a) => a !== bot.name).slice(0, 12);
    bot.aliases = uniq.length ? uniq.map((a) => a.slice(0, 60)) : undefined;
  }
  if (bot.cwd) bot.cwd = bot.cwd.replace(/^~/, homedir());
  writeFileSync(join(wsDir(), `${ws.id}.json.tmp`), JSON.stringify(ws, null, 2));
  renameSync(join(wsDir(), `${ws.id}.json.tmp`), join(wsDir(), `${ws.id}.json`));
  return bot;
}

// New bot from the UI: make its folder (~/.purrbot-bots/<workspace or local>/<id>-oracle), give it a
// .purrbot/bot.json with its name, and add it to the workspace. A bot with no workspace gets its soul as the
// folder's CLAUDE.md instead (that is what Claude Code reads there); a workspace bot's soul rides on every
// turn as the system-prompt append, so it is not written twice.
export type NewBot = { name: string; id?: string; title?: string; soul?: string; model?: string; token?: string; cwd?: string; workspace?: string; team?: string; chief?: boolean };
export function createBot(req: NewBot) {
  const name = String(req.name ?? "").trim();
  if (!name) throw new Error("a bot needs a name");
  const id = slug(String(req.id ?? "").trim() || name, "");
  if (!id || !/^[a-z0-9]/.test(id)) throw new Error("give the bot an id in English letters (it names the folder), e.g. fah-fun");
  const ws = req.workspace && req.workspace !== "local" ? getWorkspace(req.workspace) : null;
  if (req.workspace && req.workspace !== "local" && !ws) throw new Error("no such workspace");
  if (ws?.bots.some((b) => b.id === id)) throw new Error(`this workspace already has a bot with id ${id}`);
  const folderName = id.endsWith("-oracle") ? id : `${id}-oracle`;
  const cwd = (String(req.cwd ?? "").trim() || join(homedir(), ".purrbot-bots", ws?.id ?? "local", folderName)).replace(/^~(?=\/|$)/, homedir());
  if (!cwd.startsWith("/")) throw new Error("the folder must be an absolute path");
  mkdirSync(join(cwd, ".purrbot"), { recursive: true });
  const meta = join(cwd, ".purrbot", "bot.json");
  let prev: Record<string, unknown> = {};
  try {
    prev = JSON.parse(readFileSync(meta, "utf8"));
  } catch {}
  writeFileSync(meta, JSON.stringify({ ...prev, name }, null, 2));
  const soul = String(req.soul ?? "").trim().slice(0, SOUL_MAX) || undefined;
  const title = String(req.title ?? "").trim() || undefined;
  const claudeMd = join(cwd, "CLAUDE.md");
  if (!ws && soul && !existsSync(claudeMd)) writeFileSync(claudeMd, `# ${name}${title ? ` · ${title}` : ""}\n\n${soul}\n`);
  const bot: WsBot = {
    id,
    name,
    title,
    soul,
    model: String(req.model ?? "").trim() || undefined,
    token: String(req.token ?? "").trim() || undefined,
    cwd,
    team: String(req.team ?? "").trim() || ws?.teams[0]?.name,
    chief: req.chief || undefined,
  };
  if (ws) {
    ws.bots.push(bot);
    writeFileSync(join(wsDir(), `${ws.id}.json.tmp`), JSON.stringify(ws, null, 2));
    renameSync(join(wsDir(), `${ws.id}.json.tmp`), join(wsDir(), `${ws.id}.json`));
  }
  const seg = cwd.split("/").reverse().find((x) => x.endsWith("-oracle"));
  return { bot, workspace: ws?.id ?? "local", folder: cwd, key: seg ? `oracle:${seg}` : cwd };
}

// Which workspace bot a session belongs to, by the oracle it runs: the "<name>-oracle" folder in the session's
// path (a repo checkout or one of its worktrees) against each bot's folder name or id. The preferred workspace is
// looked at first; otherwise the first workspace that has the oracle.
export function botForPath(cwd: string, prefer?: string): { workspace: string; bot: WsBot } | null {
  const seg = cwd.split("/").find((x) => x.endsWith("-oracle"));
  if (!seg) return null;
  const ids = listWorkspaces().map((w) => w.id);
  const order = prefer && ids.includes(prefer) ? [prefer, ...ids.filter((x) => x !== prefer)] : ids;
  for (const id of order) {
    const ws = getWorkspace(id);
    const bot = ws?.bots.find((b) => b.cwd.replace(/\/+$/, "").split("/").pop() === seg || b.id === seg);
    if (ws && bot) return { workspace: ws.id, bot };
  }
  return null;
}

// the team member that lives in this folder and has a Sleep in its team file (the first one, by workspace), or null
export function memberIn(cwd: string): { workspace: string; name: string; bot: WsBot } | null {
  for (const w of listWorkspaces()) {
    const ws = getWorkspace(w.id);
    const bot = ws?.bots.find((b) => b.sleep && b.cwd.replace(/\/+$/, "") === cwd.replace(/\/+$/, ""));
    if (ws && bot) return { workspace: ws.id, name: ws.name, bot };
  }
  return null;
}

// the long-run members on this machine (no machine pinned, or this one), for the keeper (keep.ts)
export function longRunMembers(host: string): TeamMember[] {
  const out: TeamMember[] = [];
  const seen = new Set<string>();
  for (const w of listWorkspaces()) {
    const ws = getWorkspace(w.id);
    for (const b of ws?.bots ?? []) {
      if (b.sleep !== "longrun" || (b.machine && b.machine.toLowerCase() !== host.toLowerCase())) continue;
      if (seen.has(b.cwd)) continue; // one body, one keeper entry, even when two workspaces list it
      seen.add(b.cwd);
      out.push({ key: memberKey(ws!.id, b.id), ws: ws!.id, bot: b.id, name: b.name, cwd: b.cwd, hsession: b.session ?? "default", quietMin: b.quietMin });
    }
  }
  return out;
}

// A workspace made by hand in purrbot (no import): starts empty, bots are added from this computer.
export function createWorkspace(nameIn: string) {
  const name = String(nameIn ?? "").trim().slice(0, 80);
  if (!name) throw new Error("a workspace needs a name");
  let id = slug(name, "");
  if (!id || !/^[a-z0-9]/.test(id)) id = `ws-${Date.now().toString(36)}`;
  while (existsSync(join(wsDir(), `${id}.json`))) id = `${id}-2`;
  const ws: Workspace = { id, name, kind: "team", source: { type: "manual", path: "" }, importedAt: new Date().toISOString(), teams: [{ name }], bots: [] };
  mkdirSync(wsDir(), { recursive: true });
  writeFileSync(join(wsDir(), `${id}.json.tmp`), JSON.stringify(ws, null, 2));
  renameSync(join(wsDir(), `${id}.json.tmp`), join(wsDir(), `${id}.json`));
  return ws;
}

// Add a folder that already exists on this computer (an oracle repo, a project) as a bot of a workspace.
// Nothing is written into the folder: the bot lives in the workspace file only.
export function folderIdentity(cwd: string): { name?: string; title?: string; soul?: string } {
  const out: { name?: string; title?: string; soul?: string } = {};
  try {
    const bj = JSON.parse(readFileSync(join(cwd, ".purrbot", "bot.json"), "utf8")) as { name?: string };
    if (bj.name) out.name = bj.name;
  } catch {}
  try {
    const md = readFileSync(join(cwd, "CLAUDE.md"), "utf8").split("\n");
    const h = md[0]?.match(/^#\s+(.+)$/);
    if (h) {
      const [n, ...rest] = h[1].split(" · ");
      out.name ??= n.trim();
      if (rest.length) out.title = rest.join(" · ").trim();
      const i = md.findIndex((l, k) => k > 0 && l.trim());
      if (i > 0 && !md[i].startsWith("#")) {
        const para: string[] = [];
        for (let k = i; k < md.length && md[k].trim(); k++) para.push(md[k].trim());
        out.soul = para.join(" ").slice(0, SOUL_MAX);
      }
    }
  } catch {}
  return out;
}

export function addExistingBot(wsId: string, req: { cwd: string; name?: string; title?: string; soul?: string; model?: string; token?: string }) {
  const ws = getWorkspace(wsId);
  if (!ws) throw new Error("no such workspace");
  const cwd = String(req.cwd ?? "").replace(/^~(?=\/|$)/, homedir()).replace(/\/+$/, "");
  if (!cwd.startsWith("/") || !existsSync(cwd)) throw new Error(`no such folder on this computer: ${cwd}`);
  const base = cwd.split("/").pop() ?? "bot";
  let id = slug(base, "bot");
  if (ws.bots.some((b) => b.cwd === cwd)) throw new Error(`${ws.name} already has ${base}`);
  while (ws.bots.some((b) => b.id === id)) id = `${id}-2`;
  // the folder's own identity, when the caller gives none: .purrbot/bot.json name, CLAUDE.md "# <name> · <title>" and
  // its first paragraph as the soul (2026-11-29: "Add to team" showed "Lamduan Oracle" and "No soul text" for ลำดวน)
  const own = folderIdentity(cwd);
  req = { ...req, name: req.name?.trim() || own.name, title: req.title?.trim() || own.title, soul: req.soul?.trim() || own.soul };
  const pretty = (req.name ?? "").trim() || base.replace(/-oracle$/, "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) + (base.endsWith("-oracle") ? " Oracle" : "");
  const bot: WsBot = { id, name: pretty, title: req.title?.trim() || undefined, soul: req.soul?.trim() || undefined, model: req.model?.trim() || undefined, token: req.token?.trim() || undefined, cwd, team: ws.teams[0]?.name };
  ws.bots.push(bot);
  writeFileSync(join(wsDir(), `${ws.id}.json.tmp`), JSON.stringify(ws, null, 2));
  renameSync(join(wsDir(), `${ws.id}.json.tmp`), join(wsDir(), `${ws.id}.json`));
  return bot;
}
