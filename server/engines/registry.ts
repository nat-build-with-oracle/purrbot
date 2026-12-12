// Which engine runs a turn (Nat 2026-12-12: "design engine like a plugin and bring thclaws in"). Four engines are built
// in; an engine plugin (plugin.json "provides": ["engine"], plugin-manager.ts) adds its ACP agent under the plugin's id,
// and acp.ts runs it the way it runs omp. app.ts turn() asks pickEngine() once per turn; Settings, the composer and the
// CLI list engineViews(). A person's turn (role user) never gets here: it always runs on claude -p, in its sandbox.
import { engineLibrary, enginePlugin, enginePlugins, pluginOn, type EnginePlugin } from "../host/plugin-manager";
import { readConfig } from "../workspaces/config";

export const BUILTIN_ENGINES = ["cli", "pool", "oneshot", "omp"] as const;
export type BuiltinEngine = (typeof BUILTIN_ENGINES)[number];
const BUILTIN: Record<BuiltinEngine, { label: string; note: string; ownModel: boolean }> = {
  cli: { label: "claude -p", note: "The plain claude CLI per turn. Approval cards through a small MCP prompt", ownModel: false },
  pool: { label: "SDK · warm pool", note: "Agent SDK, the process stays 5 min after a turn. Approval cards", ownModel: false },
  oneshot: { label: "SDK · one-shot", note: "Agent SDK, one process per turn. Approval cards", ownModel: false },
  omp: { label: "omp", note: "oh-my-pi over ACP: approval cards, warm 5 min, its own sessions and models", ownModel: true },
};
export const isBuiltin = (s: string): s is BuiltinEngine => (BUILTIN_ENGINES as readonly string[]).includes(s);

export { ENGINE_NAME, isEngineName } from "./engine-name";

export type EngineView = {
  id: string;
  label: string;
  kind: "builtin" | "plugin";
  ready: boolean; // a turn can run on it now
  ownModel: boolean; // it picks its own model (purrbot passes only provider/id)
  note?: string;
  on?: boolean; // a plugin: turned on in Settings → Plugins
  status?: string; // a plugin: what it last said
};

// the built-ins, then every engine plugin found (on or off). A plugin may not take a built-in's name.
export function engineViews(): EngineView[] {
  const running = new Map(enginePlugins().map((e) => [e.id, e]));
  const cfg = readConfig().plugins ?? {};
  const plugins: EngineView[] = engineLibrary()
    .filter((p) => !isBuiltin(p.id))
    .map((p) => {
      const r = running.get(p.id);
      return { id: p.id, label: p.engine!.label, kind: "plugin", ready: Boolean(r?.ready), ownModel: p.engine!.ownModel, ...(p.engine!.note ? { note: p.engine!.note } : {}), on: pluginOn(p, cfg[p.id]), status: r?.status ?? "off" };
    });
  return [...BUILTIN_ENGINES.map((id) => ({ id, kind: "builtin" as const, ready: true, ...BUILTIN[id] })), ...plugins];
}

export type Picked = { id: string; plugin?: EnginePlugin } | { status: 409; error: string };

// The engine a turn runs on, from the name the turn, its session, its folder or Settings chose. A running engine plugin
// by that name runs it; one that is off or not ready refuses (409), so a folder set to thClaws never quietly answers on
// Claude. A debug turn runs one-shot (its debug file belongs to one process); any other name runs on the warm pool, as
// before engines were plugins.
export function pickEngine(name: string, debug: boolean): Picked {
  if (name === "omp" || name === "cli") return { id: name };
  if (!isBuiltin(name)) {
    const plugin = enginePlugin(name);
    if (plugin?.ready) return { id: name, plugin };
    if (plugin) return { status: 409, error: `engine ${plugin.label} is not ready (${plugin.status}): see Settings → Plugins` };
    const found = engineLibrary().find((p) => p.id === name);
    if (found) return { status: 409, error: `engine ${found.engine!.label} is off: turn its plugin on in Settings → Plugins, or pick another engine` };
  }
  return { id: name === "oneshot" || debug ? "oneshot" : "pool" };
}

// an engine that picks its own model: omp, or a plugin that says so
export const ownModelEngine = (id: string) => id === "omp" || Boolean(enginePlugin(id)?.ownModel);
