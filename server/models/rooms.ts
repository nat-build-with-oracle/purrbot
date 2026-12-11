// Rooms (chats with bots) and tasks (a job for one bot), as server/workspaces/rooms.ts keeps them in the data dir
// (rooms/<id>.json, tasks.json). sdk/types.ts keeps its own copies (RoomMessage, Room, RoomSummary, Task).
import { t, type UnwrapSchema } from "elysia";

export const RoomMessage = t.Object(
  {
    id: t.String({ description: "8 hex characters.", examples: ["a1b2c3d4"] }),
    at: t.Number({ description: "When it was posted (ms since 1970)." }),
    from: t.String({ description: "`you`, or the id of the bot that wrote it.", examples: ["you"] }),
    name: t.String({ examples: ["you"] }),
    text: t.String({ examples: ["@alpha can you look at the failing test?"] }),
    error: t.Optional(t.Boolean({ description: "Only ever true: a bot's failed turn." })),
    on: t.Optional(t.String({ description: "The machine whose bot wrote it." })),
  },
  { description: "One message in a room." },
);
export type RoomMessage = UnwrapSchema<typeof RoomMessage>;

const roomFields = {
  id: t.String({ description: "8 hex characters.", examples: ["a1b2c3d4"] }),
  name: t.String({ examples: ["Alpha, Beta"] }),
  workspace: t.String({ examples: ["demo-team"] }),
  members: t.Array(t.String(), { description: "Bot ids.", examples: [["alpha", "beta"]] }),
  sessions: t.Record(t.String(), t.String(), { description: "Bot id -> its Claude Code session in this room." }),
  seen: t.Record(t.String(), t.Number(), { description: "Bot id -> how many messages it has been sent." }),
  busy: t.Nullable(t.String({ description: "The bot answering now." })),
  createdAt: t.Number({ description: "ms since 1970." }),
};

export const Room = t.Object({ ...roomFields, messages: t.Array(RoomMessage) }, { description: "A chat between you and one or more bots of a workspace." });
export type Room = UnwrapSchema<typeof Room>;

export const RoomSummary = t.Object(
  { ...roomFields, count: t.Number({ description: "How many messages." }), last: t.Nullable(RoomMessage) },
  { description: "A room in the list: no messages, only how many and the last one." },
);
export type RoomSummary = UnwrapSchema<typeof RoomSummary>;

const TaskStatus = t.Union([t.Literal("todo"), t.Literal("doing"), t.Literal("done"), t.Literal("failed")]);

export const Task = t.Object(
  {
    id: t.String({ description: "8 hex characters.", examples: ["e5f6a7b8"] }),
    title: t.String({ description: "At most 200 characters.", examples: ["Write the release notes for demo-app"] }),
    detail: t.String(),
    workspace: t.String({ examples: ["demo-team"] }),
    bot: t.String({ description: "The bot id.", examples: ["alpha"] }),
    by: t.String({ description: "`you`, or the bot / room that made it.", examples: ["you"] }),
    status: TaskStatus,
    createdAt: t.Number(),
    startedAt: t.Optional(t.Number()),
    finishedAt: t.Optional(t.Number()),
    result: t.Optional(t.String({ description: "The bot's report, or the error." })),
    sessionId: t.Optional(t.String({ description: "The session the task ran in." })),
  },
  { description: "A job given to one bot: it runs as one turn in a fresh session." },
);
export type Task = UnwrapSchema<typeof Task>;

export const TaskStats = t.Object(
  { todo: t.Number(), doing: t.Number(), done: t.Number(), failed: t.Number() },
  { description: "How many tasks are in each state." },
);
export type TaskStats = UnwrapSchema<typeof TaskStats>;

export const roomModels = { RoomMessage, Room, RoomSummary, Task, TaskStats };
