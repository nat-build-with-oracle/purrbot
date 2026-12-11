// Office 3D's data model: run with `bun test web/src/office`. No DOM: the grouping is a stub (the last folder name).
import { expect, test } from "bun:test";
import { type AgentLike, type OfficeInput, type SessionLike, CAT_COUNT, LIMITS, buildOffice, catOf, passes, stateOf, steadyOrder } from "../../../web/src/office/model";

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const MIN = 60_000;
const DAY = 86_400_000;
const keyOf = (cwd: string) => ({ key: cwd || "~", name: cwd.split("/").filter(Boolean).pop() ?? "~" });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ses = (n: number, cwd: string, ago = 5 * MIN, title = `task ${n}`): SessionLike => ({ sessionId: id(n), cwd, lastModified: NOW - ago, createdAt: NOW - ago - MIN, customTitle: title });
const pane = (n: number, status: string, cwd = "/r/a"): AgentLike => ({ sessionId: id(n), pane: `w1:p${n}`, status, cwd, title: "✳ Fixing the build" });
const input = (over: Partial<OfficeInput>): OfficeInput => ({ sessions: [], herdr: [], working: [], waiting: [], now: NOW, keyOf, ...over });

test("a state is the most urgent thing true of a session", () => {
  const none = { working: new Set<string>(), waiting: new Set<string>() };
  expect(stateOf("a", { ...none, waiting: new Set(["a"]), working: new Set(["a"]) })).toBe("need");
  expect(stateOf("a", { ...none, agent: pane(1, "blocked") })).toBe("need");
  expect(stateOf("a", { ...none, working: new Set(["a"]), agent: pane(1, "idle") })).toBe("work");
  expect(stateOf("a", { ...none, agent: pane(1, "working") })).toBe("work");
  expect(stateOf("a", { ...none, agent: pane(1, "done") })).toBe("idle");
  expect(stateOf("a", { ...none, agent: pane(1, "idle"), keep: { sleep: "adhoc" } })).toBe("idle"); // live beats asleep
  expect(stateOf("a", { ...none, keep: { sleep: "longrun", state: "slept" } })).toBe("sleep");
  expect(stateOf("a", { ...none, memberKeep: { sleep: "longrun" } })).toBe("sleep");
  expect(stateOf("a", none)).toBe("off");
});

test("filters: Live is every live state, Working and Needs you only their own", () => {
  expect(["need", "work", "idle", "sleep", "off"].filter((s) => passes(s as never, "live"))).toEqual(["need", "work", "idle"]);
  expect(passes("work", "work")).toBe(true);
  expect(passes("need", "work")).toBe(false);
  expect(passes("need", "need")).toBe(true);
  expect(passes("off", "all")).toBe(true);
});

test("one cat per session, always the same, all six get used", () => {
  expect(catOf(id(1))).toBe(catOf(id(1)));
  const seen = new Set(Array.from({ length: 200 }, (_, i) => catOf(`session-${i}`)));
  expect([...seen].every((c) => c >= 0 && c < CAT_COUNT)).toBe(true);
  expect(seen.size).toBe(CAT_COUNT);
});

test("rooms are the app's grouping; each desk has its room, state, title and seat order", () => {
  const o = buildOffice(
    input({
      sessions: [ses(1, "/r/a", 2 * MIN), ses(2, "/r/a", 50 * MIN), ses(3, "/r/b", 10 * MIN)],
      herdr: [pane(1, "working"), pane(3, "idle", "/r/b")],
      waiting: [id(2)],
    }),
  );
  expect(o.rooms.map((r) => r.name)).toEqual(["a", "b"]); // a has someone who needs you: first in line
  const a = o.rooms[0];
  expect(a.desks.map((d) => [d.title, d.state])).toEqual([
    ["task 2", "need"], // the older session keeps the first seat
    ["task 1", "work"],
  ]);
  expect(a.state).toBe("need");
  expect(a.desks[1].pane).toBe("w1:p1");
  expect(o.counts).toMatchObject({ need: 1, work: 1, idle: 1, live: 3, desks: 3 });
});

test("a live pane whose session is too new for the list still gets a desk, named by its topic", () => {
  const o = buildOffice(input({ herdr: [pane(9, "working", "/r/new")] }));
  expect(o.desks).toHaveLength(1);
  expect(o.desks[0]).toMatchObject({ id: id(9), room: "/r/new", state: "work", title: "Fixing the build" });
});

test("quiet rooms show only their newest few recent sessions; old ones get no desk", () => {
  const sessions = [
    ...Array.from({ length: 8 }, (_, i) => ses(i + 1, "/r/quiet", (i + 1) * 60 * MIN)),
    ses(50, "/r/old", 30 * DAY),
    ses(60, "/r/busy", MIN),
    ...Array.from({ length: 5 }, (_, i) => ses(61 + i, "/r/busy", (i + 2) * 60 * MIN)),
  ];
  const herdr = [60, 61, 62].map((n) => pane(n, "idle", "/r/busy"));
  const o = buildOffice(input({ sessions, herdr }));
  const room = (k: string) => o.rooms.find((r) => r.key === k);
  expect(room("/r/quiet")!.desks).toHaveLength(LIMITS.restPerRoom);
  expect(room("/r/quiet")!.desks.every((d) => d.state === "off")).toBe(true);
  expect(room("/r/old")).toBeUndefined();
  // 3 live desks leave room for one faded one
  expect(room("/r/busy")!.desks.map((d) => d.state).sort()).toEqual(["idle", "idle", "idle", "off"]);
});

test("asleep: a Sleep choice, or a team member's long run on that folder's newest session", () => {
  const o = buildOffice(
    input({
      sessions: [ses(1, "/r/a", 3 * DAY), ses(2, "/r/team", MIN), ses(3, "/r/team", 2 * DAY)],
      keep: { [id(1)]: { sleep: "adhoc" }, "member:demo/bot": { sleep: "longrun", state: "slept", cwd: "/r/team" } },
    }),
  );
  const d = (n: number) => o.desks.find((x) => x.id === id(n))!;
  expect(d(1)).toMatchObject({ state: "sleep", keep: "adhoc" });
  expect(d(2)).toMatchObject({ state: "sleep", keep: "longrun", keepState: "slept" });
  expect(d(3).state).toBe("off");
});

test("the desk cap keeps the urgent ones", () => {
  const sessions = Array.from({ length: 30 }, (_, i) => ses(i + 1, `/r/${i % 5}`, (i + 1) * MIN));
  const o = buildOffice(input({ sessions, waiting: [id(30)], working: [id(29)] }), { desks: 5, restPerRoom: 4, restDays: 14 });
  expect(o.desks).toHaveLength(5);
  expect(o.desks.some((d) => d.id === id(30) && d.state === "need")).toBe(true);
  expect(o.desks.some((d) => d.id === id(29) && d.state === "work")).toBe(true);
});

test("a team workspace: every member has a room under its own name, even with no session yet", () => {
  const o = buildOffice(
    input({
      sessions: [ses(1, "/team/shop")],
      bots: [
        { name: "demo-shop", cwd: "/team/shop", team: "Demo", chief: true },
        { name: "demo-rain", cwd: "/team/rain", team: "Demo" },
      ],
    }),
  );
  expect(o.rooms.map((r) => [r.name, r.desks.length, Boolean(r.chief)])).toEqual([
    ["demo-shop", 1, true],
    ["demo-rain", 0, false],
  ]);
});

test("pinned rooms come first", () => {
  const o = buildOffice(input({ sessions: [ses(1, "/r/a"), ses(2, "/r/b")], herdr: [pane(1, "working")], pinned: ["/r/b"] }));
  expect(o.rooms.map((r) => r.key)).toEqual(["/r/b", "/r/a"]);
});

test("steady order: a room keeps its place when others get busier; new rooms join at the end", () => {
  const order = new Map<string, number>();
  expect(steadyOrder([{ key: "a" }, { key: "b" }], order).map((r) => r.key)).toEqual(["a", "b"]);
  expect(steadyOrder([{ key: "c" }, { key: "b" }, { key: "a" }], order).map((r) => r.key)).toEqual(["a", "b", "c"]);
  expect(steadyOrder([{ key: "c" }, { key: "a" }], order, true).map((r) => r.key)).toEqual(["c", "a"]);
});
