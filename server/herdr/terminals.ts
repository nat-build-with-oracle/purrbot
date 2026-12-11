// Terminal view: the real Claude Code TUI for one session, in a PTY, streamed over a WebSocket.
// Ideas taken from Heeler (ZingerLittleBee/Heeler, Apache-2.0), reimplemented here:
//  - bytes that arrive before a view attaches are kept and replayed on attach (TerminalByteFeed);
//  - one owner per terminal: a new attach takes over and the old view is told so (takeover);
//  - the PTY outlives the view, so switching Chat -> Terminal -> Chat -> Terminal resumes the same process.
import type { ServerWebSocket, Subprocess, Terminal } from "bun";
import { readConfig } from "../workspaces/config";
import { dlog } from "../core/debug";

const SCROLLBACK = 512 * 1024; // bytes kept for replay
// A terminal nobody is looking at is ended after this long. A page reload reattaches within it;
// switching back to Chat ends it at once (the page sends "end"), so no hidden claude keeps the session.
const orphanMs = () => (readConfig().orphanSeconds ?? 30) * 1000;

export type TermKey = string; // session id, or "new:<cwd>" for a fresh session

// argv/env are built by the server (env.ts): a fresh `claude [--resume id]`, or `herdr agent attach <pane>`
// for a session already live in a herdr pane (Heeler's Attach).
export type TermSocketData = {
  key: TermKey;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  label: string;
  cols: number;
  rows: number;
};

type Term = {
  key: TermKey;
  proc: Subprocess;
  terminal: Terminal;
  buffer: Uint8Array[];
  size: number;
  owner: ServerWebSocket<TermSocketData> | null;
  exitCode: number | null;
  startedAt: number;
  orphanTimer?: ReturnType<typeof setTimeout>;
  cols: number;
  rows: number;
};

const terms = new Map<TermKey, Term>();

function keep(t: Term, chunk: Uint8Array) {
  t.buffer.push(chunk);
  t.size += chunk.byteLength;
  while (t.size > SCROLLBACK && t.buffer.length > 1) t.size -= t.buffer.shift()!.byteLength;
}

function start(d: TermSocketData): Term {
  const t = { key: d.key, buffer: [], size: 0, owner: null, exitCode: null, startedAt: Date.now(), cols: d.cols, rows: d.rows } as unknown as Term;
  t.proc = Bun.spawn(d.argv, {
    cwd: d.cwd,
    env: { ...d.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
    terminal: {
      cols: d.cols,
      rows: d.rows,
      data(_term, chunk) {
        const copy = new Uint8Array(chunk);
        keep(t, copy);
        t.owner?.sendBinary(copy);
      },
    },
  });
  t.terminal = t.proc.terminal!;
  dlog("term.spawn", d.key.includes(":") ? null : d.key, { pid: t.proc.pid, argv: d.argv, cwd: d.cwd, cols: d.cols, rows: d.rows });
  t.proc.exited.then((code) => {
    t.exitCode = code;
    dlog("term.exit", (t.key.includes(":") ? null : t.key), { pid: t.proc.pid, code, signalNote: code === 143 ? "SIGTERM (End, orphan timeout, or server stop)" : undefined, ranMs: Date.now() - t.startedAt });
    t.owner?.send(JSON.stringify({ type: "exit", code }));
  });
  terms.set(d.key, t);
  return t;
}

export function termStatus() {
  return [...terms.values()].map((t) => ({
    key: t.key,
    running: t.exitCode === null,
    exitCode: t.exitCode,
    attached: t.owner !== null,
    startedAt: t.startedAt,
  }));
}

export const termHandlers = {
  open(ws: ServerWebSocket<TermSocketData>) {
    let t = terms.get(ws.data.key);
    if (t && t.exitCode !== null) {
      terms.delete(ws.data.key);
      t = undefined;
    }
    const fresh = !t;
    if (!t) t = start(ws.data);
    dlog("term.attach", (t.key.includes(":") ? null : t.key), { fresh, pid: t.proc.pid, cols: ws.data.cols, rows: ws.data.rows, keptBytes: t.size, tookOverFromAnotherView: Boolean(t.owner && t.owner !== ws) });
    if (t.owner && t.owner !== ws) {
      t.owner.send(JSON.stringify({ type: "takenover" }));
      t.owner.close(4000, "taken over");
    }
    t.owner = ws;
    clearTimeout(t.orphanTimer);
    ws.send(JSON.stringify({ type: "attached", fresh, pid: t.proc.pid, command: ws.data.label }));
    const { cols, rows } = ws.data;
    if (fresh || (cols === t.cols && rows === t.rows)) {
      for (const chunk of t.buffer) ws.sendBinary(chunk); // same geometry: the kept bytes draw true
    } else {
      // Another size: the kept bytes were laid out for other columns and would land scattered.
      // Skip them and make the TUI repaint itself at the new size (a resize nudge = SIGWINCH).
      t.buffer = [];
      t.size = 0;
      t.terminal.resize(Math.max(20, cols - 1), rows);
    }
    t.cols = cols;
    t.rows = rows;
    setTimeout(() => t.exitCode === null && t.terminal.resize(cols, rows), 30);
  },
  message(ws: ServerWebSocket<TermSocketData>, msg: string | Buffer) {
    const t = terms.get(ws.data.key);
    if (!t || t.owner !== ws || t.exitCode !== null) return;
    if (typeof msg !== "string") return void t.terminal.write(msg);
    let m: { type?: string; data?: string; cols?: number; rows?: number };
    try {
      m = JSON.parse(msg);
    } catch {
      return;
    }
    if (m.type === "input" && typeof m.data === "string") t.terminal.write(m.data);
    else if (m.type === "resize" && m.cols && m.rows) {
      t.cols = Math.max(20, m.cols);
      t.rows = Math.max(5, m.rows);
      t.terminal.resize(t.cols, t.rows);
    }
    else if (m.type === "end") {
      dlog("term.end", (t.key.includes(":") ? null : t.key), { pid: t.proc.pid, by: "page (End button or left Terminal view)" });
      t.proc.kill();
    }
  },
  close(ws: ServerWebSocket<TermSocketData>) {
    const t = terms.get(ws.data.key);
    if (t?.owner !== ws) return;
    t.owner = null; // a reload reattaches and replays the buffer; nobody back in 30 s ends it
    dlog("term.detach", (t.key.includes(":") ? null : t.key), { pid: t.proc.pid, orphanKillInMs: t.exitCode === null ? orphanMs() : null });
    if (t.exitCode === null)
      t.orphanTimer = setTimeout(() => {
        if (t.owner !== null || t.exitCode !== null) return;
        dlog("term.orphan-kill", (t.key.includes(":") ? null : t.key), { pid: t.proc.pid, idleMs: orphanMs() });
        t.proc.kill();
      }, orphanMs());
  },
};

export function endAll() {
  for (const t of terms.values()) if (t.exitCode === null) t.proc.kill();
}

// One writer per session: the server asks these before it starts a chat turn or a new terminal.
export function termRunning(key: TermKey): boolean {
  const t = terms.get(key);
  return Boolean(t && t.exitCode === null);
}

// Send text typed in the Chat view into the running terminal, as if typed there (then Enter).
export function termType(key: TermKey, text: string): boolean {
  const t = terms.get(key);
  if (!t || t.exitCode !== null) return false;
  t.terminal.write(text);
  setTimeout(() => t.exitCode === null && t.terminal.write("\r"), 60);
  return true;
}
