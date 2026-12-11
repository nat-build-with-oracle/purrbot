// Rooms (group and one-to-one chats with bots), tasks (a job for one bot), and "your data": all of rooms.ts.
import { Elysia, t } from "elysia";
import { or, parsers } from "../http/http";
import { createRoom, createTask, dataMap, exportData, getRoom, getTask, importData, listRooms, listTasks, postToRoom, runTask, taskStats, updateRoom, updateTask } from "../workspaces/rooms";
import { getWorkspace } from "../workspaces/workspaces";
import { commonModels } from "../models/common";
import { roomModels, Task } from "../models/rooms";
import { macros } from "./macros";
import type { Purr } from "../app";

const ID = /^[\w-]+$/;
const json400 = { parse: "strict400" } as const;
const roomId = { match: { id: ID }, params: t.Object({ id: t.String({ description: "The room id.", examples: ["a1b2c3d4"] }) }) };
const taskId = { match: { id: ID }, params: t.Object({ id: t.String({ description: "The task id.", examples: ["e5f6a7b8"] }) }) };
const byWorkspace = t.Object({ workspace: t.Optional(t.String({ description: "Only this workspace's; none = every workspace.", examples: ["demo-team"] })) });

const DataMapEntry = t.Object({
  what: t.String({ examples: ["Tasks"] }),
  path: t.String({ examples: ["/home/you/.config/purrbot/tasks.json"] }),
  files: t.Number(),
  bytes: t.Number(),
});

export const roomRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/rooms", prefix: "/api", tags: ["Rooms"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .model({ ...commonModels, ...roomModels })
    .get("/rooms", {
      query: byWorkspace,
      response: { 200: t.Array(roomModels.RoomSummary) },
      detail: { summary: "List rooms", description: "Every room (or one workspace's), newest activity first, each with its message count and last message instead of the messages." },
    }, ({ query }) => listRooms(query.workspace))
    .post("/rooms", {
      ...json400,
      body: t.Object({
        workspace: t.Optional(t.String({ description: "The workspace id (required: 400 without it).", examples: ["demo-team"] })),
        members: t.Optional(t.Array(t.String(), { description: "Bot ids of that workspace; others are dropped. At least one.", examples: [["alpha", "beta"]] })),
        name: t.Optional(t.String({ description: "Default: the members' names joined.", examples: ["Release room"] })),
      }),
      response: { 200: "Room", 400: "ErrorBody" },
      detail: { summary: "Make a room", description: "A new, empty room with some bots of a workspace. The web's New room and `purrbot room new` call it." },
    }, ({ body }) => or(400, () => createRoom(body)))
    .get("/rooms/:id", {
      ...roomId,
      response: { 200: "Room", 404: "ErrorBody" },
      detail: { summary: "Get a room", description: "One room with every message. The room page polls it while the bots answer." },
    }, ({ params, status }) => getRoom(params.id) ?? status(404, { error: "no such room" }))
    .put("/rooms/:id", {
      ...json400,
      ...roomId,
      body: t.Object({
        name: t.Optional(t.String({ description: "A new name; empty keeps the old one." })),
        members: t.Optional(t.Array(t.String(), { description: "The new members (bot ids of the room's workspace); an empty pick keeps the old ones." })),
      }),
      response: { 200: "Room", 400: "ErrorBody" },
      detail: { summary: "Rename a room or change its members", description: "Changes the room's name and members; messages and sessions stay." },
    }, ({ params, body }) => or(400, () => updateRoom(params.id, body)))
    // a bot posting with curl names itself (from: its id); the browser posts as "you"
    .post("/rooms/:id/messages", {
      ...json400,
      ...roomId,
      body: t.Object({
        text: t.Optional(t.String({ description: "The message (an empty one is a 400).", examples: ["@alpha can you look at the failing test?"] })),
        from: t.Optional(t.String({ description: "A bot of the room's workspace posting itself (its id or name); else the message is from `you`.", examples: ["beta"] })),
      }),
      response: { 200: "RoomMessage", 400: "ErrorBody" },
      detail: {
        summary: "Post in a room",
        description: "Adds a message and starts the bots' turns in the background (the @mentioned ones, else every member): poll GET /api/rooms/:id for their answers. Bots post here with curl too.",
      },
    }, ({ purr, params, body }) => or(400, () => {
      const room = getRoom(params.id);
      const bot = body.from && room ? (getWorkspace(room.workspace)?.bots ?? []).find((x) => x.id === body.from || x.name === body.from) : undefined;
      return postToRoom(params.id, bot ? { id: bot.id, name: bot.name } : { id: "you", name: "you" }, body.text ?? "", purr.botTurn);
    }))
    .get("/tasks/stats", {
      query: byWorkspace,
      response: { 200: "TaskStats" },
      detail: { summary: "Count tasks by state", description: "How many tasks are todo, doing, done and failed, for every workspace or one." },
    }, ({ query }) => taskStats(query.workspace))
    .get("/tasks", {
      query: byWorkspace,
      response: { 200: t.Array(Task) },
      detail: { summary: "List tasks", description: "Every task (or one workspace's), newest first." },
    }, ({ query }) => listTasks(query.workspace))
    .post("/tasks", {
      ...json400,
      body: t.Object({
        workspace: t.Optional(t.String({ description: "The workspace id (required: 400 without it).", examples: ["demo-team"] })),
        bot: t.Optional(t.String({ description: "The bot's id or name (required: 400 without it).", examples: ["alpha"] })),
        title: t.Optional(t.String({ description: "Required (400 when empty); cut at 200 characters.", examples: ["Write the release notes for demo-app"] })),
        detail: t.Optional(t.String({ examples: ["From the commits since the last tag."] })),
        by: t.Optional(t.String({ description: "Who gives it: default `you`, or a bot's name.", examples: ["beta"] })),
        // bots write this body with curl from a prompt: any truthy value runs it, as before the schema
        run: t.Optional(t.Union([t.Boolean(), t.String(), t.Number()], { description: "Truthy: run it right away (the answer is then already `doing`).", examples: [true] })),
      }),
      response: { 200: "Task", 400: "ErrorBody" },
      detail: {
        summary: "Give a bot a task",
        description: "Saves a task for one bot of a workspace; with run it starts at once as one turn in a fresh session. The web's Tasks page, `purrbot task` and bots (with curl) call it.",
      },
    }, ({ purr, body }) => or(400, () => {
      const task = createTask(body);
      return body.run ? runTask(task.id, purr.botTurn) : task;
    }))
    .get("/tasks/:id", {
      ...taskId,
      response: { 200: "Task", 404: "ErrorBody" },
      detail: { summary: "Get a task", description: "One task, with its result once it is done." },
    }, ({ params, status }) => getTask(params.id) ?? status(404, { error: "no such task" }))
    .put("/tasks/:id", {
      ...json400,
      ...taskId,
      body: t.Object({
        title: t.Optional(t.String({ description: "Empty keeps the old title." })),
        detail: t.Optional(t.String()),
        bot: t.Optional(t.String({ description: "Give it to another bot of the workspace (its id).", examples: ["beta"] })),
        status: t.Optional(t.Union([t.Literal("todo"), t.Literal("doing"), t.Literal("done"), t.Literal("failed")], { description: "`doing` is ignored: only a run sets it.", examples: ["todo"] })),
      }),
      // null only when the task went away between the check and the write
      response: { 200: t.Nullable(Task), 400: "ErrorBody" },
      detail: { summary: "Change a task", description: "Edits a task that is not running: title, detail, bot, or its state (e.g. back to todo)." },
    }, ({ params, body }) => or(400, () => updateTask(params.id, body)))
    .post("/tasks/:id/run", {
      ...taskId,
      response: { 200: "Task", 400: "ErrorBody" },
      detail: { summary: "Run a task", description: "Starts the task's bot on it in the background; the answer is the task, now `doing`. 400 when it is already running or its bot is gone." },
    }, ({ purr, params }) => or(400, () => runTask(params.id, purr.botTurn)))
    // your data: what purrbot keeps, where, how big; and all of it (not the transcripts) as one JSON file
    .get("/data", {
      response: { 200: t.Array(DataMapEntry) },
      detail: { summary: "Show what purrbot keeps", description: "Where purrbot keeps workspaces, rooms, tasks, settings and the Claude Code transcripts, and how big each is." },
    }, () => dataMap())
    .post("/data/import", {
      ...json400,
      body: t.Object(
        {
          workspaces: t.Optional(t.Array(t.Unknown(), { description: "Workspaces as GET /api/data/export wrote them." })),
          rooms: t.Optional(t.Array(t.Unknown())),
          tasks: t.Optional(t.Array(t.Unknown())),
        },
        { description: "An export file (GET /api/data/export), as it is." },
      ),
      response: {
        200: t.Object({ workspaces: t.Number(), rooms: t.Number(), messages: t.Number(), tasks: t.Number(), kept: t.Number({ description: "Items already here, left as they are." }) }),
        400: "ErrorBody",
      },
      detail: {
        summary: "Bring back an export",
        description: "Adds what is missing from an export file (this machine's or another's): workspaces, rooms, messages of a room both have, tasks. Nothing here is overwritten or deleted.",
      },
    }, ({ body }) => or(400, () => importData(body)))
    // a download: a Response for its content-disposition header (not a plain value)
    .get("/data/export", {
      detail: { summary: "Download all purrbot data", description: "Workspaces, bots, rooms and tasks as one JSON file (an attachment). Conversations stay in Claude Code's transcripts; keys stay in pass." },
    }, () =>
      new Response(JSON.stringify(exportData(), null, 2), {
        headers: { "content-type": "application/json", "content-disposition": `attachment; filename="purrbot-data-${new Date().toISOString().slice(0, 10)}.json"` },
      }),
    );
