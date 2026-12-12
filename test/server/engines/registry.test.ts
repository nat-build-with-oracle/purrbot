import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Which engine a turn runs on (engines/registry.ts), with a plugin folder of its own: one engine plugin that comes up,
// one that says it is broken, and one that tries to take a built-in's name. Its own data folder, never this machine's.
const dir = mkdtempSync(join(tmpdir(), "purr-engines-"));
const lib = join(dir, "lib");
process.env.PURRBOT_DATA_DIR = join(dir, "data");
process.env.PURRBOT_PLUGIN_DIRS = lib;
const SDK = join(import.meta.dir, "..", "..", "..", "plugins", "sdk.ts");
const engine = (id: string, label: string, state: "on" | "error") => {
  mkdirSync(join(lib, id), { recursive: true });
  writeFileSync(join(lib, id, "plugin.json"), JSON.stringify({ id, name: label, entry: "index.ts", provides: ["engine"], engine: { acp: "acp.ts", label } }));
  writeFileSync(join(lib, id, "acp.ts"), "");
  writeFileSync(join(lib, id, "index.ts"), `import { definePlugin } from ${JSON.stringify(SDK)};\ndefinePlugin({ start(ctx) { ctx.status(${JSON.stringify(state === "on" ? { state, summary: `${label} 1.0` } : { state, error: "no binary" })}); } });\n`);
};
engine("good", "Good", "on");
engine("broken", "Broken", "error");
engine("pool", "Not the pool", "on");

const pm = await import("../../../server/host/plugin-manager");
const { engineViews, pickEngine, ownModelEngine } = await import("../../../server/engines/registry");
await pm.startPlugins({ port: 4792, machine: "testbox" });
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(50);
  expect(ok()).toBe(true);
};

afterAll(async () => {
  await pm.stopPlugins();
  rmSync(dir, { recursive: true, force: true });
});

describe("engines", () => {
  test("the built-ins come first; a plugin with a built-in's name is never listed", () => {
    const v = engineViews();
    expect(v.map((e) => e.id)).toEqual(["cli", "pool", "oneshot", "omp", "broken", "good"]);
    expect(v.find((e) => e.id === "omp")).toMatchObject({ kind: "builtin", ready: true, ownModel: true });
    expect(v.find((e) => e.id === "good")).toMatchObject({ kind: "plugin", label: "Good", ready: false, on: false, status: "off", ownModel: true });
  });

  test("built-in names run as before: cli and omp as asked, debug on one-shot, anything else on the warm pool", () => {
    expect(pickEngine("cli", false)).toEqual({ id: "cli" });
    expect(pickEngine("omp", true)).toEqual({ id: "omp" });
    expect(pickEngine("oneshot", false)).toEqual({ id: "oneshot" });
    expect(pickEngine("pool", true)).toEqual({ id: "oneshot" });
    expect(pickEngine("pool", false)).toEqual({ id: "pool" });
    expect(pickEngine("sdk", false)).toEqual({ id: "pool" });
  });

  test("an engine plugin that is off, or on but not ready, refuses with the reason", async () => {
    expect(pickEngine("good", false)).toEqual({ status: 409, error: "engine Good is off: turn its plugin on in Settings → Plugins, or pick another engine" });
    await pm.setPlugin("broken", { on: true });
    await until(() => pm.enginePlugin("broken")?.status === "no binary");
    expect(pickEngine("broken", false)).toEqual({ status: 409, error: "engine Broken is not ready (no binary): see Settings → Plugins" });
    expect(engineViews().find((e) => e.id === "broken")).toMatchObject({ on: true, ready: false, status: "no binary" });
  });

  test("a ready engine plugin runs the turn, with its ACP agent; it picks its own model", async () => {
    await pm.setPlugin("good", { on: true });
    await until(() => pm.enginePlugin("good")?.ready === true);
    const p = pickEngine("good", true);
    expect("plugin" in p && p.plugin).toMatchObject({ id: "good", label: "Good", ready: true, cmd: [process.execPath, join(lib, "good", "acp.ts")] });
    expect(ownModelEngine("good")).toBe(true);
    expect(ownModelEngine("pool")).toBe(false);
    // the plugin named "pool" is on too, and still the warm pool runs "pool"
    await pm.setPlugin("pool", { on: true });
    expect(pickEngine("pool", false)).toEqual({ id: "pool" });
  });
});
