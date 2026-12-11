// Config routes (server/routes/config.ts) behind the real shell: schemas, 422s and answer shapes. Every write goes to
// this file's own temp data folder (config.ts and prefs.ts find their files through datadir.ts at each call), and the
// test checks that before the first write. Nothing spawns Claude Code: purr.models is a fake.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "./harness";

let h: { call: (method: string, path: string, body?: unknown) => ReturnType<Awaited<ReturnType<typeof harness>>["call"]> };
let dir = "";
const calls: string[] = [];
const MODELS = [{ value: "opus", displayName: "Opus", description: "the big one" }];

beforeAll(async () => {
  const { configRoutes } = await import("../../../server/routes/config");
  const base = await harness((purr) => configRoutes(purr), {
    configChanged: () => calls.push("configChanged"),
    settleSkipped: () => calls.push("settleSkipped"),
    models: async (_cwd: string, auth: string) => {
      if (auth === "folder") throw new Error("Claude Code did not answer the model list in 20 s");
      return MODELS;
    },
  });
  // a data folder of this file's own (the harness's is shared by every route test), with its own pair token
  dir = mkdtempSync(join(tmpdir(), "purr-config-routes-"));
  process.env.PURRBOT_DATA_DIR = dir;
  delete process.env.PURRBOT_PREFS;
  process.env.PASSWORD_STORE_DIR = join(dir, "no-pass"); // tokenNames() finds none, never this machine's store
  const { pairToken } = await import("../../../server/http/pair");
  const auth = { authorization: `Bearer ${pairToken()}` };
  h = { call: (method, path, body) => base.call(method, path, body, auth) };
});

// the guard before any write: the files these routes write are in this test's folder, never ~/.config/purrbot
const assertThrowaway = async () => {
  const { configFile } = await import("../../../server/workspaces/config");
  expect(process.env.PURRBOT_DATA_DIR).toBe(dir);
  expect(configFile().startsWith(dir)).toBe(true);
  expect(configFile().startsWith(join(homedir(), ".config"))).toBe(false);
  expect(process.env.PURRBOT_PREFS).toBeUndefined();
};

test("GET /api/config with no file is {}", async () => {
  const r = await h.call("GET", "/api/config");
  expect(r.status).toBe(200);
  expect(r.body).toEqual({});
});

test("PUT /api/config with a malformed body is 422 and writes nothing", async () => {
  const r = await h.call("PUT", "/api/config", { orphanSeconds: "sixty" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "orphanSeconds" });
  expect((r.body as { error: string }).error).toStartWith("body.orphanSeconds");
  expect(existsSync(join(dir, "config.json"))).toBe(false);
});

test("PUT /api/config with a broken body is still 400", async () => {
  const r = await h.call("PUT", "/api/config", "{not json");
  expect(r.status).toBe(400);
  expect(r.body).toHaveProperty("error");
});

test("PUT /api/config saves the known fields, drops bad providers, answers the Config", async () => {
  await assertThrowaway();
  const r = await h.call("PUT", "/api/config", {
    defaultModel: " opus ",
    engine: "pool",
    orphanSeconds: null, // a cleared number box
    junk: "not a setting",
    providers: [
      { id: "zai", name: "Z.ai GLM", baseUrl: "https://api.example.com/anthropic", keyRef: "zai/api-key", models: { default: "glm-5.4" } },
      { id: "", name: "", baseUrl: "", keyRef: "" }, // a half-filled row
    ],
  });
  expect(r.status).toBe(200);
  expect(r.body).toEqual({
    defaultModel: "opus",
    engine: "pool",
    providers: [{ id: "zai", name: "Z.ai GLM", baseUrl: "https://api.example.com/anthropic", keyRef: "zai/api-key", models: { default: "glm-5.4" } }],
  });
  expect(calls).toContain("configChanged");
  expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).defaultModel).toBe("opus");
  expect((await h.call("GET", "/api/config")).body).toEqual(r.body);
});

test("PUT /api/config with a claudePath that is not a file is 400", async () => {
  const r = await h.call("PUT", "/api/config", { claudePath: "/home/you/no/such/claude" });
  expect(r.status).toBe(400);
  expect((r.body as { error: string }).error).toContain("no such file");
});

test("PUT /api/prefs with a malformed body is 422", async () => {
  const r = await h.call("PUT", "/api/prefs", { pinnedSessions: "11111111-2222-3333-4444-555555555555" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "pinnedSessions" });
});

test("PUT /api/prefs merges, keeps every declared field (bots, perm) and answers Prefs", async () => {
  await assertThrowaway();
  const first = await h.call("PUT", "/api/prefs", { pinnedFolders: ["/home/you/Code/demo-app"], bots: { alpha: { icon: "icons/alpha.png" } } });
  expect(first.status).toBe(200);
  const r = await h.call("PUT", "/api/prefs", { perm: { "/home/you/Code/demo-app": "acceptEdits" } });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({
    pinnedFolders: ["/home/you/Code/demo-app"],
    bots: { alpha: { icon: "icons/alpha.png" } },
    perm: { "/home/you/Code/demo-app": "acceptEdits" },
    pinnedSessions: [],
    auth: {},
  });
  expect(calls).toContain("settleSkipped");
  expect((await h.call("GET", "/api/prefs")).body).toEqual(r.body);
});

test("POST /api/reset: malformed is 422, an empty folder moves nothing", async () => {
  const bad = await h.call("POST", "/api/reset", { workspaces: "yes" });
  expect(bad.status).toBe(422);
  expect(bad.body).toMatchObject({ on: "body", property: "workspaces" });
  await assertThrowaway();
  const r = await h.call("POST", "/api/reset", { workspaces: true });
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ backup: null, moved: [] });
});

test("GET /api/auth with no folder answers AuthOptions", async () => {
  const r = await h.call("GET", "/api/auth");
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({
    tokens: [],
    providers: [{ id: "zai", name: "Z.ai GLM", host: "api.example.com" }],
    folder: { status: "none", token: null, hasClaudeAuth: false },
    server: {},
  });
});

test("GET /api/models answers ModelOption[], 502 when Claude Code does not answer", async () => {
  const r = await h.call("GET", "/api/models?cwd=/home/you/Code/demo-app&auth=server");
  expect(r.status).toBe(200);
  expect(r.body).toEqual(MODELS);
  const no = await h.call("GET", "/api/models?cwd=/home/you/Code/demo-app&auth=folder");
  expect(no.status).toBe(502);
  expect(no.body).toEqual({ error: "Claude Code did not answer the model list in 20 s" });
});
