// purrbot's plugin library host (Nat 2026-12-07: "no mqtt should not inside / tunnel too make it plugin library not core
// can enable disable"). A plugin is a folder with a plugin.json and an entry script; purrbot runs each plugin that is
// turned on as a process of its own and talks to it in JSON lines over stdin/stdout (plugins/README.md, plugins/sdk.ts).
// Core knows no plugin by name: MQTT and the Cloudflare tunnel are folders under plugins/, like any other.
//
//   - where plugins are found: purrbot's own plugins/ folder (the library that ships with it), then
//     ~/.config/purrbot/plugins (PURRBOT_PLUGIN_DIRS, a ":" list, replaces both: the tests use it)
//   - on/off and settings: config.json "plugins": { "<id>": { "on": true, "settings": { ... } } } (config.ts)
//   - a "pass" field holds the NAME of a pass entry; purrbot reads it when the plugin starts and hands the value over
//     in the plugin's environment, so no secret is ever written to config.json
//   - a plugin ends when purrbot does: its stdin closes, and plugins/sdk.ts exits on that, even after a kill -9
//   - what a plugin is for, plugin.json "provides" (Nat 2026-12-12, after reading how ARRA made everything a plugin):
//       service  runs beside purrbot (MQTT, the tunnel): the default
//       signin   a way to sign in, of one of two kinds (plugin.json "signin": { "kind" }; SigninKind below):
//                  redirect  the browser goes to the provider and back (Google): purrbot calls signin/start and
//                            signin/finish, the plugin answers who the person is (server/routes/signin.ts)
//                  proxy     a front proxy names the person on every request (tailnet): purrbot reads the request
//                            itself, with code per provider (server/http/signin-proxy.ts); the plugin turns it on/off
//                purrbot alone decides what a person may do (users.ts identityUser / tailnetUser, the sign-in mode)
//       engine   a way to run a turn (thClaws): plugin.json "engine" names an ACP agent, purrbot starts it per folder
//                and talks ACP to it (server/engines/acp.ts, registry.ts); admins only, a user's turn stays on
//                claude -p in its sandbox
//   - on until turned off, plugin.json "defaultOn": true: only for a plugin that ships with purrbot (plugins/), so a
//     way in that purrbot always had (tailnet logins) stays open after it became a plugin; a folder dropped in
//     ~/.config/purrbot/plugins never starts itself
//   - who may see and use it, plugin.json "roles" (default ["admin"]); every call carries the person it is made for
//     ("who": { id, login, name, role, how }, or null before anyone is signed in)
//   - purrbot -> plugin {"type":"call","id":7,"method":"signin/start","params":{...},"who":{...}}
//     plugin -> purrbot {"type":"result","id":7,"ok":true,"value":{...}} (or "ok":false,"error":"...")
//
// Not to be mixed up with plugins.ts: that one calls maw plugins (CLI handlers) on demand, through GET/POST /api/plugins.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { readConfig, setPluginConfig, type PluginConfig } from "../workspaces/config";
import { dataDir } from "../core/datadir";
import { baseEnv, readPass } from "../core/env";
import { isProxyProvider, proxyProviderNames } from "../http/signin-proxy";
import type { Status, Who as PluginWho } from "../../plugins/sdk";
import type { SigninKind } from "../models/plugins";

// the plugin protocol's own types (plugins/sdk.ts): one copy, shared with the plugins; SigninKind is the API's own
export type { PluginWho, SigninKind, Status };

export type Field = { key: string; label: string; type: "text" | "pass"; placeholder?: string; note?: string };
export type Action = { id: string; label: string; note?: string };
export type Provides = "service" | "signin" | "engine";
export type PluginRole = "admin" | "user";
// plugin.json "signin" (provides signin): its kind (SigninKind: "redirect", the browser goes to the provider and back,
// or "proxy", a front proxy names the person on every request: server/http/signin-proxy.ts), the words on its button,
// whose accounts it proves
export interface SigninSpec {
  kind: SigninKind;
  label: string;
  provider: string;
}
// a button on the sign-in page: a redirect sign-in plugin that is on and ready
export interface SigninButton extends Pick<SigninSpec, "label" | "provider"> {
  id: string;
}
// plugin.json "engine" (provides engine): its name in pickers, and its ACP agent: a script in the plugin's folder run
// with bun, or a command on the PATH (["gemini", "--experimental-acp"]); ownModel = it picks its own model (purrbot
// passes only provider/id)
export interface EngineSpec {
  label: string;
  script?: string;
  command?: string[];
  ownModel: boolean;
  note?: string;
}
// an engine plugin's ACP agent, as a turn starts it
export interface EngineRun extends Pick<EngineSpec, "label" | "ownModel" | "note"> {
  cmd: string[];
  env: Record<string, string>;
}
// a running engine plugin, as a turn needs it (enginePlugins())
export interface EnginePlugin extends EngineRun {
  id: string;
  ready: boolean;
  status: string;
}
export type Manifest = {
  id: string;
  name: string;
  version?: string;
  description?: string;
  warning?: string;
  entry: string;
  fields: Field[];
  actions: Action[];
  provides: Provides[];
  roles: PluginRole[];
  defaultOn?: boolean; // on until turned off (a plugin that ships with purrbot only: pluginOn)
  signin?: SigninSpec;
  engine?: EngineSpec;
};
export type PluginView = Omit<Manifest, "entry"> & {
  from: "library" | "home" | "missing"; // purrbot's plugins/, ~/.config/purrbot/plugins, or on in config.json but not found
  dir: string | null;
  on: boolean;
  settings: Record<string, string>;
  status: Status;
  log: string[];
  since: number | null; // when its process started
};

type Found = Manifest & { dir: string; from: "library" | "home"; entryPath: string };
type Run = {
  proc: ReturnType<typeof Bun.spawn>;
  signin?: SigninSpec; // its sign-in kind and button, read once when it starts (the sign-in page never reads the disk)
  engine?: EngineRun; // its ACP agent, as a turn starts it
  status: Status;
  log: string[];
  since: number;
  key: string; // the settings it was started with, to restart it when they change
  stopping: boolean;
  pending: Map<number, (m: Record<string, unknown>) => void>; // an action's or a call's answer, by id
  done: Promise<void>;
};

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const REF = /^[\w.\/-]{1,80}$/;
const LOG_LINES = 60;

const LIBRARY = join(import.meta.dir, "..", "..", "plugins");
export const pluginDirs = (): string[] => {
  const forced = process.env.PURRBOT_PLUGIN_DIRS;
  return forced ? forced.split(":").filter(Boolean) : [LIBRARY, dataDir("plugins")];
};

const runs = new Map<string, Run>();
let proxiesOn: string[] | null = null; // the proxy sign-in providers that are on: identity.ts asks on every request
const after = new Map<string, { status: Status; log: string[] }>(); // the last word of a plugin that stopped
const restarts = new Map<string, number[]>();
let host = { port: 4747, machine: "local" };
let seq = 0;

// ── finding plugins ──────────────────────────────────────────────────────────────────────────────────────────────────
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

// a plugin.json as read from disk -> a manifest, or the reason it is not one
export function readManifest(dir: string, raw: unknown): Manifest {
  const o = (raw ?? {}) as Record<string, unknown>;
  const id = text(o.id, 40) ?? "";
  if (!ID.test(id)) throw new Error(`plugin.json in ${dir}: id must be lowercase letters, digits and -`);
  const entry = text(o.entry, 200) ?? "index.ts";
  const entryPath = resolve(dir, entry);
  if (relative(dir, entryPath).startsWith("..")) throw new Error(`plugin.json in ${dir}: entry must stay inside the plugin's folder`);
  const fields: Field[] = (Array.isArray(o.fields) ? o.fields : []).flatMap((f) => {
    const x = (f ?? {}) as Record<string, unknown>;
    const key = text(x.key, 40) ?? "";
    if (!KEY.test(key)) return [];
    return [{ key, label: text(x.label, 60) ?? key, type: x.type === "pass" ? "pass" : "text", placeholder: text(x.placeholder, 120), note: text(x.note, 300) } satisfies Field];
  });
  const actions: Action[] = (Array.isArray(o.actions) ? o.actions : []).flatMap((a) => {
    const x = (a ?? {}) as Record<string, unknown>;
    const aid = text(x.id, 40) ?? "";
    return ID.test(aid) ? [{ id: aid, label: text(x.label, 60) ?? aid, note: text(x.note, 200) }] : [];
  });
  const provides = [...new Set((Array.isArray(o.provides) ? o.provides : []).filter((x): x is Provides => x === "service" || x === "signin" || x === "engine"))];
  const roles = [...new Set((Array.isArray(o.roles) ? o.roles : []).filter((x): x is PluginRole => x === "admin" || x === "user"))];
  const name = text(o.name, 60) ?? id;
  let signin: SigninSpec | undefined;
  if (provides.includes("signin")) {
    const sx = (o.signin ?? {}) as Record<string, unknown>;
    if (sx.kind !== undefined && sx.kind !== "redirect" && sx.kind !== "proxy") throw new Error(`plugin.json in ${dir}: signin.kind is "redirect" or "proxy"`);
    const kind: SigninKind = sx.kind === "proxy" ? "proxy" : "redirect";
    const named = text(sx.provider, 40);
    const provider = named && ID.test(named) ? named : id;
    // a proxy's header is trusted by purrbot's own code: plugin.json may switch a provider on, never invent one
    if (kind === "proxy" && !isProxyProvider(provider))
      throw new Error(`plugin.json in ${dir}: a proxy sign-in names a provider purrbot checks itself (${proxyProviderNames().join(", ")}), not "${provider}"`);
    signin = { kind, label: text(sx.label, 60) ?? `Sign in with ${name}`, provider };
  }
  let engine: EngineSpec | undefined;
  if (provides.includes("engine")) {
    const ex = (o.engine ?? {}) as Record<string, unknown>;
    const label = text(ex.label, 40) ?? name;
    const base = { label, ownModel: ex.ownModel !== false, ...(text(ex.note, 300) ? { note: text(ex.note, 300) } : {}) };
    if (typeof ex.acp === "string") {
      const script = text(ex.acp, 200)!;
      if (relative(dir, resolve(dir, script)).startsWith("..")) throw new Error(`plugin.json in ${dir}: engine.acp must stay inside the plugin's folder`);
      engine = { ...base, script };
    } else if (Array.isArray(ex.acp) && ex.acp.length && ex.acp.length <= 12 && ex.acp.every((a) => typeof a === "string" && a.length > 0 && a.length <= 300)) {
      engine = { ...base, command: ex.acp as string[] };
    } else throw new Error(`plugin.json in ${dir}: an engine needs engine.acp, a script in its folder ("acp.ts") or a command (["agent", "--acp"])`);
  }
  return {
    id,
    name,
    version: text(o.version, 20),
    description: text(o.description, 600),
    warning: text(o.warning, 400),
    entry,
    fields,
    actions,
    provides: provides.length ? provides : ["service"],
    roles: roles.length ? roles : ["admin"],
    ...(o.defaultOn === true ? { defaultOn: true } : {}),
    ...(signin ? { signin } : {}),
    ...(engine ? { engine } : {}),
  };
}

const warned = new Set<string>();
export function discover(): Found[] {
  const out: Found[] = [];
  const dirs = pluginDirs();
  dirs.forEach((root, i) => {
    let names: string[] = [];
    try {
      names = readdirSync(root).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const dir = join(root, name);
      const pj = join(dir, "plugin.json");
      try {
        if (!statSync(dir).isDirectory() || !existsSync(pj)) continue;
        const m = readManifest(dir, JSON.parse(readFileSync(pj, "utf8")));
        const entryPath = resolve(dir, m.entry);
        if (!existsSync(entryPath) || out.some((x) => x.id === m.id)) continue; // first one found wins
        out.push({ ...m, dir, entryPath, from: i === 0 ? "library" : "home" });
      } catch (e) {
        // said once per folder, not on every listing
        if (!warned.has(dir)) console.error(`plugin ${dir}: ${(e as Error).message}`);
        warned.add(dir);
      }
    }
  });
  return out;
}

// ── running them ─────────────────────────────────────────────────────────────────────────────────────────────────────
const STATES = new Set(["off", "starting", "on", "error"]);
function cleanStatus(m: Record<string, unknown>): Status {
  const facts = Array.isArray(m.facts)
    ? m.facts.slice(0, 12).flatMap((f) => {
        const x = (f ?? {}) as Record<string, unknown>;
        const label = text(x.label, 40), value = text(x.value, 300);
        return label && value ? [{ label, value }] : [];
      })
    : undefined;
  return {
    state: STATES.has(m.state as string) ? (m.state as Status["state"]) : "on",
    summary: text(m.summary, 200),
    url: text(m.url, 300),
    error: text(m.error, 500),
    facts,
    copy: text(m.copy, 400),
    actions: Array.isArray(m.actions) ? m.actions.filter((a): a is string => typeof a === "string").slice(0, 10) : undefined,
  };
}

// one line for a plugin's log: colour codes out, anything shaped like a token cut, kept short
const clean = (line: string) =>
  line
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/eyJ[A-Za-z0-9_-]{20,}/g, "<token>")
    .trim()
    .slice(0, 400);
function note(run: Run, line: string) {
  const l = clean(line);
  if (!l) return;
  run.log.push(l);
  if (run.log.length > LOG_LINES) run.log.splice(0, run.log.length - LOG_LINES);
}

function onLine(run: Run, line: string) {
  let m: Record<string, unknown> | null = null;
  try {
    const v = JSON.parse(line);
    if (v && typeof v === "object" && typeof v.type === "string") m = v;
  } catch {}
  if (!m) return note(run, line);
  if (m.type === "status") run.status = cleanStatus(m);
  else if (m.type === "log") note(run, String(m.line ?? ""));
  else if (m.type === "result") {
    const done = run.pending.get(Number(m.id));
    run.pending.delete(Number(m.id));
    done?.(m);
  }
}

async function lines(stream: ReadableStream<Uint8Array> | null, each: (line: string) => void) {
  if (!stream) return;
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of stream) {
    buf += dec.decode(chunk, { stream: true });
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      each(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
  }
  if (buf) each(buf);
}

const pluginData = (id: string) => dataDir("plugin-data", id);
const OWN_ENV = new Set(["PURRBOT_PLUGIN_ID", "PURRBOT_PLUGIN_DATA", "PURRBOT_PLUGIN_SETTINGS"]);

function start(p: Found, settings: Record<string, string>, key: string) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(baseEnv())) if (!k.startsWith("PURRBOT_SECRET_")) env[k] = v;
  Object.assign(env, {
    PURRBOT_URL: `http://127.0.0.1:${host.port}`,
    PURRBOT_PORT: String(host.port),
    PURRBOT_MACHINE: host.machine,
    PURRBOT_PLUGIN_ID: p.id,
    PURRBOT_PLUGIN_DATA: pluginData(p.id),
    PURRBOT_PLUGIN_SETTINGS: JSON.stringify(settings),
  });
  for (const f of p.fields) {
    if (f.type !== "pass" || !settings[f.key]) continue;
    try {
      env[`PURRBOT_SECRET_${f.key.toUpperCase()}`] = readPass(settings[f.key]);
    } catch (e) {
      after.set(p.id, { status: { state: "error", error: `${f.label}: ${(e as Error).message}` }, log: [] });
      return;
    }
  }
  mkdirSync(pluginData(p.id), { recursive: true });
  const proc = Bun.spawn([process.execPath, p.entryPath], { cwd: p.dir, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  // an engine's ACP agent gets the plugin's own variables (id, data folder, settings, secrets) on top of a turn's env
  const engine = p.engine
    ? {
        label: p.engine.label,
        ownModel: p.engine.ownModel,
        ...(p.engine.note ? { note: p.engine.note } : {}),
        cmd: p.engine.script ? [process.execPath, resolve(p.dir, p.engine.script)] : p.engine.command!,
        // its own three and its secrets; never the server's own PURRBOT_* (PURRBOT_PLUGIN_DIRS starts the same way)
        env: Object.fromEntries(Object.entries(env).filter(([k]) => OWN_ENV.has(k) || k.startsWith("PURRBOT_SECRET_"))),
      }
    : undefined;
  const run: Run = { proc, signin: p.signin, engine, status: { state: "starting" }, log: [], since: Date.now(), key, stopping: false, pending: new Map(), done: Promise.resolve() };
  runs.set(p.id, run);
  after.delete(p.id);
  void lines(proc.stdout as ReadableStream<Uint8Array>, (l) => onLine(run, l));
  void lines(proc.stderr as ReadableStream<Uint8Array>, (l) => note(run, l));
  run.done = proc.exited.then((code) => exited(p, run, code));
}

function exited(p: Found, run: Run, code: number) {
  if (runs.get(p.id) === run) runs.delete(p.id);
  for (const done of run.pending.values()) done({ ok: false, message: "the plugin stopped", error: "the plugin stopped" });
  run.pending.clear();
  if (run.stopping) return void after.set(p.id, { status: { state: "off" }, log: run.log });
  const said = run.status.state === "error" && run.status.error;
  const error = said || `stopped (exit ${code})${run.log.length ? `: ${run.log.at(-1)}` : ""}`;
  after.set(p.id, { status: { ...run.status, state: "error", error, actions: [] }, log: run.log });
  // up a minute or more, then gone (a crash at 3 am): start it again, at most 3 times an hour. One that dies as it
  // starts (a wrong setting) stays off with its error, so it cannot loop.
  const now = Date.now();
  const recent = (restarts.get(p.id) ?? []).filter((t) => now - t < 3_600_000);
  if (now - run.since >= 60_000 && recent.length < 3) {
    restarts.set(p.id, [...recent, now]);
    setTimeout(() => void applyPlugins(), 3000).unref?.();
  }
}

async function stop(id: string) {
  const run = runs.get(id);
  if (!run) return;
  run.stopping = true;
  try {
    const stdin = run.proc.stdin as import("bun").FileSink;
    stdin.write(`${JSON.stringify({ type: "stop" })}\n`);
    stdin.end();
  } catch {}
  const soft = setTimeout(() => run.proc.kill("SIGTERM"), 3000);
  const hard = setTimeout(() => run.proc.kill("SIGKILL"), 6000);
  await run.done;
  clearTimeout(soft);
  clearTimeout(hard);
}

// Make the running plugins match config.json: start, stop, or restart the ones whose settings changed. One pass at a
// time, so a restart has fully stopped the old process before the new one starts.
let chain: Promise<void> = Promise.resolve();
export function applyPlugins(): Promise<void> {
  chain = chain.then(applyNow, applyNow);
  return chain;
}
async function applyNow() {
  const cfg = readConfig().plugins ?? {};
  const found = discover();
  proxiesOn = proxiesOf(found, cfg);
  for (const p of found) {
    const c = cfg[p.id];
    const want = pluginOn(p, c);
    const settings = pick(p, c?.settings);
    const key = JSON.stringify(settings);
    const run = runs.get(p.id);
    if (run && (!want || run.key !== key)) await stop(p.id);
    if (want && !runs.has(p.id)) start(p, settings, key);
    if (!want && !runs.has(p.id) && after.get(p.id)?.status.state === "error") after.set(p.id, { status: { state: "off" }, log: after.get(p.id)!.log });
  }
  for (const id of [...runs.keys()]) if (!found.some((p) => p.id === id)) await stop(id);
}

// on: what config.json says, else plugin.json's defaultOn, and that only for a plugin that ships with purrbot (a folder
// dropped in ~/.config/purrbot/plugins never starts itself)
export const pluginOn = (p: Pick<Found, "from" | "defaultOn">, c: PluginConfig | undefined): boolean => c?.on ?? (p.from === "library" && p.defaultOn === true);
const proxiesOf = (found: Found[], cfg: Record<string, PluginConfig>): string[] =>
  found.flatMap((p) => (p.signin?.kind === "proxy" && pluginOn(p, cfg[p.id]) ? [p.signin.provider] : []));

// only the settings plugin.json declares
const pick = (p: Manifest, s: Record<string, string> | undefined) => Object.fromEntries(p.fields.flatMap((f) => (s?.[f.key] ? [[f.key, s[f.key]]] : [])));

export function startPlugins(opts: { port: number; machine: string }) {
  host = opts;
  return applyPlugins();
}

// ── what the API serves ──────────────────────────────────────────────────────────────────────────────────────────────
function view(p: Found, c: PluginConfig | undefined): PluginView {
  const { entry: _e, entryPath: _p, ...m } = p;
  const run = runs.get(p.id);
  const last = after.get(p.id);
  return {
    ...m,
    on: pluginOn(p, c),
    settings: pick(p, c?.settings),
    status: run?.status ?? last?.status ?? { state: "off" },
    log: [...(run?.log ?? last?.log ?? [])],
    since: run?.since ?? null,
  };
}

export function pluginViews(): PluginView[] {
  const cfg = readConfig().plugins ?? {};
  const found = discover();
  const missing: PluginView[] = Object.entries(cfg)
    .filter(([id, c]) => c.on && !found.some((p) => p.id === id))
    .map(([id, c]) => ({ id, name: id, fields: [], actions: [], provides: [], roles: ["admin"], from: "missing", dir: null, on: true, settings: c.settings ?? {}, status: { state: "error", error: `no plugin "${id}" in ${pluginDirs().join(" or ")}` }, log: [], since: null }));
  return [...found.map((p) => view(p, cfg[p.id])), ...missing];
}

export class PluginError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// Settings or the CLI: turn a plugin on or off and/or change its settings. Checked against its plugin.json.
export async function setPlugin(id: string, body: unknown): Promise<PluginView> {
  const p = discover().find((x) => x.id === id);
  const b = (body ?? {}) as { on?: unknown; settings?: unknown };
  if (!p) {
    // a plugin that went away can still be switched off
    if (b.on === false && readConfig().plugins?.[id]) {
      setPluginConfig(id, { on: false });
      await applyPlugins();
      return pluginViews().find((v) => v.id === id) ?? { id, name: id, fields: [], actions: [], provides: [], roles: ["admin"], from: "missing", dir: null, on: false, settings: {}, status: { state: "off" }, log: [], since: null };
    }
    throw new PluginError(`no plugin "${id}"`, 404);
  }
  const patch: PluginConfig = {};
  if (b.on !== undefined) {
    if (typeof b.on !== "boolean") throw new PluginError("on is true or false");
    patch.on = b.on;
  }
  if (b.settings !== undefined) {
    if (!b.settings || typeof b.settings !== "object" || Array.isArray(b.settings)) throw new PluginError("settings is an object of strings");
    const s = b.settings as Record<string, unknown>;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(s)) {
      const f = p.fields.find((x) => x.key === k);
      if (!f) throw new PluginError(`${p.name} has no setting "${k}"`);
      if (v === undefined || v === null || v === "") continue;
      if (typeof v !== "string") throw new PluginError(`${f.label} is text`);
      const t = v.trim().slice(0, 500);
      if (f.type === "pass" && t && !REF.test(t)) throw new PluginError(`${f.label} is the NAME of a pass entry (like cloudflare/tunnel-m5), never the secret itself`);
      if (t) next[k] = t;
    }
    patch.settings = next;
  }
  setPluginConfig(id, patch);
  await applyPlugins();
  return view(p, readConfig().plugins?.[id]);
}

// a button from plugin.json's actions, sent to the running plugin; its answer comes back
export async function pluginAction(id: string, action: string): Promise<{ ok: boolean; message: string }> {
  const p = discover().find((x) => x.id === id);
  if (!p) throw new PluginError(`no plugin "${id}"`, 404);
  if (!p.actions.some((a) => a.id === action)) throw new PluginError(`${p.name} has no action "${action}"`, 404);
  const run = runs.get(id);
  if (!run) throw new PluginError(`${p.name} is off`, 409);
  const m = await ask(run, { type: "action", action }, 20_000);
  if (!m) return { ok: false, message: `${p.name} did not answer in 20 s` };
  return { ok: m.ok === true, message: text(m.message, 500) ?? (m.ok === true ? "done" : "failed") };
}

// one message to a running plugin and its answer (null: none in time)
async function ask(run: Run, msg: Record<string, unknown>, ms: number): Promise<Record<string, unknown> | null> {
  const n = ++seq;
  const answer = new Promise<Record<string, unknown>>((res) => run.pending.set(n, res));
  const stdin = run.proc.stdin as import("bun").FileSink;
  stdin.write(`${JSON.stringify({ ...msg, id: n })}\n`);
  stdin.flush();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((res) => (timer = setTimeout(() => res(null), ms)));
  const r = await Promise.race([answer, late]);
  clearTimeout(timer);
  run.pending.delete(n);
  return r;
}

// A method of a running plugin, for a person (who) or for nobody yet (null: signing in). Throws PluginError: 409 when
// the plugin is off, 504 when it does not answer in time, 502 with the plugin's own words when it fails.
export async function callPlugin<T = unknown>(id: string, method: string, params: unknown, who: PluginWho, ms = 20_000): Promise<T> {
  const p = discover().find((x) => x.id === id);
  if (!p) throw new PluginError(`no plugin "${id}"`, 404);
  const run = runs.get(id);
  if (!run) throw new PluginError(`${p.name} is off`, 409);
  const m = await ask(run, { type: "call", method, params, who }, ms);
  if (!m) throw new PluginError(`${p.name} did not answer in ${Math.round(ms / 1000)} s`, 504);
  if (m.ok !== true) throw new PluginError(text(m.error, 500) ?? text(m.message, 500) ?? `${p.name} failed`, 502);
  return m.value as T;
}

// a Who as a plugin may see it: no user record, so no password hash, token or passkey ever leaves purrbot
export const pluginWho = (who: PluginWho): PluginWho => (who ? { id: who.id, login: who.login, name: who.name, role: who.role, how: who.how } : null);

// the redirect sign-in plugins that are on and say they are ready: the buttons on the sign-in page (a proxy sign-in has
// no button: its proxy names the person on every request)
export function signinButtons(): SigninButton[] {
  return [...runs]
    .flatMap(([id, r]) => (r.signin?.kind === "redirect" && r.status.state === "on" ? [{ id, label: r.signin.label, provider: r.signin.provider }] : []))
    .sort((a, b) => a.id.localeCompare(b.id));
}
export const signinPlugin = (id: string) => discover().find((p) => p.id === id && p.signin?.kind === "redirect");
// the proxy sign-in providers that are on (tailnet), from memory: identity.ts asks on every request, so no disk read
// after the first (applyPlugins keeps it current when a plugin is switched)
export const proxyProvidersOn = (): string[] => (proxiesOn ??= proxiesOf(discover(), readConfig().plugins ?? {}));

// the engine plugins that are running, from memory (a turn never reads the disk): ready = its status says "on"
export function enginePlugins(): EnginePlugin[] {
  return [...runs]
    .flatMap(([id, r]) => (r.engine ? [{ id, label: r.engine.label, ready: r.status.state === "on", ownModel: r.engine.ownModel, ...(r.engine.note ? { note: r.engine.note } : {}), status: r.status.summary ?? r.status.error ?? r.status.state, cmd: r.engine.cmd, env: r.engine.env }] : []))
    .sort((a, b) => a.id.localeCompare(b.id));
}
export const enginePlugin = (id: string) => enginePlugins().find((e) => e.id === id);
// every engine plugin found, on or off (Settings and the pickers list them; reads the plugin folders)
export const engineLibrary = () => discover().filter((p) => p.engine);

// purrbot is stopping on purpose: let every plugin stop cleanly (they also stop on their own when stdin closes)
export async function stopPlugins() {
  await Promise.all([...runs.keys()].map(stop));
}
