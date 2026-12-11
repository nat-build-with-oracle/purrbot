import { expect, test } from "bun:test";
import { flagFor, sortRows, THROWAWAY, type AgentRow } from "../../../server/herdr/agents";

const pane = { kind: "pane" as const, agent: "claude", sessionId: "s1" };

test("flagFor: the flag rules, one case each (agents table, 2026-12-10)", () => {
  expect(flagFor({ ...pane, status: "working", ageMin: 0.2 })).toBe("");
  expect(flagFor({ ...pane, status: "working", ageMin: 25 })).toBe("STALLED"); // a hung turn keeps "working"
  expect(flagFor({ ...pane, status: "working", ageMin: 25, stalledMin: 30 })).toBe("");
  expect(flagFor({ ...pane, status: "blocked", ageMin: 1 })).toBe("BLOCKED");
  expect(flagFor({ ...pane, status: "idle", ageMin: 13 * 60 })).toBe("stale");
  expect(flagFor({ ...pane, status: "idle", ageMin: 13 * 60, staleHours: 24 })).toBe("");
  expect(flagFor({ ...pane, status: "idle", ageMin: 13 * 60, restoreError: true })).toBe("GHOST"); // viral wE:p2N
  expect(flagFor({ ...pane, sessionId: "", status: "idle", ageMin: null })).toBe("WAITING"); // first-run prompt
  expect(flagFor({ ...pane, agent: "omp", sessionId: "", status: "idle", ageMin: null })).toBe(""); // not claude: no WAITING
});

test("flagFor: a background record with no claude daemon is dead, whatever it says (8bd188d8)", () => {
  const bg = { kind: "background" as const, agent: "claude", sessionId: "b1", ageMin: 12000 };
  expect(flagFor({ ...bg, status: "blocked", daemon: false })).toBe("DEADREC");
  expect(flagFor({ ...bg, status: "busy", daemon: false })).toBe("DEADREC");
  expect(flagFor({ ...bg, status: "done", daemon: false })).toBe("");
  expect(flagFor({ ...bg, status: "blocked", daemon: true })).toBe("BLOCKED");
  expect(flagFor({ ...bg, status: "busy", daemon: true })).toBe("");
  expect(flagFor({ kind: "headless", agent: "claude", sessionId: "h1", status: "headless", ageMin: 99999 })).toBe("");
});

test("sortRows: flagged first, then working, headless, done, idle; newest first inside", () => {
  const r = (status: string, flag: AgentRow["flag"], ageMin: number): AgentRow => ({ kind: "pane", agent: "claude", status, flag, ageMin, sessionId: `${status}-${ageMin}` });
  const got = sortRows([r("idle", "", 1), r("done", "", 5), r("idle", "stale", 900), r("working", "", 3), r("working", "STALLED", 40), r("headless", "", 2), r("working", "", 1)]);
  expect(got.map((x) => x.sessionId)).toEqual(["working-40", "working-1", "working-3", "headless-2", "done-5", "idle-1", "idle-900"]);
});

test("THROWAWAY: temp and probe folders only", () => {
  expect(THROWAWAY.test("/private/var/folders/41/x/T/bench-cc-t53k")).toBe(true);
  expect(THROWAWAY.test("/tmp/cmp3")).toBe(true);
  expect(THROWAWAY.test("/Users/beta/.oracle/probe-cwd")).toBe(true);
  expect(THROWAWAY.test("/opt/Code/github.com/laris-co/erp-oracle")).toBe(false);
});
