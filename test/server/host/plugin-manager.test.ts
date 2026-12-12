import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
// a sign-in plugin: answers calls, with the person each call is for
mkdirSync(join(lib, "signer"), { recursive: true });
writeFileSync(join(lib, "signer", "plugin.json"), JSON.stringify({ id: "signer", name: "Signer", entry: "index.ts", provides: ["signin", "nonsense"], roles: ["admin", "user", "root"] }));
writeFileSync(
  join(lib, "signer", "index.ts"),
  `import { definePlugin } from ${JSON.stringify(SDK)};
definePlugin({
  start(ctx) { ctx.status({ state: "on", summary: "ready" }); },
  calls: {
    whoami: (params, who) => ({ params, who }),
    boom: () => { throw new Error("the provider said no"); },
  },
});
`,
);
// an engine plugin: its process only reports; its ACP agent (acp.ts) is what a turn starts
mkdirSync(join(lib, "engy"), { recursive: true });
writeFileSync(join(lib, "engy", "plugin.json"), JSON.stringify({ id: "engy", name: "Engy", entry: "index.ts", provides: ["engine"], engine: { acp: "acp.ts", note: "a test engine" } }));
writeFileSync(join(lib, "engy", "index.ts"), `import { definePlugin } from ${JSON.stringify(SDK)};\ndefinePlugin({ start(ctx) { ctx.status({ state: "on", summary: "engy 1.0" }); } });\n`);
writeFileSync(join(lib, "engy", "acp.ts"), "");
// a proxy sign-in that ships on, like tailnet logins: no calls, purrbot reads the request itself
mkdirSync(join(lib, "tailnetish"), { recursive: true });
writeFileSync(
  join(lib, "tailnetish", "plugin.json"),
  JSON.stringify({ id: "tailnetish", name: "Tailnetish", entry: "index.ts", provides: ["signin"], defaultOn: true, signin: { kind: "proxy", label: "Tailnet login", provider: "tailnet" } }),
);
writeFileSync(join(lib, "tailnetish", "index.ts"), `import { definePlugin } from ${JSON.stringify(SDK)};\ndefinePlugin({ start(ctx) { ctx.status({ state: "on", summary: "proxy" }); } });\n`);
// a second plugin for the same proxy provider: never a plugin (the first one found is that way in)
cpSync(join(lib, "tailnetish"), join(lib, "tailnetish2"), { recursive: true });
writeFileSync(join(lib, "tailnetish2", "plugin.json"), JSON.stringify({ id: "tailnetish2", provides: ["signin"], signin: { kind: "proxy", provider: "tailnet" } }));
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
const mf = await import("../../../server/host/plugin-manifest");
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
    expect(pm.pluginViews().map((v) => v.id)).toEqual(["engy", "fake", "signer", "tailnetish"]); // not tailnetish2: tailnet is taken
    expect(one()).toMatchObject({ name: "Fake", from: "library", on: false, status: { state: "off" } });
    expect(() => mf.readManifest("/x", { id: "Bad Id!" })).toThrow(/lowercase/);
    expect(() => mf.readManifest("/x", { id: "ok", entry: "../../etc/passwd" })).toThrow(/inside/);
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

  test("plugin.json says what a plugin provides and who may use it: service and admins unless it says more", () => {
    expect(mf.readManifest("/x", { id: "plain" })).toMatchObject({ provides: ["service"], roles: ["admin"] });
    expect(mf.readManifest("/x", { id: "plain" }).signin).toBeUndefined();
    const v = pm.pluginViews().find((x) => x.id === "signer")!;
    expect(v).toMatchObject({ provides: ["signin"], roles: ["admin", "user"], signin: { label: "Sign in with Signer", provider: "signer" } });
  });

  test("a sign-in plugin is a redirect (the default) or a proxy, and a proxy names a provider purrbot checks itself", () => {
    expect(mf.readManifest("/x", { id: "s", provides: ["signin"] }).signin).toEqual({ kind: "redirect", label: "Sign in with s", provider: "s" });
    expect(mf.readManifest("/x", { id: "t", provides: ["signin"], signin: { kind: "proxy", provider: "tailnet" } }).signin).toEqual({ kind: "proxy", label: "Sign in with t", provider: "tailnet" });
    // which header to trust is purrbot's code: a plugin.json cannot make one up
    expect(() => mf.readManifest("/x", { id: "t", provides: ["signin"], signin: { kind: "proxy", provider: "x-user" } })).toThrow(/names a provider purrbot checks itself \(tailnet\), not "x-user"/);
    expect(() => mf.readManifest("/x", { id: "t", provides: ["signin"], signin: { kind: "oauth" } })).toThrow(/"redirect" or "proxy"/);
  });

  test("defaultOn: on until turned off, and only for a plugin that ships with purrbot", () => {
    expect(mf.readManifest("/x", { id: "d", defaultOn: true }).defaultOn).toBe(true);
    expect(mf.readManifest("/x", { id: "d", defaultOn: "yes" }).defaultOn).toBeUndefined();
    expect(pm.pluginOn({ from: "library", defaultOn: true }, undefined)).toBe(true);
    expect(pm.pluginOn({ from: "library", defaultOn: true }, { on: false })).toBe(false);
    expect(pm.pluginOn({ from: "library", defaultOn: true }, { settings: {} })).toBe(true);
    expect(pm.pluginOn({ from: "home", defaultOn: true }, undefined)).toBe(false);
    expect(pm.pluginOn({ from: "home" }, { on: true })).toBe(true);
    expect(pm.pluginOn({ from: "library" }, undefined)).toBe(false);
  });

  test("a proxy sign-in that ships on runs with no config, is never a button, and switches its provider", async () => {
    const v = () => pm.pluginViews().find((x) => x.id === "tailnetish")!;
    await until(() => v().status.state === "on");
    expect(v()).toMatchObject({ on: true, defaultOn: true, signin: { kind: "proxy", provider: "tailnet" }, status: { state: "on" } });
    expect(pm.proxyProvidersOn()).toEqual(["tailnet"]);
    expect(pm.signinButtons().map((b) => b.id)).not.toContain("tailnetish");
    // saving without a switch keeps it on, and leaves the switch unsaid (it is on by default, not by a saved true)
    await pm.setPlugin("tailnetish", { settings: {} });
    await pm.setPlugin("tailnetish", {});
    expect(readConfig().plugins?.tailnetish).toEqual({ settings: {} });
    expect(v().on).toBe(true);
    expect(pm.proxyProvidersOn()).toEqual(["tailnet"]);
    await pm.setPlugin("tailnetish", { on: false });
    expect(v()).toMatchObject({ on: false, status: { state: "off" } });
    expect(pm.proxyProvidersOn()).toEqual([]);
    await pm.setPlugin("tailnetish", { on: true });
    expect(pm.proxyProvidersOn()).toEqual(["tailnet"]);
  });

  test("a call carries the person it is for, never their user record, and its answer comes back", async () => {
    await pm.setPlugin("signer", { on: true });
    await until(() => pm.pluginViews().find((x) => x.id === "signer")!.status.state === "on");
    expect(pm.signinButtons()).toEqual([{ id: "signer", label: "Sign in with Signer", provider: "signer" }]);
    const who = pm.pluginWho({ id: "u_1", login: "mai", name: "Mai", role: "user", how: "session", user: { password: "hash" } } as never);
    expect(who).toEqual({ id: "u_1", login: "mai", name: "Mai", role: "user", how: "session" });
    expect(await pm.callPlugin("signer", "whoami", { x: 1 }, who)).toEqual({ params: { x: 1 }, who });
    expect(await pm.callPlugin("signer", "whoami", {}, null)).toEqual({ params: {}, who: null });
    await expect(pm.callPlugin("signer", "nope", {}, null)).rejects.toThrow(/no method "nope"/);
    await expect(pm.callPlugin("signer", "boom", {}, null)).rejects.toThrow("the provider said no");
    await pm.setPlugin("signer", { on: false });
    expect(pm.signinButtons()).toEqual([]);
    await expect(pm.callPlugin("signer", "whoami", {}, null)).rejects.toThrow(/is off/);
  });

  test("an engine plugin names its ACP agent: a script inside its folder, or a command", () => {
    expect(() => mf.readManifest("/x", { id: "e", provides: ["engine"] })).toThrow(/an engine needs engine.acp/);
    expect(() => mf.readManifest("/x", { id: "e", provides: ["engine"], engine: { acp: "../../bin/sh" } })).toThrow(/inside the plugin's folder/);
    expect(() => mf.readManifest("/x", { id: "e", provides: ["engine"], engine: { acp: [] } })).toThrow(/an engine needs engine.acp/);
    expect(mf.readManifest("/x", { id: "e", name: "E", provides: ["engine"], engine: { acp: "acp.ts" } }).engine).toEqual({ label: "E", script: "acp.ts", ownModel: true });
    expect(mf.readManifest("/x", { id: "e", provides: ["engine"], engine: { acp: ["agent", "--acp"], label: "Agent", ownModel: false } }).engine).toEqual({ label: "Agent", command: ["agent", "--acp"], ownModel: false });
    // an engine block on a plugin that does not provide engine is ignored
    expect(mf.readManifest("/x", { id: "e", engine: { acp: "acp.ts" } }).engine).toBeUndefined();
  });

  test("a running engine plugin: its ACP agent's command and only the plugin's own variables", async () => {
    expect(pm.engineLibrary().map((p) => p.id)).toEqual(["engy"]);
    expect(pm.enginePlugins()).toEqual([]);
    await pm.setPlugin("engy", { on: true, settings: {} });
    await until(() => pm.enginePlugin("engy")?.ready === true);
    const e = pm.enginePlugin("engy")!;
    expect(e).toMatchObject({ id: "engy", label: "Engy", ready: true, ownModel: true, note: "a test engine", status: "engy 1.0" });
    expect(e.cmd).toEqual([process.execPath, join(lib, "engy", "acp.ts")]);
    expect(Object.keys(e.env).sort()).toEqual(["PURRBOT_PLUGIN_DATA", "PURRBOT_PLUGIN_ID", "PURRBOT_PLUGIN_SETTINGS"]);
    expect(pm.pluginViews().find((x) => x.id === "engy")).toMatchObject({ provides: ["engine"], engine: { label: "Engy", script: "acp.ts", ownModel: true } });
    await pm.setPlugin("engy", { on: false });
    expect(pm.enginePlugin("engy")).toBeUndefined();
  });

  test("a plugin goes when purrbot goes: its stdin closes and it exits", async () => {
    const p = Bun.spawn([process.execPath, join(lib, "fake", "index.ts")], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...process.env, PURRBOT_PLUGIN_SETTINGS: "{}" } });
    await Bun.sleep(300);
    (p.stdin as import("bun").FileSink).end();
    const code = await Promise.race([p.exited, Bun.sleep(3000).then(() => "still running")]);
    expect(code).toBe(0);
  });
});
