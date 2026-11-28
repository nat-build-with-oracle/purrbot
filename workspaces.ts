// Workspaces: like signing in to a different account. "This computer" shows every Claude Code session here;
// an imported team is its own world of bots, each with its soul, model, folder and token, and only the
// sessions purrbot started for those bots (tagged purrbot:<workspace>:<bot>).
// Import sources, the way we moved the team into OpenBot:
//   fleet  — a team file in the OpenMausBot fleet format (teams[], bots[] with name, title, soul, model, cwd)
//   charter — the fleet charter repo (laris-team: teams/*.yaml + oracles/<o>/config.yaml)
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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
};
export type Workspace = {
  id: string;
  name: string;
  kind: "team";
  source: { type: "fleet" | "charter"; path: string };
  importedAt: string;
  teams: { name: string; brief?: string }[];
  bots: WsBot[];
};

const DIR = join(homedir(), ".config", "purrbot", "workspaces");
const SOUL_MAX = 2000; // OpenBot's limit for instructions; a soul longer than this is cut
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "bot";

// "claude/claude-sonnet-5" (fleet file) -> "sonnet": Claude Code's alias picks the current model of that family
function modelAlias(m?: string) {
  const id = m?.replace(/^claude\//, "");
  const fam = id?.match(/^claude-(opus|sonnet|haiku|fable)/)?.[1];
  return fam ?? id;
}

export function listWorkspaces(): Pick<Workspace, "id" | "name" | "kind" | "source" | "importedAt">[] {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        const w = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Workspace;
        return { id: w.id, name: w.name, kind: w.kind, source: w.source, importedAt: w.importedAt, bots: w.bots.length } as never;
      } catch {
        return null as never;
      }
    })
    .filter(Boolean);
}

export function getWorkspace(id: string): Workspace | null {
  const f = join(DIR, `${slug(id)}.json`);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Workspace) : null;
}

export function deleteWorkspace(id: string) {
  rmSync(join(DIR, `${slug(id)}.json`), { force: true });
}

function fromFleet(path: string): Omit<Workspace, "id" | "name" | "importedAt"> {
  const d = Bun.YAML.parse(readFileSync(path, "utf8")) as {
    defaults?: { team?: string };
    teams?: { name: string; brief?: string }[];
    bots?: { name: string; title?: string; team?: string; chief?: boolean; soul?: string; model?: string; cwd?: string }[];
  };
  const seen = new Set<string>();
  const bots: WsBot[] = (d.bots ?? []).map((b) => {
    let id = slug(b.name);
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
    };
  });
  return { kind: "team", source: { type: "fleet", path }, teams: d.teams ?? [], bots };
}

function fromCharter(path: string): Omit<Workspace, "id" | "name" | "importedAt"> {
  const r = readTeams(path);
  if (r.error) throw new Error(r.error);
  const bots: WsBot[] = [];
  for (const t of r.teams)
    for (const m of t.members) {
      if (!m.body) continue;
      // the soul is the identity repo's CLAUDE.md "Identity" part, kept short
      const soulFile = join(m.body, "CLAUDE.md");
      const soul = existsSync(soulFile) ? readFileSync(soulFile, "utf8").slice(0, SOUL_MAX) : undefined;
      bots.push({ id: slug(`${t.name}-${m.name}`), name: m.name, title: m.role, team: t.name, chief: m.lead, soul, cwd: m.body, token: m.token ?? undefined, machine: m.machine });
    }
  return { kind: "team", source: { type: "charter", path }, teams: r.teams.map((t) => ({ name: t.name, brief: t.purpose })), bots };
}

// Import (or preview, when save is false). The bot folders are created for a fleet file (they are sandboxes).
export function importWorkspace(req: { type: "fleet" | "charter"; path: string; name?: string; save?: boolean }) {
  const path = req.path.replace(/^~/, homedir());
  if (!existsSync(path)) throw new Error(`not found: ${path}`);
  const base = req.type === "charter" ? fromCharter(path) : fromFleet(path);
  if (!base.bots.length) throw new Error("no bots in that source");
  const name = req.name?.trim() || (req.type === "charter" ? path.split("/").pop() : base.teams[0]?.name) || "Imported team";
  const ws: Workspace = { id: slug(name), name, importedAt: new Date().toISOString(), ...base };
  if (req.save) {
    if (req.type === "fleet") for (const b of ws.bots) mkdirSync(b.cwd, { recursive: true });
    mkdirSync(DIR, { recursive: true });
    writeFileSync(join(DIR, `${ws.id}.json.tmp`), JSON.stringify(ws, null, 2));
    renameSync(join(DIR, `${ws.id}.json.tmp`), join(DIR, `${ws.id}.json`));
  }
  return ws;
}

export const sessionTag = (ws: string, bot: string) => `purrbot:${ws}:${bot}`;

// Reset purrbot's own state. Files move to ~/.config/purrbot/backups/<time>/ (nothing is deleted).
// Never touched: Claude Code's sessions (~/.claude/projects), bot folders, oracle repos, .purrbot/ in repos.
export function resetPurrbot(what: { workspaces?: boolean; prefs?: boolean; uploads?: boolean }) {
  const root = join(homedir(), ".config", "purrbot");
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
