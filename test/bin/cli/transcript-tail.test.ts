// LineTail and FolderTails: reading Claude Code transcripts as they grow (talk --wait, the Discord bridge).
import { afterAll, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FolderTails, LineTail } from "../../../bin/cli/transcript-tail";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-tail-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const line = (o: unknown) => JSON.stringify(o) + "\n";
const thai = "ภาษาไทยสามไบต์ต่อตัว".repeat(800); // every letter 3 bytes in UTF-8

/** a transcript whose byte `back` before the end is in the middle of a Thai letter (as dustboy-ble's was) */
function thaiTranscript(file: string, back: number) {
  for (let pad = 0; pad < 3; pad++) {
    const body = Array.from({ length: 14 }, () => line({ type: "assistant", message: { content: [{ type: "text", text: thai }] } })).join("") + line({ type: "system", pad: "x".repeat(pad) });
    const bytes = Buffer.from(body);
    const b = bytes[bytes.length - back];
    if (b >= 0x80 && b < 0xc0) return writeFileSync(file, bytes), bytes.length;
  }
  throw new Error("no padding put the start inside a letter");
}

test("LineTail: a start inside a Thai letter does not cost the next line (dustboy-ble, 2026-12-10)", () => {
  const f = join(tmp, "thai.jsonl");
  thaiTranscript(f, 200_000);
  const t = LineTail.back(f, 200_000);
  const first = t.read();
  expect(() => JSON.parse(first[0])).toThrow(); // the first line read is cut: it does not parse, and is passed over
  expect(first.slice(1).every((l) => JSON.parse(l).type)).toBe(true);
  expect(t.off).toBe(statSync(f).size); // the offset is the file's end in bytes, not 2-4 bytes past it
  // our message lands after that first read: it comes back whole
  appendFileSync(f, line({ type: "user", message: { content: "[from purrbot CLI] are you there?" } }));
  expect(JSON.parse(t.read()[0]).message.content).toBe("[from purrbot CLI] are you there?");
});

test("LineTail: a line still being written waits for its newline", () => {
  const f = join(tmp, "half.jsonl");
  writeFileSync(f, line({ a: 1 }) + '{"b":');
  const t = new LineTail(f, 0);
  expect(t.read()).toEqual(['{"a":1}']);
  expect(t.read()).toEqual([]);
  appendFileSync(f, "2}\n");
  expect(t.read()).toEqual(['{"b":2}']);
});

test("FolderTails: the message lands in another transcript than the one herdr names (pigment, 2026-12-10)", () => {
  const dir = mkdtempSync(join(tmp, "proj-"));
  const named = join(dir, "14e2d5b5.jsonl"); // herdr's: silent since before the send
  const real = join(dir, "08d13d76.jsonl"); // the pane's session now
  const other = join(dir, "c476924d.jsonl"); // an old one, not written again
  for (const f of [named, real, other]) writeFileSync(f, line({ type: "summary" }));
  const old = new Date(Date.now() - 3600_000);
  for (const f of [named, real, other]) utimesSync(f, old, old);
  const since = Date.now() - 1000;
  const tails = new FolderTails(dir, named, since);
  expect(tails.read()).toEqual([{ file: named, lines: ['{"type":"summary"}'] }]); // only the named one so far

  appendFileSync(real, line({ type: "user", message: { content: "[from purrbot CLI] hi" } }));
  const got = tails.read();
  expect(got.map((g) => g.file)).toEqual([named, real]); // written since the send: read too, from 200 KB back
  expect(got[1].lines.map((l) => JSON.parse(l).type)).toEqual(["summary", "user"]);

  tails.keep(real);
  appendFileSync(real, line({ type: "assistant" }));
  appendFileSync(named, line({ type: "assistant", stray: true }));
  appendFileSync(other, line({ type: "assistant", stray: true }));
  expect(tails.read()).toEqual([{ file: real, lines: ['{"type":"assistant"}'] }]); // kept: the others are not read
});
