// The end of a file that may be huge, read backwards. On its own, away from transcript-tail.ts, because herdr.ts reads
// transcripts with it and purrbot-lite loads herdr.ts without the Agent SDK.
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

const NEWLINE = 10;

/**
 * The newest line of a file that `pick` answers for, read backwards in windows: one window for most files. At most
 * `max` bytes are read; null when nothing was found in them, or the file cannot be read.
 */
export function lastLine<T>(file: string, pick: (line: string) => T | null, max: number, window = 1024 * 1024): T | null {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return null;
  }
  try {
    let end = fstatSync(fd).size;
    const stop = Math.max(0, end - max);
    let rest: Buffer[] = []; // the end of a line whose start is in an earlier window
    while (end > stop) {
      const start = Math.max(stop, end - window);
      const buf = Buffer.alloc(end - start);
      const got = readSync(fd, buf, 0, buf.length, start);
      if (got < buf.length) return null; // the file got shorter meanwhile
      end = start;
      let to = buf.length;
      for (let nl = buf.lastIndexOf(NEWLINE); nl !== -1; nl = nl > 0 ? buf.lastIndexOf(NEWLINE, nl - 1) : -1) {
        const found = pick(Buffer.concat([buf.subarray(nl + 1, to), ...rest]).toString("utf8"));
        if (found !== null) return found;
        rest = [];
        to = nl;
      }
      rest.unshift(buf.subarray(0, to));
    }
    // the first line has no newline before it; a line cut by `max` is not whole, so it is not asked
    return stop === 0 ? pick(Buffer.concat(rest).toString("utf8")) : null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}
