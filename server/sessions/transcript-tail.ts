// Reading a transcript that may be huge. A Claude Code session that lives for weeks passes 2 GB, and then a read of the
// whole file fails: readFileSync throws ENOMEM, and the SDK's getSessionMessages() never comes back (2.2 GB, Bun 1.4.5,
// SDK 0.3.309, 2026-12-28: one core busy, 11 GB of memory after 25 s, no answer). That is how the live server stood
// still on 2026-12-26. So nothing here reads more of a file than it was told to, and what is wanted is at the end.
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { getSessionMessages, type SessionMessage, type SessionStore, type SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { dlog } from "../core/debug";

/** up to this size the SDK reads the whole transcript, as always (a 513 MB one took it 3 s) */
export const WHOLE_MAX = 512 * 1024 * 1024;
/** of a larger one, only this much of its end is read */
export const TAIL_BYTES = 64 * 1024 * 1024;

const NEWLINE = 10;

/** the whole lines in the last `bytes` of a file, parsed; a line that is not JSON is left out */
export function tailEntries(file: string, bytes: number): SessionStoreEntry[] {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    const got = readSync(fd, buf, 0, buf.length, start);
    const from = start === 0 ? 0 : buf.indexOf(NEWLINE) + 1;
    if (start > 0 && from === 0) return []; // one line longer than all of it
    return buf.subarray(from, got).toString("utf8").split("\n").flatMap((l) => {
      try {
        return l.trim() ? [JSON.parse(l) as SessionStoreEntry] : [];
      } catch {
        return [];
      }
    });
  } finally {
    closeSync(fd);
  }
}

/**
 * A session's messages, as the SDK's getSessionMessages() gives them. Of a transcript over `wholeMax` bytes only the
 * newest `tail` bytes count: the SDK gets them through a store, so it follows the conversation by its own rules.
 */
export async function sessionMessages(id: string, file: string | null, dir?: string, wholeMax = WHOLE_MAX, tail = TAIL_BYTES): Promise<SessionMessage[]> {
  const size = file ? (statSync(file, { throwIfNoEntry: false })?.size ?? 0) : 0;
  if (!file || size <= wholeMax) return getSessionMessages(id, dir ? { dir } : undefined);
  dlog("transcript.tail", id, { size, read: tail });
  const store: SessionStore = { append: async () => {}, load: async () => tailEntries(file, tail) };
  return getSessionMessages(id, { ...(dir ? { dir } : {}), sessionStore: store });
}
