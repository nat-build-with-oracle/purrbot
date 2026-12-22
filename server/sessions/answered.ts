// Did a session ever get a real answer? A turn that fails before the model says anything (a usage limit, "Not logged
// in") still leaves a transcript: the prompt and Claude Code's own error line (isApiErrorMessage). Picking "the
// folder's newest session" must skip those, or the next plain ask resumes an empty session instead of the real
// conversation (#155). Read only, from the start of the file: a real session answers in its first lines.
import { closeSync, openSync, readSync } from "node:fs";

/** the most read from one transcript: past this a real session has answered long ago */
const WINDOW = 4 * 1024 * 1024;
const ASSISTANT = /"type":\s*"assistant"/;

/**
 * true: an assistant line that is no error line · false: the whole file read, Claude Code's error lines and no answer ·
 * null: no such file (another machine), no assistant line at all (a turn still running, another engine's file), or
 * the window ended first: the caller keeps the session
 */
export function hasAnswer(file: string): boolean | null {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return null;
  }
  const buf = Buffer.alloc(WINDOW);
  let n: number;
  try {
    n = readSync(fd, buf, 0, WINDOW, 0);
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
  const lines = buf.subarray(0, n).toString("utf8").split("\n");
  const whole = n < WINDOW;
  if (!whole) lines.pop(); // the window cut this line
  let failed = false;
  for (const l of lines) {
    if (!ASSISTANT.test(l)) continue;
    let o: { type?: string; isApiErrorMessage?: boolean; error?: unknown };
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    if (o.type !== "assistant") continue;
    if (o.isApiErrorMessage === true || typeof o.error === "string") failed = true;
    else return true;
  }
  return whole && failed ? false : null;
}

/** a session to skip when picking the newest one: its transcript is here and holds no answer */
export const neverAnswered = (file: string) => hasAnswer(file) === false;
