// plugin.json, the contract between purrbot and a plugin folder (plugins/README.md): its types, and readManifest, the
// one reader of it. Pure: no process, no config, no disk of its own. plugin-manager.ts finds the folders, starts what a
// manifest describes and switches it on and off.
import { relative, resolve } from "node:path";
import { isProxyProvider, proxyProviderNames } from "../http/signin-proxy";
import type { SigninKind } from "../models/plugins";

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
// plugin.json "engine" (provides engine): its name in pickers, and its ACP agent: a script in the plugin's folder run
// with bun, or a command on the PATH (["gemini", "--experimental-acp"]); ownModel = it picks its own model (purrbot
// passes only provider/id); direct = a module in the plugin's folder that exports a direct engine (server/lite/engines.ts:
// a turn with no purrbot server, `purrbot ask --direct --engine <id>`)
export interface EngineSpec {
  label: string;
  script?: string;
  command?: string[];
  ownModel: boolean;
  note?: string;
  direct?: string;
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

// a plugin's id, an action's and a sign-in provider's: lowercase letters, digits and -; a field's key: a name
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

// a string a plugin wrote (its plugin.json, its status, its answers): trimmed and cut to size, or undefined
export const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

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
    const direct = text(ex.direct, 200);
    if (direct && relative(dir, resolve(dir, direct)).startsWith("..")) throw new Error(`plugin.json in ${dir}: engine.direct must stay inside the plugin's folder`);
    const base = { label, ownModel: ex.ownModel !== false, ...(text(ex.note, 300) ? { note: text(ex.note, 300) } : {}), ...(direct ? { direct } : {}) };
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
