import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fillCwd, readCwd, resetCwdCache } from "../../../server/sessions/session-cwd";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const root = () => mkdtempSync(join(tmpdir(), "purr-cwd-"));
function transcript(r: string, folder: string, sid: string, lines: object[]) {
  mkdirSync(join(r, folder), { recursive: true });
  writeFileSync(join(r, folder, `${sid}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}
afterEach(() => resetCwdCache());

describe("the folder of a session the SDK lists without one", () => {
  test("a first line longer than the SDK's head (claude -p with a long prompt) is read past, to the first cwd", () => {
    const r = root();
    transcript(r, "-x-viral-oracle", id(1), [
      { type: "queue-operation", operation: "enqueue", content: "ก".repeat(40_000) + "x".repeat(60_000) }, // 180 KB, Thai bytes split between reads
      { type: "attachment", cwd: "/opt/Code/github.com/laris-co/viral-oracle/tools/short15" },
    ]);
    const rows = fillCwd([{ sessionId: id(1) }, { sessionId: id(2), cwd: "/keep/this" }], r, 1_000_000);
    expect(rows.map((s) => s.cwd)).toEqual(["/opt/Code/github.com/laris-co/viral-oracle/tools/short15", "/keep/this"]);
    rmSync(r, { recursive: true });
  });

  test("an answer is kept: the transcript is not read again", () => {
    const r = root();
    transcript(r, "-a", id(3), [{ type: "user", cwd: "/a" }]);
    fillCwd([{ sessionId: id(3) }], r, 1_000_000);
    rmSync(r, { recursive: true });
    expect(fillCwd([{ sessionId: id(3) }], r, 1_000_001)[0].cwd).toBe("/a");
  });

  test("a session not on this disk keeps no folder; a transcript with no cwd yet is read again after a minute", () => {
    const r = root();
    transcript(r, "-b", id(4), [{ type: "queue-operation", operation: "enqueue", content: "hi" }]);
    expect(fillCwd([{ sessionId: id(4) }, { sessionId: id(5) }], r, 1_000_000).map((s) => s.cwd)).toEqual([undefined, undefined]);
    transcript(r, "-b", id(4), [{ type: "queue-operation", operation: "enqueue", content: "hi" }, { type: "user", cwd: "/b" }]);
    expect(fillCwd([{ sessionId: id(4) }], r, 1_030_000)[0].cwd).toBeUndefined();
    expect(fillCwd([{ sessionId: id(4) }], r, 1_061_000)[0].cwd).toBe("/b");
    rmSync(r, { recursive: true });
  });

  test("readCwd stops at its byte limit", () => {
    const r = root();
    transcript(r, "-c", id(6), [{ type: "x", content: "y".repeat(200_000) }, { type: "user", cwd: "/c" }]);
    expect(readCwd(join(r, "-c", `${id(6)}.jsonl`), 65536)).toBeNull();
    expect(readCwd(join(r, "-c", `${id(6)}.jsonl`))).toBe("/c");
    rmSync(r, { recursive: true });
  });
});
