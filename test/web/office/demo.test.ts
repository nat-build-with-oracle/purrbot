// Office 3D's demo fleet (#/office?demo=N): run with `bun test web/src/office`.
import { expect, test } from "bun:test";
import { DEMO_MAX, demoFleet, demoId, isDemoId } from "../../../web/src/office/demo";
import { buildOffice } from "../../../web/src/office/model";

const T = Date.UTC(2026, 11, 7, 9, 30, 0);
const keyOf = (cwd: string) => ({ key: cwd, name: cwd.split("/").pop() ?? cwd });

test("the same count and time give the same fleet, with ids the session route accepts", () => {
  const a = demoFleet(48, T);
  expect(demoFleet(48, T)).toEqual(a);
  expect(a.sessions).toHaveLength(48);
  expect(a.sessions.every((s) => /^[0-9a-f-]{36}$/.test(s.sessionId) && isDemoId(s.sessionId))).toBe(true);
  expect(demoId(255)).toBe("0ff1ce00-0000-4000-8000-0000000000ff");
});

test("cats change what they do over time, but never their room, title or age", () => {
  const a = demoFleet(60, T);
  const b = demoFleet(60, T + 60_000);
  expect(b.sessions).toEqual(a.sessions);
  const state = (f: typeof a) => f.sessions.map((s) => (f.waiting.includes(s.sessionId) ? "need" : f.working.includes(s.sessionId) ? "work" : (f.herdr.find((h) => h.sessionId === s.sessionId)?.status ?? (f.keep[s.sessionId] ? "sleep" : "off"))));
  expect(state(b)).not.toEqual(state(a));
});

test("a busy demo office has every state in it, and its size is capped", () => {
  const o = buildOffice({ ...demoFleet(120, T), now: T, keyOf });
  expect(o.counts.need).toBeGreaterThan(0);
  expect(o.counts.work).toBeGreaterThan(0);
  expect(o.counts.idle).toBeGreaterThan(0);
  expect(o.counts.sleep).toBeGreaterThan(0);
  expect(o.rooms.length).toBeGreaterThan(5);
  expect(demoFleet(10_000, T).sessions).toHaveLength(DEMO_MAX);
});
