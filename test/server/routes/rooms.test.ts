// Rooms and tasks behind the real shell (harness.ts). The rooms module reads its paths through dataDir() at call
// time, so the workspace and rooms written here land in the harness's throwaway PURRBOT_DATA_DIR. No bot turn runs:
// purr.botTurn only notes what it was given.
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { harness } from "./harness";
import { roomRoutes } from "../../../server/routes/rooms";

let h: Awaited<ReturnType<typeof harness>>;
const prompts: string[] = [];
beforeAll(async () => {
  h = await harness((purr) => roomRoutes(purr), { botTurn: async (_ws: string, _bot: unknown, prompt: string) => (prompts.push(prompt), { text: "ok", sessionId: "s1" }) });
  const dir = join(process.env.PURRBOT_DATA_DIR!, "workspaces");
  mkdirSync(dir, { recursive: true });
  const ws = { id: "demo-team", name: "Demo team", kind: "team", source: { type: "fleet", path: "/home/you/Code/demo-app/team.yaml" }, importedAt: "2026-12-11T00:00:00.000Z", teams: [{ name: "demo" }], bots: [{ id: "alpha", name: "Alpha", cwd: "/home/you/Code/alpha-oracle" }] };
  writeFileSync(join(dir, "demo-team.json"), JSON.stringify(ws));
});

test("a room is made, read back whole, and listed as a summary", async () => {
  const made = await h.call("POST", "/api/rooms", { workspace: "demo-team", members: ["alpha", "nobody"], name: " Release room " });
  expect(made.status).toBe(200);
  const room = made.body as { id: string; name: string; members: string[]; messages: unknown[]; busy: null };
  expect(room).toMatchObject({ name: "Release room", workspace: "demo-team", members: ["alpha"], messages: [], sessions: {}, seen: {}, busy: null });
  const got = await h.call("GET", `/api/rooms/${room.id}`);
  expect(got.body).toEqual(made.body);
  const list = await h.call("GET", `/api/rooms?workspace=demo-team`);
  expect(list.status).toBe(200);
  expect(list.body).toEqual([{ ...room, messages: undefined, count: 0, last: null }].map(({ messages, ...r }) => r));
});

test("a room needs a workspace (the handler's 400 stays)", async () => {
  const r = await h.call("POST", "/api/rooms", { members: ["alpha"] });
  expect(r).toMatchObject({ status: 400, body: { error: "no such workspace" } });
});

test("members that are not a list are 422", async () => {
  const r = await h.call("POST", "/api/rooms", { workspace: "demo-team", members: "alpha" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "members" });
});

test("a message whose text is not a string is 422; an empty one stays 400", async () => {
  const room = (await h.call("POST", "/api/rooms", { workspace: "demo-team", members: ["alpha"] })).body as { id: string };
  expect((await h.call("POST", `/api/rooms/${room.id}/messages`, { text: 5 })).status).toBe(422);
  expect(await h.call("POST", `/api/rooms/${room.id}/messages`, { text: "  " })).toMatchObject({ status: 400, body: { error: "empty message" } });
});

test("an unknown room is 404, a bad room id the catch-all 404", async () => {
  expect(await h.call("GET", "/api/rooms/zzzzzzzz")).toMatchObject({ status: 404, body: { error: "no such room" } });
  expect((await h.call("GET", "/api/rooms/a.b")).status).toBe(404);
});

test("a task is made (not run) and its shape kept; stats count it", async () => {
  const made = await h.call("POST", "/api/tasks", { workspace: "demo-team", bot: "Alpha", title: "Write the release notes", detail: "since the last tag", by: "beta", extra: 1 });
  expect(made.status).toBe(200);
  expect(made.body).toMatchObject({ title: "Write the release notes", detail: "since the last tag", bot: "alpha", by: "beta", status: "todo" });
  const id = (made.body as { id: string }).id;
  expect((await h.call("GET", `/api/tasks/${id}`)).body).toEqual(made.body);
  expect((await h.call("GET", "/api/tasks/stats?workspace=demo-team")).body).toEqual({ todo: 1, doing: 0, done: 0, failed: 0 });
  const put = await h.call("PUT", `/api/tasks/${id}`, { status: "done" });
  expect(put).toMatchObject({ status: 200, body: { id, status: "done" } });
});

test("a task status that is not one of the four is 422 (it used to be saved as it was)", async () => {
  const list = (await h.call("GET", "/api/tasks")).body as { id: string }[];
  const r = await h.call("PUT", `/api/tasks/${list[0].id}`, { status: "later" });
  expect(r.status).toBe(422);
  expect(r.body).toMatchObject({ on: "body", property: "status" });
});

test("a task title that is not a string is 422; an empty one stays 400", async () => {
  expect((await h.call("POST", "/api/tasks", { workspace: "demo-team", bot: "alpha", title: 7 })).status).toBe(422);
  expect(await h.call("POST", "/api/tasks", { workspace: "demo-team", bot: "alpha", title: " " })).toMatchObject({ status: 400, body: { error: "a task needs a title" } });
});

test("a broken JSON body stays 400", async () => {
  expect((await h.call("POST", "/api/tasks", "{nope")).status).toBe(400);
});

test("import: lists of the wrong kind are 422, an empty export imports nothing", async () => {
  expect((await h.call("POST", "/api/data/import", { tasks: "all" })).status).toBe(422);
  expect(await h.call("POST", "/api/data/import", {})).toMatchObject({ status: 200, body: { workspaces: 0, rooms: 0, messages: 0, tasks: 0, kept: 0 } });
});

test("export is a download", async () => {
  const r = await h.call("GET", "/api/data/export");
  expect(r.status).toBe(200);
  expect(r.headers.get("content-disposition")).toContain("attachment");
  // the data dir is shared by every route test file of one run: other files may have added workspaces
  expect((r.body as { workspaces: { id: string }[] }).workspaces.map((w) => w.id)).toContain("demo-team");
});

// oc-next's apps (Maus, Grok, Open) know the session of a task or a room by these words alone, to keep it out of the
// bot's own chat (native/Sources/OracleCore/Wire.swift): change them there first
test("the first words a task and a room give their session", async () => {
  prompts.length = 0;
  const task = (await h.call("POST", "/api/tasks", { workspace: "demo-team", bot: "alpha", title: "Write the notes", by: "beta", run: true })).body as { id: string };
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toStartWith(`Task from beta (purrbot task ${task.id}): Write the notes`);
  const room = (await h.call("POST", "/api/rooms", { workspace: "demo-team", members: ["alpha"], name: "Release room" })).body as { id: string };
  expect((await h.call("POST", `/api/rooms/${room.id}/messages`, { text: "@Alpha hello" })).status).toBe(200);
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toStartWith('You are Alpha in the purrbot room "Release room".');
});
