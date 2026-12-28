// Transcripts of any size: the end of a file is read, never more than asked, and a 2.2 GB one gets an answer
// (the SDK alone never comes back from it, 2026-12-26 and measured again 2026-12-28).
import { expect, setDefaultTimeout, test } from "bun:test";
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
import { lastLine } from "../../../server/sessions/last-line";
import { sessionMessages, tailEntries } from "../../../server/sessions/transcript-tail";

setDefaultTimeout(20_000);
const dir = mkdtempSync(join(tmpdir(), "purr-tail-"));
const file = (name: string, text: string) => (writeFileSync(join(dir, name), text), join(dir, name));
const has = (word: string) => (l: string) => (l.includes(word) ? l : null);

const ID = "11111111-2222-4333-8444-555555555555";
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
/** a conversation of n messages, each answering the one before */
const talk = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    JSON.stringify({
      type: i % 2 ? "assistant" : "user", uuid: uuid(i), parentUuid: i ? uuid(i - 1) : null, sessionId: ID, cwd: "/repo", timestamp: "2026-12-28T00:00:00Z",
      message: i % 2 ? { role: "assistant", model: "model-a", content: [{ type: "text", text: `answer ${i}` }] } : { role: "user", content: `question ${i}` },
    }) + "\n").join("");
/** a transcript where the SDK looks for it; `before` empty bytes stand in front (a hole: they take no disk) */
function transcript(text: string, before = 0): string {
  process.env.CLAUDE_CONFIG_DIR = mkdtempSync(join(tmpdir(), "purr-tail-claude-"));
  const d = join(process.env.CLAUDE_CONFIG_DIR, "projects", "-repo");
  mkdirSync(d, { recursive: true });
  const f = join(d, `${ID}.jsonl`);
  const fd = openSync(f, "w");
  if (before) ftruncateSync(fd, before), writeSync(fd, "\n" + text, before);
  else writeSync(fd, text);
  closeSync(fd);
  return f;
}

test("lastLine: the newest match, whatever the window cuts", () => {
  const f = file("a", "one x\ntwo ไทย x\nthree\n");
  for (const window of [1, 2, 3, 7, 1024]) {
    expect(lastLine(f, has("x"), 1024, window)).toBe("two ไทย x");
    expect(lastLine(f, has("one"), 1024, window)).toBe("one x");
    expect(lastLine(f, has("four"), 1024, window)).toBeNull();
  }
});

test("lastLine: a last line without a newline, an empty file, no file", () => {
  expect(lastLine(file("b", "one x\ntwo x"), has("x"), 1024, 4)).toBe("two x");
  expect(lastLine(file("c", ""), has("x"), 1024)).toBeNull();
  expect(lastLine(join(dir, "nobody"), has("x"), 1024)).toBeNull();
});

test("lastLine: stops at max, and never gives a line that max cut in two", () => {
  const f = file("d", "aaaa x\nbbbb\ncccc\n");
  expect(lastLine(f, has("x"), 10, 4)).toBeNull();
  expect(lastLine(f, has("x"), 12, 4)).toBeNull(); // "x" is inside, its line is not whole
  expect(lastLine(f, has("x"), 17, 4)).toBe("aaaa x");
});

test("tailEntries: whole lines only, broken ones left out", () => {
  const f = file("e", '{"type":"a"}\n{"type":"b"}\nbroken\n{"type":"c"}\n');
  expect(tailEntries(f, 1024).map((e) => e.type)).toEqual(["a", "b", "c"]);
  expect(tailEntries(f, 24).map((e) => e.type)).toEqual(["c"]);
  expect(tailEntries(f, 5)).toEqual([]);
});

test("sessionMessages: a transcript within the limit is what the SDK gives", async () => {
  const f = transcript(talk(6));
  const got = await sessionMessages(ID, f);
  expect(got).toHaveLength(6);
  expect(got).toEqual(await getSessionMessages(ID));
});

test("sessionMessages: over the limit, the newest messages in their order", async () => {
  const f = transcript(talk(40));
  const got = await sessionMessages(ID, f, undefined, 1000, Math.floor(statSync(f).size / 4));
  expect(got.length).toBeGreaterThan(5);
  expect(got.length).toBeLessThan(15);
  expect(got).toEqual((await getSessionMessages(ID)).slice(-got.length));
});

test("a 2.2 GB transcript is answered", async () => {
  const f = transcript(talk(6), 2_200_000_000);
  const t = performance.now();
  expect((await sessionMessages(ID, f)).map((m) => m.uuid)).toEqual([0, 1, 2, 3, 4, 5].map(uuid));
  expect(lastLine(f, (l) => l.match(/"model":"([^"]+)"/)?.[1] ?? null, 1024 * 1024)).toBe("model-a");
  expect(performance.now() - t).toBeLessThan(10_000);
});
