// purrbot settings that live on the server: ~/.config/purrbot/config.json.
// The page's own choices (theme, sidebar grouping) stay in the browser; these are shared by every tab.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataDir } from "../core/datadir";
import { isEngineName } from "../engines/engine-name";

// A model service Claude Code can talk to besides Claude itself (an Anthropic-compatible door, e.g. Z.ai GLM).
// The key is never stored here: keyRef is the NAME of a `pass` entry, read at turn time (env.ts envFor).
export type Provider = { id: string; name: string; baseUrl: string; keyRef: string; models?: { default?: string; opus?: string; sonnet?: string; haiku?: string } };

export type Config = {
  claudePath?: string; // which Claude Code runs both views (empty = PURRBOT_CLAUDE, else `claude` on PATH)
  defaultModel?: string; // a new session's model when its bot has none chosen
  defaultAuth?: string; // "server" | "folder" | "token:<name>" for folders with no choice yet
  defaultArgs?: string; // Claude Code arguments for folders with none set
  charterPath?: string; // default team charter repo for Import
  teamFilePath?: string; // default team file for Import
  orphanSeconds?: number; // a terminal nobody watches is ended after this long
  defaultPermission?: string; // "default" (ask) | "acceptEdits" | "bypassPermissions" (skip all) for folders with none set
  providers?: Provider[]; // model services chosen per turn as auth "provider:<id>" (Settings → Providers)
  // cli (default): plain `claude -p` per turn; pool: keep a session's claude warm 5 min after a turn; oneshot: one SDK
  // process per turn; omp; or an engine plugin's id (thclaws ...: engines/registry.ts)
  engine?: string;
  // the permission mode of every turn a person with role user runs (roles.ts); none = ask. Set in
  // Settings > People (PUT /api/users/settings); a user's own permissionMode is ignored
  userPermission?: "default" | "acceptEdits";
  plugins?: Record<string, PluginConfig>; // the plugin library (plugin-manager.ts), by plugin id: written by setPluginConfig only
  signin?: SigninConfig; // which ways in are open (server/http/signin.ts): written by setSigninConfig only
};

// The sign-in mode and the e-mails a sign-in plugin (Google) makes admin. PURRBOT_SIGNIN wins over mode (signin.ts).
export type SigninConfig = { mode?: "owner" | "nopassword" | "everything"; admins?: string[] };

// One plugin's switch and settings (plugin-manager.ts). A "pass" field holds the NAME of a pass entry, never a secret.
export type PluginConfig = { on?: boolean; settings?: Record<string, string> };

// the file, found again at each use (datadir.ts: a test points PURRBOT_DATA_DIR at its own folder)
export const configFile = () => dataDir("config.json");
const KEYS: (keyof Config)[] = ["claudePath", "defaultModel", "defaultAuth", "defaultArgs", "charterPath", "teamFilePath", "orphanSeconds", "defaultPermission", "engine", "providers"];

export function readConfig(): Config {
  try {
    return JSON.parse(readFileSync(configFile(), "utf8"));
  } catch {
    return {};
  }
}

export function writeConfig(input: unknown): Config {
  const src = (input ?? {}) as Record<string, unknown>;
  const next: Config = {};
  for (const k of KEYS) {
    const v = src[k];
    if (k === "orphanSeconds") {
      if (typeof v === "number" && v >= 5 && v <= 3600) next.orphanSeconds = Math.round(v);
    } else if (k === "providers") {
      if (Array.isArray(v)) next.providers = v.map(cleanProvider).filter((x): x is Provider => x !== null).slice(0, 20);
    } else if (k === "engine") {
      if (isEngineName(v)) next.engine = v;
    } else if (typeof v === "string" && v.trim()) (next as Record<string, string>)[k] = v.trim().slice(0, 1000);
  }
  if (next.claudePath && !existsSync(next.claudePath)) throw new Error(`no such file: ${next.claudePath}`);
  // Settings' Save sends the whole page, which may hold plugin switches from before a toggle: plugins keep their own
  const plugins = readConfig().plugins;
  if (plugins) next.plugins = plugins;
  // and the sign-in mode (Settings > People > Sign-in): only setSigninConfig changes it
  const signin = readConfig().signin;
  if (signin) next.signin = signin;
  // so is the users' permission mode (Settings > People), unless the body names it
  const up = src.userPermission === undefined ? readConfig().userPermission : src.userPermission;
  if (up === "default" || up === "acceptEdits") next.userPermission = up;
  return save(next);
}

// one plugin's switch and/or settings (plugin-manager.ts checks them against the plugin's plugin.json first). No switch
// in the patch and none saved: it stays unsaid, so the plugin's default holds (pluginOn: a plugin that ships on, tailnet
// sign-in, is not turned off by saving its settings)
export function setPluginConfig(id: string, patch: PluginConfig): Config {
  const cur = readConfig();
  const was = cur.plugins?.[id] ?? {};
  const on = patch.on ?? was.on;
  const one: PluginConfig = { ...(on === undefined ? {} : { on }), settings: patch.settings ?? was.settings ?? {} };
  return save({ ...cur, plugins: { ...cur.plugins, [id]: one } });
}

// the sign-in mode and admin list (signin.ts checks them first: a mode that would lock the caller out is refused there)
export function setSigninConfig(patch: SigninConfig): Config {
  const cur = readConfig();
  return save({ ...cur, signin: { ...cur.signin, ...patch } });
}

// the permission mode a user's turn runs with: Settings > People, else ask (never the server's default: a server set to
// skip all asks must not hand that to its users). Users get ask or accept edits only, never bypass (security review #2).
export const userPermission = (c = readConfig()): "default" | "acceptEdits" => (c.userPermission === "acceptEdits" ? "acceptEdits" : "default");
export function setUserPermission(mode: string | null): Config {
  const cur = { ...readConfig() };
  if (mode === "default" || mode === "acceptEdits") cur.userPermission = mode;
  else delete cur.userPermission;
  return save(cur);
}

function save(next: Config): Config {
  const file = configFile();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
  renameSync(`${file}.tmp`, file);
  return next;
}

// a provider as the browser sent it, or null: id/name/baseUrl/keyRef checked, only https doors, models are plain names
const ID = /^[a-z0-9][a-z0-9-]{0,30}$/;
const REF = /^[\w.\/-]{1,80}$/;
const MODEL = /^[\w.:\[\]-]{1,80}$/;
function cleanProvider(x: unknown): Provider | null {
  const o = (x ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const id = s(o.id), name = s(o.name), baseUrl = s(o.baseUrl), keyRef = s(o.keyRef);
  if (!ID.test(id) || !name || !REF.test(keyRef)) return null;
  try {
    if (new URL(baseUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  const m = (o.models ?? {}) as Record<string, unknown>;
  const models: NonNullable<Provider["models"]> = {};
  for (const k of ["default", "opus", "sonnet", "haiku"] as const) if (MODEL.test(s(m[k]))) models[k] = s(m[k]);
  return { id, name: name.slice(0, 60), baseUrl, keyRef, models };
}

export const providerById = (id: string) => (readConfig().providers ?? []).find((p) => p.id === id);
