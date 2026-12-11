// A parked warm process must not answer for a session another process wrote to after it parked (engine test
// 2026-12-11: solis woke in herdr, learned CHARLIE in its pane, slept again; a parked process would still know only
// ALPHA and BRAVO and append its answer beside the pane's turns).
import { expect, test } from "bun:test";
import { modelFits, STALE_SLACK_MS, writtenSince } from "../../../server/engines/pool";

test("written after the process parked: stale, so the next turn resumes fresh", () => {
  const parked = 1_000_000;
  expect(writtenSince(parked, parked + STALE_SLACK_MS + 1)).toBe(true);
  expect(writtenSince(parked, parked + 60_000)).toBe(true);
});

test("its own last lines, or nothing newer: the parked process is reused", () => {
  const parked = 1_000_000;
  expect(writtenSince(parked, parked - 5_000)).toBe(false);
  expect(writtenSince(parked, parked + STALE_SLACK_MS)).toBe(false);
  expect(writtenSince(parked, null)).toBe(false);
  expect(writtenSince(parked, undefined)).toBe(false);
});

test("modelFits: a resume that names no model takes the session's warm process; a different model does not", () => {
  const w = { model: "opus", actual: "claude-opus-5-5" };
  expect(modelFits("", w)).toBe(true); // second turn of a new session: resume, no model named
  expect(modelFits("opus", w)).toBe(true);
  expect(modelFits("claude-opus-5-5", w)).toBe(true);
  expect(modelFits("sonnet", w)).toBe(false);
});
