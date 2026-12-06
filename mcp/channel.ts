#!/usr/bin/env bun
// purrbot as a Claude Code channel (Nat 2026-12-06: "now i need claude channel", "purrbot as a channel").
//
// A live Claude Code session loads this tiny MCP server (stdio, JSON-RPC lines) as a development channel:
//
//   claude --mcp-config <(purrbot channel --config) --dangerously-load-development-channels server:purrbot
//   (purrbot channel --print shows the exact command for a folder)
//
// `purrbot discord <oracle>` holds the only Discord gateway (one bot, one body). For each allowed message it writes
// one file into <cwd>/.discord-relay/in/, the same spool and format as the laris-team discord plugin's relay mode, so
// either reader can serve a folder. This server claims each file (rename into done/) and emits it as a real
// notifications/claude/channel event: it lands in the session as <channel source="purrbot" ...>, not a typed prompt.
//
//   bridge (token, gateway) ── writeRelay ──► <cwd>/.discord-relay/in/<ts>-<msg>.json ── claim ──► <channel> event
//                              <cwd>/.discord-relay/alive  ◄── this server, every 15 s (the bridge's only test)
//   reply / react ── Discord REST as the message's bot (BOT= of answer_cmd, key from `pass show discord/<bot>-token`)
//                ── <cwd>/.discord-relay/out/<message_id>.json, so the bridge knows the answer went out
//
// Only chats that were relayed here can be answered. The key is read per call and never printed or written.
// PURRBOT_CHANNEL_DRY=1: replies are written to out/ only, nothing is posted (tests).
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const CWD = process.env.PURRBOT_CHANNEL_CWD || process.cwd();
const ROOT = join(CWD, ".discord-relay");
const DRY = process.env.PURRBOT_CHANNEL_DRY === "1";
const DONE_KEEP = 200;

type Msg = {
  chat_id: string; message_id: string; user: string; user_id: string; ts: string; text: string; room?: string;
  tagged?: boolean; attachments: { name: string; path?: string; error?: string }[]; answer_cmd: string; host: string;
  answer_mention?: string;
};

function dirs() {
  for (const d of [ROOT, join(ROOT, "in"), join(ROOT, "done"), join(ROOT, "out")]) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
    try { chmodSync(d, 0o700); } catch {}
  }
  if (!existsSync(join(ROOT, ".gitignore"))) writeFileSync(join(ROOT, ".gitignore"), "*\n");
}
const beat = () => {
  try {
    dirs();
    const tmp = join(ROOT, `.alive.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify({ pid: process.pid, ppid: process.ppid, via: "purrbot", at: new Date().toISOString() }) + "\n");
    renameSync(tmp, join(ROOT, "alive"));
  } catch {}
};
const clearAlive = () => {
  try { if (JSON.parse(readFileSync(join(ROOT, "alive"), "utf8")).pid === process.pid) rmSync(join(ROOT, "alive")); } catch {}
};
function take(): Msg[] {
  let names: string[] = [];
  try { names = readdirSync(join(ROOT, "in")).filter((n) => n.endsWith(".json") && !n.startsWith(".")).sort(); } catch { return []; }
  const out: Msg[] = [];
  for (const n of names) {
    const dst = join(ROOT, "done", n);
    try { renameSync(join(ROOT, "in", n), dst); } catch { continue; } // the claim: another reader took it
    try {
      const m = JSON.parse(readFileSync(dst, "utf8")) as Msg;
      if (m && typeof m.chat_id === "string" && typeof m.text === "string") out.push(m);
    } catch {}
  }
  try {
    const done = readdirSync(join(ROOT, "done")).filter((n) => n.endsWith(".json")).sort();
    for (const n of done.slice(0, Math.max(0, done.length - DONE_KEEP))) rmSync(join(ROOT, "done", n), { force: true });
  } catch {}
  return out;
}
// chat_id -> the newest message relayed here in that chat (the reply gate, and who to tag)
function chats(): Map<string, Msg> {
  const m = new Map<string, Msg>();
  try {
    for (const n of readdirSync(join(ROOT, "done")).filter((x) => x.endsWith(".json")).sort()) {
      try { const x = JSON.parse(readFileSync(join(ROOT, "done", n), "utf8")) as Msg; if (x.chat_id) m.set(x.chat_id, x); } catch {}
    }
  } catch {}
  return m;
}
const botOf = (cmd: string) => cmd.trim().match(/^BOT=([A-Za-z0-9_-]+)(\s|$)/)?.[1] ?? null;
const keyOf = (bot: string) => {
  const r = spawnSync("pass", ["show", `discord/${bot}-token`], { encoding: "utf8", timeout: 15000 });
  const k = (r.stdout ?? "").split("\n")[0].trim();
  if (r.status !== 0 || !k) throw new Error(`no key for ${bot} in pass`);
  return k;
};
async function rest(bot: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: { Authorization: `Bot ${keyOf(bot)}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`discord ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? {} : r.json();
}
function chunk(text: string, limit = 1990): string[] {
  const out: string[] = [];
  let rest_ = text;
  while (rest_.length > limit) {
    let cut = rest_.lastIndexOf("\n", limit);
    if (cut < limit / 2) cut = limit;
    out.push(rest_.slice(0, cut));
    rest_ = rest_.slice(cut).replace(/^\n/, "");
  }
  if (rest_.length || !out.length) out.push(rest_);
  return out;
}
const record = (m: Msg, o: Record<string, unknown>) => {
  try {
    dirs();
    const f = join(ROOT, "out", `${m.message_id}.json`);
    const prev = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { texts: [] };
    writeFileSync(f, JSON.stringify({ ...prev, ...o, texts: [...(prev.texts ?? []), ...((o.texts as string[]) ?? [])], at: new Date().toISOString() }) + "\n");
  } catch {}
};

const tools = [
  { name: "reply", description: "Reply in a Discord chat that was relayed to this session by purrbot (posted as that chat's bot; the writer is tagged).",
    inputSchema: { type: "object", properties: { chat_id: { type: "string" }, text: { type: "string" }, reply_to: { type: "string", description: "message_id to reply to (optional)" } }, required: ["chat_id", "text"] } },
  { name: "react", description: "Add an emoji reaction to a relayed message.",
    inputSchema: { type: "object", properties: { chat_id: { type: "string" }, message_id: { type: "string" }, emoji: { type: "string" } }, required: ["chat_id", "message_id", "emoji"] } },
];
async function call(name: string, a: Record<string, string>) {
  const last = a.chat_id ? chats().get(String(a.chat_id)) : undefined;
  const bot = last ? botOf(last.answer_cmd) : null;
  if (!last || !bot) return { isError: true, content: [{ type: "text", text: `chat ${a.chat_id} was not relayed to this session: no answer route` }] };
  if (name === "reply") {
    const who = last.answer_mention || last.user_id;
    const text = String(a.text ?? "");
    const parts = chunk(who && !text.includes(`<@${who}>`) ? `<@${who}> ${text}` : text);
    if (!DRY) {
      for (let i = 0; i < parts.length; i++) {
        await rest(bot, "POST", `/channels/${a.chat_id}/messages`, {
          content: parts[i],
          allowed_mentions: { users: who ? [who] : [] },
          ...(i === 0 && a.reply_to ? { message_reference: { message_id: a.reply_to, fail_if_not_exists: false } } : {}),
        });
      }
    }
    record(last, { replied: true, texts: [text] });
    return { content: [{ type: "text", text: `${DRY ? "dry, not posted" : "sent"} (${parts.length} message${parts.length > 1 ? "s" : ""}, as ${bot})` }] };
  }
  if (name === "react") {
    if (!DRY) await rest(bot, "PUT", `/channels/${a.chat_id}/messages/${a.message_id}/reactions/${encodeURIComponent(a.emoji)}/@me`);
    return { content: [{ type: "text", text: DRY ? "dry, not reacted" : "reacted" }] };
  }
  return { isError: true, content: [{ type: "text", text: `${name}: not available` }] };
}

const send = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const content = (m: Msg) =>
  (m.text || (m.attachments?.length ? "(attachment)" : "")) +
  (m.attachments?.length ? "\n(attachments, Read these files: " + m.attachments.map((x) => `${x.name}: ${x.path ?? `not downloaded (${x.error ?? "?"})`}`).join(" ; ") + ")" : "");

let ready = false;
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", async (c: string) => {
  buf += c;
  let i: number;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let m: { id?: number | string; method?: string; params?: any };
    try { m = JSON.parse(line); } catch { continue; }
    if (m.method === "initialize") {
      send({ jsonrpc: "2.0", id: m.id, result: {
        protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {}, experimental: { "claude/channel": {} } },
        serverInfo: { name: "purrbot", version: "0.1.0" },
        instructions: "Discord messages for this folder arrive from the purrbot bridge as <channel source=\"purrbot\" chat_id=\"...\" message_id=\"...\" user=\"...\">. " +
          "Answer with the reply tool (chat_id; the writer is tagged automatically), ack with react. Write for a phone: short, bullets with air, no markdown tables, no # headers. " +
          "Only chats relayed here can be answered.",
      } });
    } else if (m.method === "notifications/initialized") ready = true;
    else if (m.method === "tools/list") send({ jsonrpc: "2.0", id: m.id, result: { tools } });
    else if (m.method === "tools/call") {
      try { send({ jsonrpc: "2.0", id: m.id, result: await call(m.params?.name, m.params?.arguments ?? {}) }); }
      catch (e) { send({ jsonrpc: "2.0", id: m.id, result: { isError: true, content: [{ type: "text", text: `${m.params?.name} failed: ${(e as Error).message}` }] } }); }
    } else if (m.method === "ping") send({ jsonrpc: "2.0", id: m.id, result: {} });
    else if (m.id !== undefined) send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  }
});

beat();
const beatT = setInterval(beat, 15_000);
const pollT = setInterval(() => {
  if (!ready) return;
  for (const x of take()) {
    send({ jsonrpc: "2.0", method: "notifications/claude/channel", params: { content: content(x), meta: {
      chat_id: x.chat_id, message_id: x.message_id, user: x.user, user_id: x.user_id, ts: x.ts, via: x.host,
      ...(x.room ? { room: x.room } : {}), ...(x.tagged !== undefined ? { tagged: String(x.tagged) } : {}),
    } } });
  }
}, 1000);
const bye = () => { clearInterval(beatT); clearInterval(pollT); clearAlive(); process.exit(0); };
process.stdin.on("end", bye);
process.stdin.on("close", bye);
process.on("SIGTERM", bye);
