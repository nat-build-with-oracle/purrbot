// Bot identity (icon, display name). Source of truth: <bot folder>/.purrbot/bot.json, which travels with
// the repo and an agent can write itself. Fallback: this computer's purrbot prefs. Else the automatic cat.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { readPrefs, writePrefs } from "./prefs";

export type BotFile = { name?: string; icon?: string; color?: string };
export type Identity = { source: "repo" | "local" | null; name?: string; color?: string; iconUrl?: string };

const LOCAL_ICONS = join(homedir(), ".config", "purrbot", "icons");
const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/svg+xml": ".svg" };
const TYPE: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));

const repoDir = (folder: string) => join(folder, ".purrbot");

function readBotFile(folder: string): BotFile | null {
  const f = join(repoDir(folder), "bot.json");
  if (!folder || !existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
}

// The icon file for a bot, or null. A repo icon must stay inside its .purrbot folder.
export function iconPath(key: string, folder: string): string | null {
  const bf = readBotFile(folder);
  if (bf?.icon) {
    const p = resolve(repoDir(folder), bf.icon);
    if (p.startsWith(`${repoDir(folder)}/`) && existsSync(p)) return p;
  }
  const local = (readPrefs() as { bots?: Record<string, BotFile> }).bots?.[key]?.icon;
  return local && local.startsWith(`${LOCAL_ICONS}/`) && existsSync(local) ? local : null;
}

export function identityOf(key: string, folder: string): Identity {
  const bf = readBotFile(folder);
  const local = (readPrefs() as { bots?: Record<string, BotFile> }).bots?.[key];
  const p = iconPath(key, folder);
  const v = p ? Math.round(statSync(p).mtimeMs) : 0;
  const q = `key=${encodeURIComponent(key)}&folder=${encodeURIComponent(folder)}&v=${v}`;
  if (bf) return { source: "repo", name: bf.name, color: bf.color, iconUrl: p ? `/api/bots/icon?${q}` : undefined };
  if (local) return { source: "local", name: local.name, color: local.color, iconUrl: p ? `/api/bots/icon?${q}` : undefined };
  return { source: null };
}

export function serveIcon(key: string, folder: string): Response {
  const p = iconPath(key, folder);
  if (!p) return new Response("no icon", { status: 404 });
  return new Response(Bun.file(p), {
    headers: { "content-type": TYPE[extname(p).toLowerCase()] ?? "application/octet-stream", "cache-control": "max-age=31536000" },
  });
}

// PUT: save a new icon in the repo (.purrbot/icon.<ext> + bot.json) or for this computer only.
export async function setIcon(req: Request, key: string, folder: string, scope: "repo" | "local"): Promise<Identity> {
  const type = (req.headers.get("content-type") ?? "").split(";")[0];
  const ext = EXT[type];
  if (!ext) throw new Error("icon must be png, jpeg, webp, gif or svg");
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > 4 * 1024 * 1024) throw new Error("icon must be under 4 MB");
  if (scope === "repo") {
    if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`no such folder: ${folder}`);
    const dir = repoDir(folder);
    mkdirSync(dir, { recursive: true });
    for (const e of Object.values(EXT)) rmSync(join(dir, `icon${e}`), { force: true });
    writeFileSync(join(dir, `icon${ext}`), buf);
    const bf = { ...(readBotFile(folder) ?? {}), icon: `icon${ext}` };
    writeFileSync(join(dir, "bot.json.tmp"), `${JSON.stringify(bf, null, 2)}\n`);
    renameSync(join(dir, "bot.json.tmp"), join(dir, "bot.json"));
  } else {
    mkdirSync(LOCAL_ICONS, { recursive: true });
    const file = join(LOCAL_ICONS, `${Bun.hash(key).toString(36)}${ext}`);
    for (const e of Object.values(EXT)) rmSync(file.replace(/\.\w+$/, e), { force: true });
    writeFileSync(file, buf);
    const prefs = readPrefs() as ReturnType<typeof readPrefs> & { bots?: Record<string, BotFile> };
    writePrefs({ ...prefs, bots: { ...(prefs.bots ?? {}), [key]: { ...(prefs.bots?.[key] ?? {}), icon: file } } });
  }
  return identityOf(key, folder);
}

// DELETE: drop the icon from one place (the repo's bot.json keeps its other fields).
export function clearIcon(key: string, folder: string, scope: "repo" | "local"): Identity {
  if (scope === "repo") {
    const bf = readBotFile(folder);
    if (bf?.icon) {
      rmSync(resolve(repoDir(folder), bf.icon), { force: true });
      delete bf.icon;
      writeFileSync(join(repoDir(folder), "bot.json"), `${JSON.stringify(bf, null, 2)}\n`);
    }
  } else {
    const prefs = readPrefs() as ReturnType<typeof readPrefs> & { bots?: Record<string, BotFile> };
    const icon = prefs.bots?.[key]?.icon;
    if (icon) rmSync(icon, { force: true });
    const bots = { ...(prefs.bots ?? {}) };
    if (bots[key]) delete bots[key].icon;
    writePrefs({ ...prefs, bots });
  }
  return identityOf(key, folder);
}

export const dirOf = dirname;
