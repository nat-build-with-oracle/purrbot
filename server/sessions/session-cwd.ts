// The folder of sessions the SDK lists without one. listSessions() takes a session's cwd from the head of its
// transcript. A session started by `claude -p` with a long prompt opens with a queue-operation line longer than that
// head (73 KB in one case), so the head holds no cwd and the session comes back with no folder: 308 of the newest
// 500 on m5 (2026-12-07). Bots, the Office and the iOS app then cannot tell whose session it is (the app filed 111
// of them under a bot called "?").
//
// For those, find the transcript (~/.claude/projects/<folder>/<id>.jsonl) and read on until the first line with a
// cwd. A session's folder never changes, so an answer is kept for the life of the process. The id -> file index is
// built on the first miss and built again when an id is not in it, at most once per INDEX_TTL.
import { closeSync, openSync, readdirSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";

const INDEX_TTL = 30_000; // ms between two builds of the id -> file index
const RETRY = 60_000; // ms before a transcript with no cwd yet is read again (a session that only just started)
const MAX_READ = 4 * 1024 * 1024; // bytes read at most from one transcript

type Found = { cwd: string | null; at: number };
const found = new Map<string, Found>();
let index: Map<string, string> | null = null;
let indexedAt = 0;

// every transcript under root, by session id: one readdir per project folder
function buildIndex(root: string): Map<string, string> {
  const m = new Map<string, string>();
  let dirs: string[] = [];
  try { dirs = readdirSync(root); } catch { return m; }
  for (const d of dirs) {
    let names: string[] = [];
    try { names = readdirSync(join(root, d)); } catch { continue; }
    for (const n of names) if (n.endsWith(".jsonl")) m.set(n.slice(0, -6), join(root, d, n));
  }
  return m;
}

// the first cwd in a transcript, read in 64 KB steps (a long first line is carried over whole, multi-byte characters
// split between steps are joined by the decoder)
export function readCwd(file: string, max = MAX_READ): string | null {
  let fd: number;
  try { fd = openSync(file, "r"); } catch { return null; }
  try {
    const buf = Buffer.alloc(65536);
    const dec = new StringDecoder("utf8");
    let carry = "";
    for (let pos = 0; pos < max; ) {
      const n = readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      pos += n;
      const lines = (carry + dec.write(buf.subarray(0, n))).split("\n");
      carry = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.includes('"cwd"')) continue;
        try {
          const o = JSON.parse(line) as { cwd?: unknown };
          if (typeof o.cwd === "string" && o.cwd) return o.cwd;
        } catch {}
      }
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

// Give every listed session without a cwd the one its transcript holds. Changes the rows in place and returns them.
export function fillCwd<T extends { sessionId: string; cwd?: string | null }>(list: T[], root = join(homedir(), ".claude", "projects"), now = Date.now()): T[] {
  for (const s of list) {
    if (s.cwd) continue;
    const known = found.get(s.sessionId);
    if (known && (known.cwd || now - known.at < RETRY)) {
      if (known.cwd) s.cwd = known.cwd;
      continue;
    }
    let file = index?.get(s.sessionId);
    if (!file && now - indexedAt >= INDEX_TTL) {
      index = buildIndex(root);
      indexedAt = now;
      file = index.get(s.sessionId);
    }
    if (!file) continue; // not on this disk yet: a later index may find it
    const cwd = readCwd(file);
    found.set(s.sessionId, { cwd, at: now });
    if (cwd) s.cwd = cwd;
  }
  return list;
}

// for tests: forget what was found and indexed
export function resetCwdCache() {
  found.clear();
  index = null;
  indexedAt = 0;
}
