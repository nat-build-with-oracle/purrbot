// Reading Claude Code transcripts as they grow: talk --wait and the Discord bridge read the answer of a session open
// in a herdr pane from its .jsonl (liveAnswer in bin/purrbot.ts).
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";

const sizeOf = (f: string) => {
  try {
    return statSync(f).size;
  } catch {
    return 0;
  }
};

/**
 * The complete lines appended to one file since the last read. The offset counts bytes, never decoded text. A read
 * that starts inside a multi-byte character (a 200 KB step back into Thai text, 3 bytes a letter) decodes the stray
 * bytes to U+FFFD, 3 bytes each, so an offset taken from the text's length ran 2-4 bytes into the next line. On
 * dustboy-ble (2026-12-10) that next line was our own message: it no longer parsed, its marker was never seen, and
 * talk --wait waited out its 15 minutes with the answer already in the file.
 */
export class LineTail {
  constructor(
    readonly file: string,
    public off: number,
  ) {}
  /** `back` bytes before the end: the first line read is cut, does not parse, and is passed over */
  static back(file: string, back: number): LineTail {
    return new LineTail(file, Math.max(0, sizeOf(file) - back));
  }
  read(): string[] {
    const end = sizeOf(this.file);
    if (end <= this.off) return [];
    const buf = Buffer.alloc(end - this.off);
    const fd = openSync(this.file, "r");
    try {
      readSync(fd, buf, 0, buf.length, this.off);
    } finally {
      closeSync(fd);
    }
    const cut = buf.lastIndexOf(10); // the last newline byte: what follows it is a line still being written
    if (cut < 0) return [];
    this.off += cut + 1;
    return buf.subarray(0, cut).toString("utf8").split("\n");
  }
}

/**
 * The transcripts of one folder that a message typed into a herdr pane may land in. herdr names the session it saw
 * when the pane started, but Claude Code can be writing another file by then (a fork, /clear, a resume): on 2026-12-10
 * pigment wrote 08d13d76 while herdr still named 14e2d5b5, and talk --wait read the silent file to the end. So the
 * named session is read from `back` bytes before its end, and any other transcript of the folder from the moment it
 * is written to after `since` (also from `back` before its end). keep(file) narrows the reading to the file that holds
 * the message.
 */
export class FolderTails {
  private tails = new Map<string, LineTail>();
  private kept: string | null = null;
  constructor(
    private dir: string,
    named: string,
    private since: number,
    private back = 200_000,
  ) {
    this.tails.set(named, LineTail.back(named, back));
  }
  /** new complete lines of each file read, the named session's first */
  read(): { file: string; lines: string[] }[] {
    if (!this.kept) {
      let names: string[] = [];
      try {
        names = readdirSync(this.dir);
      } catch {}
      for (const n of names) {
        const f = join(this.dir, n);
        if (!n.endsWith(".jsonl") || this.tails.has(f)) continue;
        try {
          if (statSync(f).mtimeMs >= this.since) this.tails.set(f, LineTail.back(f, this.back));
        } catch {}
      }
    }
    return [...this.tails.values()].map((t) => ({ file: t.file, lines: t.read() }));
  }
  keep(file: string) {
    this.kept = file;
    for (const f of [...this.tails.keys()]) if (f !== file) this.tails.delete(f);
  }
}
