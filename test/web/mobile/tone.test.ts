import { describe, expect, test } from "bun:test";
import type { SessionInfo } from "../../../web/src/lib/api";
import { liveRows, toneOfState, withPanes } from "../../../web/src/mobile/tone";

const now = Date.now();
const s = (id: string, minAgo: number) => ({ sessionId: id, cwd: "/tmp/bot", lastModified: now - minAgo * 60_000 }) as SessionInfo;
const pane = (sessionId: string, status: string) => ({ sessionId, pane: "w1:p1", status, title: "" });
const words = (rows: { s: SessionInfo; word: string }[]) => rows.map((r) => `${r.s.sessionId} ${r.word}`);

describe("the phone's Live sheet uses the Office's words", () => {
  test("needs you, working, live but idle, and not live (never 'idle' for a session with no pane)", () => {
    const sessions = [s("a", 1), s("b", 2), s("c", 3), s("d", 4), s("e", 5), s("f", 6)];
    const { live, recent } = liveRows(sessions, ["b"], ["a"], [pane("c", "idle"), pane("d", "working"), pane("e", "blocked")]);
    expect(words(live)).toEqual(["a needs you", "e needs you", "b working", "d working", "c live, idle"]);
    expect(words(recent)).toEqual(["f not live"]);
  });

  test("the sessions that are not live fill the sheet to six rows, newest first", () => {
    const sessions = [s("old", 50), s("new", 1), s("mid", 9), s("x", 20), s("y", 30), s("z", 40), s("w", 45)];
    const { live, recent } = liveRows(sessions, ["x"], [], []);
    expect(words(live)).toEqual(["x working"]);
    expect(words(recent)).toEqual(["new not live", "mid not live", "y not live", "z not live", "w not live"]);
  });

  test("a session open in two panes takes the pane that says the most", () => {
    const { live } = liveRows([s("a", 1)], [], [], [pane("a", "idle"), pane("a", "blocked")]);
    expect(words(live)).toEqual(["a needs you"]);
  });

  test("a colour per state: amber asks you, the accent works, green for the rest", () => {
    expect((["need", "work", "idle", "off", "sleep"] as const).map(toneOfState)).toEqual(["waiting", "working", "idle", "idle", "idle"]);
  });
});

describe("Today and Chats count herdr panes like the Office", () => {
  test("a pane that works or asks adds to purrbot's own lists; an idle pane and no pane add nothing", () => {
    const sessions = [s("own", 1), s("paneWork", 2), s("paneAsk", 3), s("paneIdle", 4), s("none", 5)];
    const out = withPanes(sessions, ["own"], [], [pane("paneWork", "working"), pane("paneAsk", "blocked"), pane("paneIdle", "idle")]);
    expect(out.working).toEqual(["own", "paneWork"]);
    expect(out.waiting).toEqual(["paneAsk"]);
  });

  test("asking wins over working, from either source", () => {
    const out = withPanes([s("a", 1), s("b", 2)], ["a"], ["b"], [pane("a", "blocked"), pane("b", "working")]);
    expect(out.working).toEqual([]);
    expect(out.waiting).toEqual(["a", "b"]);
  });
});
