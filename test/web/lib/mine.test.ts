// lib/mine.ts: which sessions are the human's (Home and the sidebar's History show those by default), and the display
// guess for old sessions with no record.
import { afterAll, beforeEach, expect, test } from "bun:test";

const store = new Map<string, string>();
const had = "localStorage" in globalThis;
afterAll(() => void (had || delete (globalThis as { localStorage?: unknown }).localStorage));
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { isMine, looksAgent, markOpened, openedHere, readHistoryFilter, saveHistoryFilter } = await import("../../../web/src/lib/mine");
beforeEach(() => store.clear());

const row = (o: Record<string, unknown> = {}) => ({ sessionId: "11111111-2222-3333-4444-555555555555", summary: "Fix the login page", lastModified: 1, ...o }) as never;

test("a human's session, one a human spoke in, or one opened here is yours; an agent's or an unknown one is not", () => {
  const none = new Set<string>();
  expect(isMine(row({ origin: "human" }), none)).toBe(true);
  expect(isMine(row({ origin: "agent", humanAt: 5 }), none)).toBe(true);
  expect(isMine(row({ origin: "agent" }), none)).toBe(false);
  expect(isMine(row({ origin: "unknown" }), none)).toBe(false);
  markOpened("11111111-2222-3333-4444-555555555555");
  expect(isMine(row({ origin: "unknown" }), openedHere())).toBe(true);
});

test("opened here: newest first, no repeats", () => {
  markOpened("a");
  markOpened("b");
  markOpened("a");
  expect([...openedHere()]).toEqual(["a", "b"]);
});

test("the agent guess is for rows with no record only, and reads the first words", () => {
  expect(looksAgent(row({ origin: "unknown", firstPrompt: "Read CALM-HOME-BRIEF.md in this folder and do it." }))).toBe(true);
  expect(looksAgent(row({ origin: "unknown", summary: "TYPEBOX-BRIEF.md phase 0" }))).toBe(true);
  expect(looksAgent(row({ origin: "unknown", firstPrompt: "PANE wSV:p2 (build) rc=0" }))).toBe(true);
  expect(looksAgent(row({ origin: "unknown", firstPrompt: "can you fix the login page" }))).toBe(false);
  expect(looksAgent(row({ origin: "human", firstPrompt: "Read X-BRIEF.md" }))).toBe(false);
  expect(looksAgent(row({ origin: "agent" }))).toBe(true);
});

test("the History filter is kept per browser, yours by default", () => {
  expect(readHistoryFilter()).toBe("mine");
  saveHistoryFilter("all");
  expect(readHistoryFilter()).toBe("all");
});
