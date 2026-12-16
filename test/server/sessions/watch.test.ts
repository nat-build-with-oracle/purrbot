// sessions/watch.ts: a written transcript in the watched folder becomes index.touch(ids) and one sessions.changed.
// A temp folder stands in for ~/.claude/projects; the index is a fake that records what it was asked.
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOfPath, watchSessions } from "../../../server/sessions/watch";
import { subscribe, type BusEvent } from "../../../server/core/bus";
import type { SessionIndex } from "../../../server/sessions/index";

const A = "11111111-2222-3333-4444-555555555555";

test("idOfPath: a session transcript's id; subagent transcripts and other files are not sessions", () => {
  expect(idOfPath(`-Users-x-demo/${A}.jsonl`)).toBe(A);
  expect(idOfPath(`-Users-x-demo/${A}/subagents/agent-1.jsonl`)).toBeNull();
  expect(idOfPath("-Users-x-demo/notes.txt")).toBeNull();
  expect(idOfPath(null)).toBeNull();
});

test("writes to one transcript are gathered: one touch, one sessions.changed", async () => {
  const root = mkdtempSync(join(tmpdir(), "purr-watch-"));
  mkdirSync(join(root, "-x-demo"));
  const touched: string[][] = [];
  const fake = { staleMs: 30_000, touch: async (ids: string[]) => (touched.push(ids), []) } as unknown as SessionIndex;
  const heard: BusEvent[] = [];
  const off = subscribe((e) => e.type === "sessions.changed" && heard.push(e));
  const w = watchSessions(fake, root);
  try {
    expect(w.transcripts).toBe(true);
    expect(fake.staleMs).toBe(5 * 60_000); // the watcher keeps it fresh, so the timed rebuild is rare
    await Bun.sleep(100);
    const f = join(root, "-x-demo", `${A}.jsonl`);
    writeFileSync(f, "{}\n");
    appendFileSync(f, "{}\n");
    for (let i = 0; i < 40 && !heard.length; i++) await Bun.sleep(50);
    expect(touched).toEqual([[A]]);
    expect(heard).toEqual([{ type: "sessions.changed", ids: [A] }]);
  } finally {
    w.stop();
    off();
  }
});
