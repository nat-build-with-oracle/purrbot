// Rooms and tasks (Nat 2026-12-02: "สร้างแชททั้งแบบเดี่ยวแบบกลุ่มให้มันมาคุยงานกัน มีระบบ Task ไว้ให้โยนให้บอทไปทำงาน").
//
// Room: a chat between you and one or more bots of a workspace. Each bot keeps its own Claude Code session per room
// (so it remembers the room), and on its turn it is sent everything said since its last turn. Who answers:
//   - the bots @mentioned in the message, else every member in order
//   - a bot that @mentions another member hands the word to it (a chain, at most HANDOFFS long)
// Task: a job given to one bot. It runs as one turn in a fresh session; the result and the session are kept.
// Bots can make rooms' messages and tasks themselves: every turn has PURRBOT_URL in its env (curl $PURRBOT_URL/api/tasks).
//
// Everything is plain JSON under ~/.config/purrbot (rooms/<id>.json, tasks.json): your data, readable and portable.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { emit } from "../core/bus";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { dataDir } from "../core/datadir";
import { getWorkspace, type WsBot } from "./workspaces";

const roomsDir = () => dataDir("rooms");
const tasksFile = () => dataDir("tasks.json");
const HANDOFFS = 6; // bot-to-bot hand-offs after one message of yours
const CONTEXT_MAX = 12000; // characters of room history sent in one turn

export type RoomMsg = { id: string; at: number; from: string; name: string; text: string; error?: boolean; on?: string }; // on: the machine whose bot wrote it
const HERE = (process.env.PURRBOT_MACHINE || hostname().split(".")[0]).toLowerCase();
export type Room = {
  id: string;
  name: string;
  workspace: string;
  members: string[]; // bot ids
  messages: RoomMsg[];
  sessions: Record<string, string>; // bot id -> its Claude Code session in this room
  seen: Record<string, number>; // bot id -> how many messages it has been sent
  busy: string | null; // bot id answering now
  createdAt: number;
};
export type Task = {
  id: string;
  title: string;
  detail: string;
  workspace: string;
  bot: string;
  by: string; // "you", or the bot / room that made it
  status: "todo" | "doing" | "done" | "failed";
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  result?: string;
  sessionId?: string;
};

// how a bot takes one turn: given by the server (local /api/turn, or the bot's machine's purrbot)
export type BotTurn = (ws: string, bot: WsBot, prompt: string, sessionId?: string) => Promise<{ text: string; sessionId?: string }>;

const id = () => crypto.randomUUID().slice(0, 8);
const save = (file: string, data: unknown) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(data, null, 2));
  renameSync(file + ".tmp", file);
  // the pages that show rooms and tasks fetch again (core/bus.ts)
  emit(file === tasksFile() ? { type: "tasks.changed" } : { type: "rooms.changed", room: (data as { id?: string })?.id });
};
const roomFile = (rid: string) => join(roomsDir(), `${rid.replace(/[^\w-]/g, "")}.json`);
const botsOf = (ws: string) => getWorkspace(ws)?.bots ?? [];

// ── rooms ──
export function listRooms(ws?: string) {
  if (!existsSync(roomsDir())) return [];
  return readdirSync(roomsDir())
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(roomsDir(), f), "utf8")) as Room;
      } catch {
        return null;
      }
    })
    .filter((r): r is Room => Boolean(r) && (!ws || r!.workspace === ws))
    .map(({ messages, ...r }) => ({ ...r, count: messages.length, last: messages.at(-1) ?? null }))
    .sort((a, b) => (b.last?.at ?? b.createdAt) - (a.last?.at ?? a.createdAt));
}
export function getRoom(rid: string): Room | null {
  try {
    return JSON.parse(readFileSync(roomFile(rid), "utf8")) as Room;
  } catch {
    return null;
  }
}
export function createRoom(b: { name?: string; workspace?: string; members?: string[] }) {
  const ws = b.workspace ? getWorkspace(b.workspace) : null;
  if (!ws) throw new Error("no such workspace");
  const members = [...new Set(b.members ?? [])].filter((m) => ws.bots.some((x) => x.id === m));
  if (!members.length) throw new Error("pick at least one bot of this workspace");
  const names = members.map((m) => ws.bots.find((x) => x.id === m)!.name);
  const room: Room = { id: id(), name: (b.name ?? "").trim() || names.join(", "), workspace: ws.id, members, messages: [], sessions: {}, seen: {}, busy: null, createdAt: Date.now() };
  save(roomFile(room.id), room);
  return room;
}
export function updateRoom(rid: string, patch: { name?: string; members?: string[] }) {
  const r = getRoom(rid);
  if (!r) throw new Error("no such room");
  if (patch.name?.trim()) r.name = patch.name.trim();
  if (patch.members) {
    const bots = botsOf(r.workspace);
    const m = [...new Set(patch.members)].filter((x) => bots.some((b) => b.id === x));
    if (m.length) r.members = m;
  }
  save(roomFile(r.id), r);
  return r;
}

// @name, @id or @alias of a member, in the order they appear
export function mentions(text: string, bots: WsBot[]): string[] {
  const out: { at: number; id: string }[] = [];
  const low = text.toLowerCase();
  for (const b of bots)
    for (const n of [b.id, b.name, ...(b.aliases ?? [])]) {
      if (!n) continue;
      const at = low.indexOf("@" + n.toLowerCase());
      if (at >= 0) {
        out.push({ at, id: b.id });
        break;
      }
    }
  return [...new Set(out.sort((a, b) => a.at - b.at).map((x) => x.id))];
}

const chains = new Map<string, string[]>(); // room -> the bots still to answer (a chain is running)
export function postToRoom(rid: string, from: { id: string; name: string }, text: string, turn: BotTurn) {
  const r = getRoom(rid);
  if (!r) throw new Error("no such room");
  if (!text.trim()) throw new Error("empty message");
  const msg: RoomMsg = { id: id(), at: Date.now(), from: from.id, name: from.name, text: text.trim() };
  r.messages.push(msg);
  save(roomFile(r.id), r);
  const bots = botsOf(r.workspace).filter((b) => r.members.includes(b.id));
  // a message from a member bot (it posted with curl) hands the word on by its mentions only
  const named = mentions(msg.text, bots).filter((m) => m !== from.id);
  const queue = named.length ? named : from.id === "you" ? r.members.slice() : [];
  const going = chains.get(r.id);
  if (going) for (const q of queue) !going.includes(q) && going.push(q);
  else if (queue.length) void runChain(r.id, queue, turn);
  return msg;
}

function roomPrompt(r: Room, bot: WsBot, bots: WsBot[]) {
  const first = !r.sessions[bot.id];
  // a bot with no session here (new member, or a room imported from another machine) gets the whole room, its own
  // earlier answers included; later turns get only what others said since its last turn
  // its own answers are skipped, except ones its twin wrote on another machine (a room used on two machines)
  const fresh = r.messages.slice(r.seen[bot.id] ?? 0).filter((m) => first || m.from !== bot.id || (m.on ?? HERE) !== HERE);
  let lines = fresh.map((m) => `[${m.name}]: ${m.text}`).join("\n\n");
  if (lines.length > CONTEXT_MAX) lines = "…" + lines.slice(-CONTEXT_MAX);
  const others = bots.filter((b) => b.id !== bot.id).map((b) => `@${b.name}${b.title ? ` (${b.title})` : ""}`);
  const intro = first
    ? `You are ${bot.name} in the purrbot room "${r.name}". People in the room: you (${bot.name}), the human (named "you")${others.length ? `, ${others.join(", ")}` : ""}.\n` +
      `Answer as ${bot.name}, short and to the point, in the language of the room. To hand work to another bot, write its @name in your answer and say what you want from it. ` +
      `To give a bot a task that runs on its own, POST to $PURRBOT_URL/api/tasks with JSON {"workspace":"${r.workspace}","bot":"<bot id>","title":"...","detail":"...","by":"${bot.name}","run":true}. ` +
      `Bot ids: ${bots.map((b) => `${b.name}=${b.id}`).join(", ")}.\n\n`
    : "";
  return `${intro}${first && fresh.length > 1 ? "The room so far" : "New in the room since your last turn"}:\n\n${lines}`;
}

async function runChain(rid: string, queue: string[], turn: BotTurn) {
  chains.set(rid, queue);
  let handoffs = 0;
  try {
    while (queue.length) {
      const who = queue.shift()!;
      const r = getRoom(rid);
      if (!r || !r.members.includes(who)) continue;
      const bots = botsOf(r.workspace).filter((b) => r.members.includes(b.id));
      const bot = bots.find((b) => b.id === who);
      if (!bot) continue;
      r.busy = who;
      save(roomFile(r.id), r);
      const prompt = roomPrompt(r, bot, bots);
      const seenUpTo = r.messages.length;
      let reply: RoomMsg;
      try {
        const out = await turn(r.workspace, bot, prompt, r.sessions[who]);
        reply = { id: id(), at: Date.now(), from: who, name: bot.name, text: out.text || "(no answer)", on: HERE };
        const now = getRoom(rid)!;
        if (out.sessionId) now.sessions[who] = out.sessionId;
        Object.assign(r, { sessions: now.sessions, messages: now.messages });
      } catch (e) {
        reply = { id: id(), at: Date.now(), from: who, name: bot.name, text: `could not answer: ${(e as Error).message}`, error: true };
        r.messages = getRoom(rid)!.messages;
      }
      r.messages.push(reply);
      r.seen[who] = seenUpTo; // what it was sent; anything posted during its turn goes in the next one
      r.busy = null;
      save(roomFile(r.id), r);
      if (!reply.error && handoffs < HANDOFFS)
        for (const m of mentions(reply.text, bots)) if (m !== who && !queue.includes(m)) (queue.push(m), handoffs++);
    }
  } finally {
    chains.delete(rid);
    const r = getRoom(rid);
    if (r?.busy) ((r.busy = null), save(roomFile(r.id), r));
  }
}

// ── tasks ──
const readTasks = (): Task[] => {
  try {
    return JSON.parse(readFileSync(tasksFile(), "utf8")) as Task[];
  } catch {
    return [];
  }
};
const writeTasks = (t: Task[]) => save(tasksFile(), t);
const patchTask = (tid: string, p: Partial<Task>) => {
  const all = readTasks();
  const t = all.find((x) => x.id === tid);
  if (t) Object.assign(t, p), writeTasks(all);
  return t ?? null;
};
export const listTasks = (ws?: string) => readTasks().filter((t) => !ws || t.workspace === ws).sort((a, b) => b.createdAt - a.createdAt);
export function taskStats(ws?: string): Record<Task["status"], number> {
  const n = { todo: 0, doing: 0, done: 0, failed: 0 };
  for (const t of listTasks(ws)) n[t.status]++;
  return n;
}
export const getTask = (tid: string) => readTasks().find((t) => t.id === tid) ?? null;
export function createTask(b: { title?: string; detail?: string; workspace?: string; bot?: string; by?: string }) {
  const ws = b.workspace ? getWorkspace(b.workspace) : null;
  if (!ws) throw new Error("no such workspace");
  const bot = ws.bots.find((x) => x.id === b.bot || x.name === b.bot);
  if (!bot) throw new Error("no such bot in this workspace");
  if (!b.title?.trim()) throw new Error("a task needs a title");
  const t: Task = { id: id(), title: b.title.trim().slice(0, 200), detail: (b.detail ?? "").trim(), workspace: ws.id, bot: bot.id, by: (b.by ?? "you").slice(0, 60), status: "todo", createdAt: Date.now() };
  writeTasks([...readTasks(), t]);
  return t;
}
export function updateTask(tid: string, p: { title?: string; detail?: string; bot?: string; status?: Task["status"] }) {
  const t = getTask(tid);
  if (!t) throw new Error("no such task");
  if (t.status === "doing") throw new Error("the task is running");
  const bot = p.bot ? getWorkspace(t.workspace)?.bots.find((b) => b.id === p.bot) : undefined;
  return patchTask(tid, { ...(p.title?.trim() ? { title: p.title.trim() } : {}), ...(p.detail !== undefined ? { detail: p.detail } : {}), ...(bot ? { bot: bot.id } : {}), ...(p.status && p.status !== "doing" ? { status: p.status } : {}) });
}
export function runTask(tid: string, turn: BotTurn) {
  const t = getTask(tid);
  if (!t) throw new Error("no such task");
  if (t.status === "doing") throw new Error("already running");
  const bot = getWorkspace(t.workspace)?.bots.find((b) => b.id === t.bot);
  if (!bot) throw new Error("the bot of this task is gone");
  patchTask(tid, { status: "doing", startedAt: Date.now(), finishedAt: undefined, result: undefined });
  const prompt =
    `Task from ${t.by} (purrbot task ${t.id}): ${t.title}\n\n${t.detail || "(no more detail)"}\n\n` +
    `Do the task. When done, end with a short report: what you did, what came out (files, links, numbers), and anything left open.`;
  void turn(t.workspace, bot, prompt)
    .then((o) => patchTask(tid, { status: "done", finishedAt: Date.now(), result: o.text || "(no answer)", sessionId: o.sessionId }))
    .catch((e) => patchTask(tid, { status: "failed", finishedAt: Date.now(), result: (e as Error).message }));
  return getTask(tid)!;
}
// a server restart ends running turns: mark them, so they can be run again
export function settleTasks() {
  const all = readTasks();
  let n = 0;
  for (const t of all) if (t.status === "doing") ((t.status = "failed"), (t.result = "purrbot restarted while this ran"), (t.finishedAt = Date.now()), n++);
  if (n) writeTasks(all);
  for (const r of listRooms()) if (r.busy) updateRoomBusy(r.id);
}
function updateRoomBusy(rid: string) {
  const r = getRoom(rid);
  if (r) ((r.busy = null), save(roomFile(r.id), r));
}

// ── your data: what purrbot keeps and where (Nat: "การเป็นเจ้าของข้อมูลเองของทั้งระบบ") ──
export function dataMap() {
  const size = (p: string): number => {
    try {
      return statSync(p).size;
    } catch {
      return 0;
    }
  };
  const dirSize = (d: string): { files: number; bytes: number } => {
    if (!existsSync(d)) return { files: 0, bytes: 0 };
    let files = 0, bytes = 0;
    for (const f of readdirSync(d, { recursive: true }) as string[]) {
      const p = join(d, f);
      try {
        const s = statSync(p);
        if (s.isFile()) (files++, (bytes += s.size));
      } catch {}
    }
    return { files, bytes };
  };
  const projects = join(homedir(), ".claude", "projects");
  return [
    { what: "Workspaces and bots", path: dataDir("workspaces"), ...dirSize(dataDir("workspaces")) },
    { what: "Rooms (group and one-to-one chats)", path: roomsDir(), ...dirSize(roomsDir()) },
    { what: "Tasks", path: tasksFile(), files: existsSync(tasksFile()) ? 1 : 0, bytes: existsSync(tasksFile()) ? size(tasksFile()) : 0 },
    { what: "Settings (providers, defaults; keys stay in pass)", path: dataDir("config.json"), files: 1, bytes: size(dataDir("config.json")) },
    { what: "Every conversation (Claude Code transcripts, JSONL)", path: projects, ...dirSize(projects) },
  ];
}
export function exportData() {
  const ws = existsSync(dataDir("workspaces"))
    ? readdirSync(dataDir("workspaces"))
        .filter((f) => f.endsWith(".json"))
        .map((f) => getWorkspace(f.replace(/\.json$/, "")))
        .filter(Boolean)
    : [];
  const rooms = listRooms().map((r) => getRoom(r.id));
  return { exportedAt: new Date().toISOString(), note: "purrbot data: workspaces, bots, rooms, tasks. Conversations are the JSONL files under ~/.claude/projects. API keys are not here (pass).", workspaces: ws, rooms, tasks: readTasks() };
}

// bring an export back (this machine or another one): only what is missing is added, nothing here is overwritten
// or deleted (a workspace, room or task with the same id stays as it is)
export function importData(data: unknown) {
  const d = (data ?? {}) as { workspaces?: { id?: string }[]; rooms?: (Room | null)[]; tasks?: Task[] };
  const out = { workspaces: 0, rooms: 0, messages: 0, tasks: 0, kept: 0 };
  const wsDir = dataDir("workspaces");
  for (const w of d.workspaces ?? []) {
    if (!w?.id || !/^[\w-]+$/.test(w.id) || !Array.isArray((w as { bots?: unknown }).bots)) continue;
    if (existsSync(join(wsDir, `${w.id}.json`))) (out.kept++);
    else (save(join(wsDir, `${w.id}.json`), w), out.workspaces++);
  }
  for (const r of d.rooms ?? []) {
    if (!r?.id || !/^[\w-]+$/.test(r.id) || !Array.isArray(r.messages)) continue;
    if (existsSync(roomFile(r.id))) {
      // the same room used on both machines: add the messages this copy does not have yet (append only, by id),
      // in time order. Nothing here is removed or changed; each bot is sent the new messages on its next turn.
      const here = getRoom(r.id);
      if (!here) continue;
      const have = new Set(here.messages.map((m) => m.id));
      const add = r.messages.filter((m) => m?.id && !have.has(m.id) && typeof m.text === "string");
      if (add.length) {
        here.messages = [...here.messages, ...add].sort((a, b) => a.at - b.at);
        // a bot's seen counter is a position: keep it pointing before the first added message it has not read
        const firstAt = Math.min(...add.map((m) => m.at));
        const before = here.messages.findIndex((m) => m.at >= firstAt);
        for (const k of Object.keys(here.seen)) if (before >= 0 && here.seen[k] > before) here.seen[k] = before;
        save(roomFile(r.id), here);
        out.messages += add.length;
      } else out.kept++;
      continue;
    }
    // the bots' sessions live on the machine that made them: start fresh here, and send each bot the whole room
    // (seen 0) on its first turn, so it answers from the room's history
    else (save(roomFile(r.id), { ...r, busy: null, sessions: {}, seen: {} }), out.rooms++);
  }
  const have = readTasks();
  const ids = new Set(have.map((t) => t.id));
  const add = (d.tasks ?? []).filter((t) => t?.id && t.title && t.workspace && t.bot && !ids.has(t.id)).map((t) => (t.status === "doing" ? { ...t, status: "failed" as const, result: "imported while it was running" } : t));
  out.kept += (d.tasks ?? []).length - add.length;
  if (add.length) (writeTasks([...have, ...add]), (out.tasks = add.length));
  return out;
}
