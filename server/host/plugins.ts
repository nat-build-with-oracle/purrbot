// maw plugins as purrbot's API (Nat 2026-11-29): the plugin stays a plugin; purrbot imports it like a library and calls
// the same handler the CLI calls (maw-cli's contract: default export handler({ source, args, writer }) -> { ok, output,
// error, exitCode }). Only plugins named in PURRBOT_PLUGINS (comma list) are mounted: a plugin can run anything.
// Where a plugin is found, first match wins:
//   node_modules/<pkg>        added as a package (bun add github:owner/maw-x-plugin), package.json name maw-<name> or <name>
//   ~/.maw/plugins/<name>     what `maw plugin install` already put there
// Each call runs in its own process (plugin-host.ts), output captured, 60 s limit.
import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";

type Manifest = { name: string; version?: string; entry: string; description?: string; cli?: { help?: string } };
export type PluginInfo = { name: string; dir: string; entry: string; version?: string; description?: string; help?: string; from: "package" | "maw" };

const allowed = () => (process.env.PURRBOT_PLUGINS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const HERE = join(import.meta.dir, "..", ".."); // the repo root (its node_modules)

function find(name: string): PluginInfo | null {
  const dirs: [string, PluginInfo["from"]][] = [
    [join(HERE, "node_modules", `maw-${name}`), "package"],
    [join(HERE, "node_modules", name), "package"],
    [join(HERE, "node_modules", `maw-${name}-plugin`), "package"],
    [join(homedir(), ".maw", "plugins", name), "maw"],
  ];
  for (const [dir, from] of dirs) {
    const pj = join(dir, "plugin.json");
    if (!existsSync(pj)) continue;
    try {
      const m = JSON.parse(readFileSync(pj, "utf8")) as Manifest;
      return { name, dir, entry: resolve(dir, m.entry), version: m.version, description: m.description, help: m.cli?.help, from };
    } catch {}
  }
  return null;
}

export function listPlugins(): (PluginInfo | { name: string; missing: true })[] {
  return allowed().map((n) => find(n) ?? { name: n, missing: true as const });
}

export async function callPlugin(name: string, args: string[]): Promise<{ ok: boolean; code: number; output: string; error: string }> {
  if (!allowed().includes(name)) return { ok: false, code: 403, output: "", error: `plugin "${name}" is not allowed (PURRBOT_PLUGINS)` };
  const p = find(name);
  if (!p) return { ok: false, code: 404, output: "", error: `plugin "${name}" not found in node_modules or ~/.maw/plugins` };
  const proc = Bun.spawn(["bun", join(HERE, "plugin-host.ts"), p.entry, ...args.map(String)], { cwd: p.dir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const timer = setTimeout(() => proc.kill(), 60_000);
  const [output, error, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  clearTimeout(timer);
  return { ok: code === 0, code, output, error };
}
