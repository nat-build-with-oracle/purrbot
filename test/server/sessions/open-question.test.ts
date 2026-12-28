// Is a question of the model's still open? The lines are the ones Claude Code 2.1.358 writes around it.
import { expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { questionOpen } from "../../../server/sessions/open-question";

const dir = mkdtempSync(join(tmpdir(), "purr-open-question-"));
let n = 0;
const line = (o: object) => JSON.stringify(o) + "\n";
const file = (...lines: object[]) => {
  const f = join(dir, `${n++}.jsonl`);
  writeFileSync(f, lines.map(line).join(""));
  return f;
};
const said = (content: unknown, more: object = {}) => ({ type: "user", isSidechain: false, message: { role: "user", content }, ...more });
const model = (id: string, ...content: object[]) => ({ type: "assistant", isSidechain: false, message: { id, role: "assistant", content } });
const ask = (id: string) => ({ type: "tool_use", id, name: "AskUserQuestion", input: { questions: [] } });
const bash = (id: string) => ({ type: "tool_use", id, name: "Bash", input: { command: "ls" } });
const result = (id: string) => said([{ type: "tool_result", tool_use_id: id, content: "ok" }]);
/** what Claude Code notes behind the question while it waits */
const notes = [{ type: "last-prompt", lastPrompt: "ask me" }, { type: "mode", mode: "normal" }, { type: "permission-mode", permissionMode: "default" }];

test("open from the moment it is asked until it is answered, and the file is read again when it changed", () => {
  const f = file(said("ask me"), model("m1", ask("t1")), ...notes);
  expect(questionOpen(f)).toBe(true);
  expect(questionOpen(f)).toBe(true);
  appendFileSync(f, line(result("t1")));
  expect(questionOpen(f)).toBe(false);
  appendFileSync(f, line(model("m2", { type: "text", text: "thank you" })));
  expect(questionOpen(f)).toBe(false);
  appendFileSync(f, line(model("m3", ask("t2"))));
  expect(questionOpen(f)).toBe(true);
});

test("other tools of the same message: their results do not answer it", () => {
  expect(questionOpen(file(said("go"), model("m1", { type: "text", text: "one moment" }), model("m1", bash("b1")), model("m1", ask("t1")), result("b1")))).toBe(true);
  expect(questionOpen(file(said("go"), model("m1", ask("t1")), model("m1", bash("b1")), result("b1"), ...notes))).toBe(true);
  expect(questionOpen(file(said("go"), model("m1", ask("t1")), model("m1", bash("b1")), result("t1"), result("b1")))).toBe(false);
});

test("closed: words of a person after it, a later message, another tool, a subagent's, none at all", () => {
  expect(questionOpen(file(model("m1", ask("t1")), said("[Request interrupted by user for tool use]")))).toBe(false);
  expect(questionOpen(file(model("m1", ask("t1")), said([{ type: "text", text: "never mind" }])))).toBe(false);
  expect(questionOpen(file(model("m1", ask("t1")), model("m2", { type: "text", text: "done" })))).toBe(false);
  expect(questionOpen(file(said("go"), model("m1", bash("b1"))))).toBe(false);
  expect(questionOpen(file(said("go"), { ...model("m1", ask("t1")), isSidechain: true }))).toBe(false);
  expect(questionOpen(file())).toBe(false);
  expect(questionOpen(join(dir, "nobody.jsonl"))).toBe(false);
});

test("a reminder of Claude Code's own does not close it, and half a line at the end does not matter", () => {
  const f = file(model("m1", ask("t1")), said("<system-reminder>…</system-reminder>", { isMeta: true }));
  expect(questionOpen(f)).toBe(true);
  appendFileSync(f, '{"type":"user","message":{"content":[{"type":"tool_re');
  expect(questionOpen(f)).toBe(true);
});
