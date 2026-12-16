// origin.ts: who started a session (human / agent) and when a human last spoke in it. Its own PURRBOT_DATA_DIR, so
// this machine's ~/.config/purrbot/origins.json is never touched.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Value } from "typebox/value";

const dir = mkdtempSync(join(tmpdir(), "purr-origin-"));
process.env.PURRBOT_DATA_DIR = dir;
const { noteOrigin, copyOrigin, originFields, originOf, readOrigins } = await import("../../../server/sessions/origin");
const { Session } = await import("../../../server/models/sessions");
const { TurnRequest } = await import("../../../server/models/chat");

const A = "11111111-2222-3333-4444-555555555555";
const B = "22222222-2222-3333-4444-555555555555";
const C = "33333333-2222-3333-4444-555555555555";

test("only the word human is a human; anything else, or nothing, is an agent", () => {
  expect(originOf("human")).toBe("human");
  expect(originOf("agent")).toBe("agent");
  expect(originOf(undefined)).toBe("agent");
  expect(originOf("Human")).toBe("agent");
});

test("a session with no record is unknown", () => {
  expect(originFields("99999999-2222-3333-4444-555555555555")).toEqual({ origin: "unknown" });
});

test("the first turn fixes the origin; a later human turn sets humanAt", () => {
  process.env.PURRBOT_DATA_DIR = dir;
  noteOrigin(A, "agent", "cli", 1000);
  expect(originFields(A)).toEqual({ origin: "agent" });
  noteOrigin(A, "human", "web", 2000);
  expect(originFields(A)).toEqual({ origin: "agent", humanAt: 2000 });
  noteOrigin(A, "agent", "cli", 3000);
  const e = readOrigins()[A];
  expect(e).toEqual({ origin: "agent", via: "cli", at: 1000, agent: 3000, human: 2000 });
  // written to the data folder, nowhere else
  expect(JSON.parse(readFileSync(join(dir, "origins.json"), "utf8"))[A].origin).toBe("agent");
});

test("a human's first turn is the human's", () => {
  noteOrigin(B, "human", "web", 5000);
  expect(originFields(B)).toEqual({ origin: "human", humanAt: 5000 });
});

test("a fork keeps the original's origin; whoever forked it spoke last", () => {
  copyOrigin(B, C, "agent", "sdk");
  const e = readOrigins()[C];
  expect(e.origin).toBe("human");
  expect(e.agent).toBeGreaterThan(0);
});

test("not a session id, or a bad via, is not written as given", () => {
  expect(noteOrigin("../x", "human")).toBeNull();
  const D = "44444444-2222-3333-4444-555555555555";
  noteOrigin(D, "human", "Not A Via!");
  expect(readOrigins()[D].via).toBeUndefined();
});

test("the models carry the new fields (the response model strips undeclared keys)", () => {
  const row = { sessionId: A, summary: "x", lastModified: 1, origin: "human", humanAt: 5 };
  expect(Value.Check(Session, row)).toBe(true);
  expect(Value.Check(Session, { ...row, origin: "robot" })).toBe(false);
  expect(Value.Check(TurnRequest, { prompt: "hi", origin: "human", via: "web" })).toBe(true);
});

test("by (who ran it) is kept from the first note only", () => {
  process.env.PURRBOT_DATA_DIR = dir;
  const E = "55555555-2222-3333-4444-555555555555";
  noteOrigin(E, "human", "web", 1000, "nat");
  noteOrigin(E, "agent", "cli", 2000, "someone-else");
  expect(readOrigins()[E]).toEqual({ origin: "human", via: "web", at: 1000, by: "nat", human: 1000, agent: 2000 });
});
