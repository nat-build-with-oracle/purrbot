import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasAnswer, neverAnswered } from "../../../server/sessions/answered";

const dir = mkdtempSync(join(tmpdir(), "purr-answered-"));
const file = (name: string, lines: object[]) => {
  const f = join(dir, `${name}.jsonl`);
  writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return f;
};
const prompt = { type: "user", message: { role: "user", content: "say ok" } };
const limit = {
  type: "assistant",
  isApiErrorMessage: true,
  error: "rate_limit",
  message: { content: [{ type: "text", text: "You've hit your weekly limit · resets 2am" }] },
};
const reply = { type: "assistant", message: { content: [{ type: "text", text: "ok" }] } };

describe("hasAnswer (#155)", () => {
  test("only Claude Code's error line: never answered", () => {
    const f = file("dead", [{ type: "queue-operation" }, prompt, limit]);
    expect(hasAnswer(f)).toBe(false);
    expect(neverAnswered(f)).toBe(true);
  });
  test("a prompt and no reply yet (a turn still running, a fake in a test): kept", () => {
    expect(hasAnswer(file("silent", [prompt]))).toBeNull();
    expect(neverAnswered(file("silent2", [prompt]))).toBe(false);
  });
  test("another engine's file (no Claude lines at all): kept", () => {
    expect(neverAnswered(file("rollout", [{ type: "session_meta" }, { type: "response_item" }]))).toBe(false);
  });
  test("an error first, a real reply later: answered", () => {
    expect(hasAnswer(file("later", [prompt, limit, prompt, reply]))).toBe(true);
  });
  test("a real reply: answered", () => {
    expect(neverAnswered(file("live", [prompt, reply]))).toBe(false);
  });
  test("no such file: unknown, kept", () => {
    expect(hasAnswer(join(dir, "missing.jsonl"))).toBeNull();
    expect(neverAnswered(join(dir, "missing.jsonl"))).toBe(false);
  });
  test("an error line that only carries error (no isApiErrorMessage): not an answer", () => {
    expect(hasAnswer(file("err-only", [prompt, { type: "assistant", error: "authentication_failed", message: { content: [] } }]))).toBe(false);
  });
});
