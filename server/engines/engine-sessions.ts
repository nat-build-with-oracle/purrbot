// An engine plugin's sessions (thClaws first), kept by purrbot itself. The agent keeps its history its own way, so
// purrbot writes what the turn streamed to ~/.purrbot/projects/<folder>/<session>.jsonl, where sessions that are not
// Claude Code's live (Nat 2026-12-09). The first line names the engine; then one line per user and assistant message,
// in the Agent SDK's shapes. The session list, the history and "which engine continues this session" read it, so any
// ACP agent gets them with no work of its own. omp keeps its own files (omp.ts); this is for engine plugins only.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { appendFileSync, closeSync, type Dirent, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { purrbotHome, purrbotProjectDir } from "../sessions/session-home";

type Header = { type: "engine-session"; engine: string; session: string; cwd: string; at: number };
export type EngineSession = { engine: string; session: string; cwd: string; at: number; file: string };
export type EngineSessionRow = { sessionId: string; summary: string; lastModified: number; createdAt: number; cwd: string; firstPrompt: string; engine: string };

// a session id that may name a file
const SESSION = /^[A-Za-z0-9_-]{8,100}$/;
const known = new Map<string, EngineSession>(); // every engine session under ~/.purrbot/projects, by id
let scannedRoot = "";

function headerOf(file: string): Header | null {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(2048);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const h = JSON.parse(buf.subarray(0, n).toString("utf8").split("\n")[0]) as Header;
    return h?.type === "engine-session" && typeof h.engine === "string" && typeof h.session === "string" ? h : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// once per process (and again if PURRBOT_HOME changes): every engine transcript there. A new one is added as its turn
// starts (recorded()), so a lookup that misses is a session of Claude Code's or omp's, with no scan per call.
function scan() {
  const root = join(purrbotHome(), "projects");
  if (scannedRoot === root) return;
  scannedRoot = root;
  known.clear();
  let dirs: string[] = [];
  try {
    dirs = readdirSync(root);
  } catch {
    return;
  }
  for (const d of dirs) {
    let entries: Dirent[] = [];
    try {
      entries = readdirSync(join(root, d), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith(".jsonl") || e.name === "index.jsonl") continue; // omp's are links
      const file = join(root, d, e.name);
      const h = headerOf(file);
      if (h && `${h.session}.jsonl` === e.name) known.set(h.session, { engine: h.engine, session: h.session, cwd: h.cwd, at: h.at, file });
    }
  }
}

/** the engine plugin a session belongs to (null: a Claude Code or omp session, or none) */
export function engineSessionOf(id: string): EngineSession | null {
  if (!SESSION.test(id)) return null;
  scan();
  const s = known.get(id);
  return s && existsSync(s.file) ? s : null;
}

type Line = { type: string; uuid?: string; message?: { role?: string; content?: unknown; model?: string } };
function linesOf(file: string): Line[] {
  let raw = "";
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return raw.split("\n").flatMap((l) => {
    try {
      return l.trim() ? [JSON.parse(l) as Line] : [];
    } catch {
      return [];
    }
  });
}

/** an engine session's messages, for the chat page (null: not an engine session) */
export function engineHistory(id: string): { type: string; uuid: string; message: { model?: string; content?: unknown } }[] | null {
  const s = engineSessionOf(id);
  if (!s) return null;
  return linesOf(s.file).flatMap((m) => ((m.type === "user" || m.type === "assistant") && m.message ? [{ type: m.type, uuid: m.uuid ?? "", message: m.message }] : []));
}

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((b) => (b && typeof b === "object" && (b as { type?: string }).type === "text" ? String((b as { text?: unknown }).text ?? "") : "")).join(" ") : "";

/** the engine sessions of a folder (or of every folder), newest first: rows shaped like the session list's */
export function listEngineSessions(dir: string | undefined, limit: number): EngineSessionRow[] {
  scan();
  const want = dir ? purrbotProjectDir(dir) : null;
  return [...known.values()]
    .flatMap((s) => {
      if (want && dirname(s.file) !== want) return [];
      const st = statSync(s.file, { throwIfNoEntry: false });
      return st ? [{ s, mtime: st.mtimeMs }] : [];
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)
    .map(({ s, mtime }) => {
      const first = linesOf(s.file).find((m) => m.type === "user");
      const asked = textOf(first?.message?.content).trim();
      return { sessionId: s.session, summary: asked.slice(0, 120) || `${s.engine} session`, lastModified: mtime, createdAt: s.at, cwd: s.cwd, firstPrompt: asked.slice(0, 200), engine: s.engine };
    });
}

/**
 * A turn's messages as they pass, written to its session's transcript: the prompt once the session id is known, then
 * every user and assistant message (stream deltas are not kept). A resumed session appends to its own file. The file
 * is made readable by its owner only, like the prompts in it.
 */
export async function* recorded(engine: string, cwd: string, prompt: string, q: AsyncIterable<SDKMessage>): AsyncGenerator<SDKMessage> {
  let file: string | null = null;
  const write = (o: unknown) => {
    if (!file) return;
    try {
      appendFileSync(file, JSON.stringify(o) + "\n", { mode: 0o600 });
    } catch {}
  };
  for await (const m of q) {
    if (m.type === "system" && m.subtype === "init" && !file && SESSION.test(m.session_id)) {
      const had = engineSessionOf(m.session_id);
      file = had?.file ?? join(purrbotProjectDir(cwd), `${m.session_id}.jsonl`);
      if (!had) {
        const h: Header = { type: "engine-session", engine, session: m.session_id, cwd, at: Date.now() };
        try {
          mkdirSync(dirname(file), { recursive: true });
          write(h);
          known.set(h.session, { engine, session: h.session, cwd, at: h.at, file });
        } catch {}
      }
      write({ type: "user", uuid: crypto.randomUUID(), at: Date.now(), message: { role: "user", content: [{ type: "text", text: prompt }] } });
    } else if (m.type === "assistant" || m.type === "user") write({ type: m.type, uuid: m.uuid, at: Date.now(), message: m.message });
    yield m;
  }
}

/** where an engine session's transcript is (the file recorded() writes) */
export const engineTranscript = (cwd: string, id: string) => engineSessionOf(id)?.file ?? join(purrbotProjectDir(cwd), `${id}.jsonl`);
