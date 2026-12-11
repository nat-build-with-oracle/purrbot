import { describe, expect, test } from "bun:test";
import { isProbeSession, listWithoutProbes } from "../../../server/engines/probe-sessions";

const probe = "/Users/me/.oracle/probe-cwd";
const work = "/Users/me/work";

describe("probe sessions stay out of the session list", () => {
  test("a probe is a session in ~/.oracle/probe-cwd, on any machine's home", () => {
    expect(isProbeSession({ cwd: "/Users/beta/.oracle/probe-cwd" })).toBe(true);
    expect(isProbeSession({ cwd: "/home/nat/.oracle/probe-cwd/" })).toBe(true);
    expect(isProbeSession({ cwd: "/Users/beta/.oracle/probe-cwd-notes" })).toBe(false);
    expect(isProbeSession({ cwd: "/opt/Code/github.com/x/probe-cwd" })).toBe(false);
    expect(isProbeSession({})).toBe(false);
  });

  test("a full page of real chats, newest first, even when the newest rows are nearly all probes", async () => {
    // the newest 400 rows: 1 real chat in 10; older rows: 1 probe in 4 (dense now, sparse before, as on m5)
    const rows = Array.from({ length: 6000 }, (_, i) => ({ id: i, cwd: i < 400 ? (i % 10 === 9 ? work : probe) : i % 4 === 0 ? probe : work }));
    const state = { rowsPerChat: 1 };
    const asked: number[] = [];
    const list = async (n: number) => (asked.push(n), rows.slice(0, n));
    for (const limit of [200, 200, 300]) {
      const before = asked.length;
      const page = await listWithoutProbes(limit, list, state);
      expect(page.length).toBe(limit);
      expect(page.every((r) => r.cwd === work)).toBe(true);
      expect(page.map((r) => r.id)).toEqual(rows.filter((r) => r.cwd === work).slice(0, limit).map((r) => r.id));
      expect(asked.length - before).toBeLessThanOrEqual(2);
    }
    expect(asked.length).toBeLessThanOrEqual(4); // once measured, a page takes one call
  });

  test("no probes: the page is the plain newest rows, in one call", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: i, cwd: "/w" }));
    const asked: number[] = [];
    const out = await listWithoutProbes(100, async (n) => (asked.push(n), rows.slice(0, n)), { rowsPerChat: 1 });
    expect(out.map((r) => r.id)).toEqual(rows.slice(0, 100).map((r) => r.id));
    expect(asked.length).toBe(1);
  });

  test("fewer chats than asked: every chat there is, without looping", async () => {
    const rows = [{ cwd: work }, { cwd: probe }, { cwd: work }];
    const asked: number[] = [];
    const out = await listWithoutProbes(50, async (n) => (asked.push(n), rows.slice(0, n)), { rowsPerChat: 1 });
    expect(out.length).toBe(2);
    expect(asked.length).toBe(1);
  });
});
