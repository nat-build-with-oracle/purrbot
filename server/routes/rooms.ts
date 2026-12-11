// Rooms (group and one-to-one chats with bots), tasks (a job for one bot), and "your data": all of rooms.ts.
import { Elysia } from "elysia";
import { or, parsers } from "../http/http";
import { createRoom, createTask, dataMap, exportData, getRoom, getTask, importData, listRooms, listTasks, postToRoom, runTask, taskStats, updateRoom, updateTask } from "../workspaces/rooms";
import { getWorkspace } from "../workspaces/workspaces";
import { macros } from "./macros";
import type { Purr } from "../app";

const ID = /^[\w-]+$/;
const json400 = { parse: "strict400" } as const;

export const roomRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/rooms", prefix: "/api" , tags: ["Rooms"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .get("/rooms", ({ query }) => listRooms(query.workspace))
    .post("/rooms", json400, ({ body }) => or(400, () => createRoom(body as never)))
    .get("/rooms/:id", { match: { id: ID } }, ({ params, status }) => getRoom(params.id) ?? status(404, { error: "no such room" }))
    .put("/rooms/:id", { ...json400, match: { id: ID } }, ({ params, body }) => or(400, () => updateRoom(params.id, body as never)))
    // a bot posting with curl names itself (from: its id); the browser posts as "you"
    .post(
      "/rooms/:id/messages",
      { ...json400, match: { id: ID } },
      ({ purr, params, body }) => or(400, () => {
        const b = body as { text?: string; from?: string };
        const room = getRoom(params.id);
        const bot = b.from && room ? (getWorkspace(room.workspace)?.bots ?? []).find((x) => x.id === b.from || x.name === b.from) : undefined;
        return postToRoom(params.id, bot ? { id: bot.id, name: bot.name } : { id: "you", name: "you" }, b.text ?? "", purr.botTurn);
      }),
    )
    .get("/tasks/stats", ({ query }) => taskStats(query.workspace))
    .get("/tasks", ({ query }) => listTasks(query.workspace))
    .post(
      "/tasks",
      json400,
      ({ purr, body }) => or(400, () => {
        const b = body as Parameters<typeof createTask>[0] & { run?: boolean };
        const t = createTask(b);
        return b.run ? runTask(t.id, purr.botTurn) : t;
      }),
    )
    .get("/tasks/:id", { match: { id: ID } }, ({ params, status }) => getTask(params.id) ?? status(404, { error: "no such task" }))
    .put("/tasks/:id", { ...json400, match: { id: ID } }, ({ params, body }) => or(400, () => updateTask(params.id, body as never)))
    .post("/tasks/:id/run", { match: { id: ID } }, ({ purr, params }) => or(400, () => runTask(params.id, purr.botTurn)))
    // your data: what purrbot keeps, where, how big; and all of it (not the transcripts) as one JSON file
    .get("/data", () => dataMap())
    .post("/data/import", json400, ({ body }) => or(400, () => importData(body as never)))
    .get(
      "/data/export",
      () =>
        new Response(JSON.stringify(exportData(), null, 2), {
          headers: { "content-type": "application/json", "content-disposition": `attachment; filename="purrbot-data-${new Date().toISOString().slice(0, 10)}.json"` },
        }),
    );
