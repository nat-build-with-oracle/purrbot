import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Its own data folder (config.json, plugin-data) and plugin folder, never this machine's. datadir.ts reads
// PURRBOT_DATA_DIR at each use, so this holds even when an earlier test file loaded config.ts.
const dir = mkdtempSync(join(tmpdir(), "purr-plugins-"));
const lib = join(dir, "lib");
process.env.PURRBOT_DATA_DIR = join(dir, "data");
process.env.PURRBOT_PLUGIN_DIRS = lib;
const SDK = join(import.meta.dir, "..", "..", "..", "plugins", "sdk.ts");

// a plugin that says hello, shows what it was given, and answers two buttons
mkdirSync(join(lib, "fake"), { recursive: true });
writeFileSync(
  join(lib, "fake", "plugin.json"),
  JSON.stringify({
    id: "fake",
    name: "Fake",
    entry: "index.ts",
    fields: [{ key: "name", label: "Name" }, { key: "key", label: "Key", type: "pass" }],
    actions: [{ id: "echo", label: "Echo" }, { id: "crash", label: "Crash" }],
  }),
);
writeFileSync(
  join(lib, "fake", "index.ts"),
  `import { definePlugin } from ${JSON.stringify(SDK)};
definePlugin({
  start(ctx) {
    const k = ctx.secret("key");
    ctx.status({ state: "on", summary: "hello " + (ctx.settings.name ?? "nobody"), facts: [{ label: "key", value: k ? k.length + " chars" : "none" }, { label: "machine", value: ctx.machine }] });
    console.log("a plain line");
  },
  actions: {
    echo: () => "echo from " + process.pid,
    crash: () => { setTimeout(() => process.exit(3), 20); return "bye"; },
  },
});
`,
);
// not plugins: a folder without plugin.json, and one whose id breaks the rules
mkdirSync(join(lib, "notes"), { recursive: true });
mkdirSync(join(lib, "bad"), { recursive: true });
writeFileSync(join(lib, "bad", "plugin.json"), JSON.stringify({ id: "Bad Id!", entry: "index.ts" }));
writeFileSync(join(lib, "bad", "index.ts"), "");

// a stand-in for pass: only test/key exists
const bin = join(dir, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "pass"), `#!/bin/sh\n[ "$2" = "test/key" ] && echo "s3cret-value" && exit 0\necho "not in the store" >&2\nexit 1\n`);
chmodSync(join(bin, "pass"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

const pm = await import("../../../server/host/plugin-manager");
const { writeConfig, readConfig } = await import("../../../server/workspaces/config");
await pm.startPlugins({ port: 4791, machine: "testbox" });

const one = () => pm.pluginViews().find((v) => v.id === "fake")!;
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(30);
};

afterAll(async () => {
  await pm.stopPlugins();
  rmSync(dir, { recursive: true, force: true });
});

describe("the plugin library", () => {
  test("finds plugin folders, skips what is not one", () => {
    expect(pm.pluginViews().map((v) => v.id)).toEqual(["fake"]);
    expect(one()).toMatchObject({ name: "Fake", from: "library", on: false, status: { state: "off" } });
    expect(() => pm.readManifest("/x", { id: "Bad Id!" })).toThrow(/lowercase/);
    expect(() => pm.readManifest("/x", { id: "ok", entry: "../../etc/passwd" })).toThrow(/inside/);
  });

  test("on: its own process, its settings and pass value handed over, its status and log shown", async () => {
    await pm.setPlugin("fake", { on: true, settings: { name: "Nat", key: "test/key" } });
    await until(() => one().status.state === "on");
    const v = one();
    expect(v.status).toMatchObject({ state: "on", summary: "hello Nat" });
    expect(v.status.facts).toEqual([{ label: "key", value: "12 chars" }, { label: "machine", value: "testbox" }]);
    expect(v.settings).toEqual({ name: "Nat", key: "test/key" });
    await until(() => one().log.includes("a plain line"));
    expect(one().log).toContain("a plain line");
    // config.json has the entry's name, never the secret
    expect(readFileSync(join(dir, "data", "config.json"), "utf8")).not.toContain("s3cret-value");
  });

  test("a button goes to the plugin and its answer comes back", async () => {
    const r = await pm.pluginAction("fake", "echo");
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/^echo from \d+$/);
    await expect(pm.pluginAction("fake", "nope")).rejects.toThrow(/no action/);
  });

  test("new settings restart it; Settings' own Save leaves the plugins alone", async () => {
    const before = (await pm.pluginAction("fake", "echo")).message;
    await pm.setPlugin("fake", { settings: { name: "Mew", key: "test/key" } });
    await until(() => one().status.summary === "hello Mew");
    expect(one().status.summary).toBe("hello Mew");
    expect((await pm.pluginAction("fake", "echo")).message).not.toBe(before);
    writeConfig({ defaultArgs: "--effort high", plugins: { fake: { on: false } } });
    expect(readConfig().plugins?.fake).toEqual({ on: true, settings: { name: "Mew", key: "test/key" } });
  });

  test("settings are checked against plugin.json", async () => {
    await expect(pm.setPlugin("fake", { settings: { colour: "red" } })).rejects.toThrow(/no setting "colour"/);
    await expect(pm.setPlugin("fake", { settings: { key: "eyJ abc def" } })).rejects.toThrow(/NAME of a pass entry/);
    await expect(pm.setPlugin("nope", { on: true })).rejects.toThrow(/no plugin "nope"/);
  });

  test("a crash shows as an error; off clears it", async () => {
    expect((await pm.pluginAction("fake", "crash")).message).toBe("bye");
    await until(() => one().status.state === "error");
    expect(one().status.error).toMatch(/^stopped \(exit 3\)/);
    await pm.setPlugin("fake", { on: false });
    expect(one().status.state).toBe("off");
    await expect(pm.pluginAction("fake", "echo")).rejects.toThrow(/is off/);
  });

  test("a pass entry that is not there: an error that names the setting", async () => {
    await pm.setPlugin("fake", { on: true, settings: { key: "test/missing" } });
    expect(one().status).toMatchObject({ state: "error", error: 'Key: could not read "test/missing" from pass' });
    await pm.setPlugin("fake", { on: false });
  });

  test("a plugin goes when purrbot goes: its stdin closes and it exits", async () => {
    const p = Bun.spawn([process.execPath, join(lib, "fake", "index.ts")], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...process.env, PURRBOT_PLUGIN_SETTINGS: "{}" } });
    await Bun.sleep(300);
    (p.stdin as import("bun").FileSink).end();
    const code = await Promise.race([p.exited, Bun.sleep(3000).then(() => "still running")]);
    expect(code).toBe(0);
  });
});
