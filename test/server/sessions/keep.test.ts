// keep.ts's keeper, with herdr faked: run with `bun test keep.test.ts`. Its own PURRBOT_DATA_DIR (a temp folder), so
// this machine's ~/.config/purrbot/keep.json is never touched. (It used to set HOME, which moved nothing: Bun's
// os.homedir() ignores a HOME changed at run time, and every run emptied the real keep.json. See datadir.ts.)
import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PURRBOT_DATA_DIR = mkdtempSync(join(tmpdir(), "purr-keep-"));
const { keeperTick, readKeep, setKeep, engineFor, memberKey, sleepOf, quietOf } = await import("../../../server/sessions/keep");
type Deps = Parameters<typeof keeperTick>[0];

const ID = "11111111-2222-3333-4444-555555555555";
const agent = (status = "idle") => ({ sessionId: ID, pane: "w1:p1", hsession: "default", status, title: "", cwd: "/home/nat" });

function deps(over: Partial<Deps> = {}) {
  const calls: string[] = [];
  const d: Deps = {
    agents: () => [],
    waiting: () => [],
    starting: () => false,
    wake: async (id, hs, pane) => (calls.push(`wake ${id.slice(0, 4)} ${hs} ${pane ?? "-"}`), { ok: true, hsession: hs, pane: pane ?? "w2:p1" }),
    sleep: async (id) => (calls.push(`sleep ${id.slice(0, 4)}`), { ok: true }),
    ensureHerdr: (hs) => (calls.push(`herdr ${hs}`), true),
    generation: () => ({ gen: "g1", ageMs: 10 * 60_000 }),
    quietMs: () => 0,
    members: () => [],
    wakeMember: async (ws, bot, pane) => (calls.push(`member ${ws}/${bot} ${pane ?? "-"}`), { ok: true, pane: pane ?? "w9:p1" }),
    ...over,
  };
  return { d, calls };
}

beforeEach(() => {
  for (const id of Object.keys(readKeep())) setKeep(id, null);
});

test("ad hoc and short pick the turn engine; long run and no choice leave it to the folder", () => {
  setKeep(ID, { sleep: "adhoc" });
  expect(engineFor(ID)).toBe("cli");
  setKeep(ID, { sleep: "short" });
  expect(engineFor(ID)).toBe("pool");
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat" });
  expect(engineFor(ID)).toBeUndefined();
  setKeep(ID, null);
  expect(engineFor(ID)).toBeUndefined();
});

test("a live long run is marked awake under its herdr server", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat" });
  const { d, calls } = deps({ agents: () => [agent()] });
  await keeperTick(d);
  expect(calls).toEqual([]);
  expect(readKeep()[ID]).toMatchObject({ state: "awake", pane: "w1:p1", hsession: "default", gen: "g1" });
});

test("after a restart (new herdr server) it is woken again, in its old pane", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", state: "awake", pane: "w1:p1", hsession: "default", gen: "old" });
  const { d, calls } = deps();
  await keeperTick(d);
  expect(calls).toEqual(["wake 1111 default w1:p1"]);
  expect(readKeep()[ID].state).toBe("waking");
});

test("a pane closed while the same herdr server kept running counts as a person's sleep: not woken", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", state: "awake", pane: "w1:p1", hsession: "default", gen: "g1" });
  const { d, calls } = deps();
  await keeperTick(d);
  expect(calls).toEqual([]);
  expect(readKeep()[ID]).toMatchObject({ sleep: "adhoc", state: "stopped" });
});

test("no herdr running: start it, wake on a later pass; a just-started herdr gets time to restore first", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", state: "awake", gen: "old" });
  const a = deps({ generation: () => null });
  await keeperTick(a.d);
  expect(a.calls).toEqual(["herdr default"]);
  const b = deps({ generation: () => ({ gen: "g2", ageMs: 5_000 }) });
  await keeperTick(b.d);
  expect(b.calls).toEqual([]);
  expect(readKeep()[ID].state).toBe("waking");
});

test("a claude still starting in its folder is waited for, not started twice", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", state: "awake", gen: "old" });
  const { d, calls } = deps({ waiting: () => [{ ...agent(), sessionId: "" }] });
  await keeperTick(d);
  expect(calls).toEqual([]);
});

test("three wakes that do not hold in 15 min: failed, until someone wakes it again", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", gen: "old" });
  const { d, calls } = deps({ wake: async () => (calls.push("wake"), { ok: false, error: "no such session" }) });
  for (let i = 0; i < 5; i++) await keeperTick(d);
  expect(calls).toEqual(["wake", "wake", "wake"]);
  expect(readKeep()[ID].state).toBe("failed");
});

test("long run with a quiet time falls asleep when idle that long, never while working", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", quietMin: 60 });
  const working = deps({ agents: () => [agent("working")], quietMs: () => 2 * 3600_000 });
  await keeperTick(working.d);
  expect(working.calls).toEqual([]);
  const idle = deps({ agents: () => [agent("idle")], quietMs: () => 2 * 3600_000 });
  await keeperTick(idle.d);
  expect(idle.calls).toEqual(["sleep 1111"]);
  expect(readKeep()[ID]).toMatchObject({ sleep: "adhoc", state: "slept" });
});

test("a choice changed while a pass ran wins over the pass", async () => {
  setKeep(ID, { sleep: "longrun", cwd: "/home/nat", gen: "old" });
  const { d } = deps({ wake: async () => (setKeep(ID, { sleep: "short" }), { ok: true, hsession: "default", pane: "w2:p1" }) });
  await keeperTick(d);
  expect(readKeep()[ID].sleep).toBe("short");
});

// a team member whose team file says sleep: longrun (workspaces.ts longRunMembers)
const MK = memberKey("governor-sim", "prat-wiang-oracle");
const member = { key: MK, ws: "governor-sim", bot: "prat-wiang-oracle", name: "ปราชญ์เวียง", cwd: "/home/nat/.purrbot-bots/governor-sim/prat-wiang-oracle", hsession: "governor-sim" };
const inFolder = (over = {}) => ({ sessionId: "99999999-0000-0000-0000-000000000000", pane: "w5:p1", hsession: "governor-sim", status: "idle", title: "", cwd: member.cwd, ...over });

test("team files: sleep and quiet words", () => {
  expect([sleepOf("longrun"), sleepOf("Long run"), sleepOf("ad-hoc"), sleepOf("short"), sleepOf("nap"), sleepOf(3)]).toEqual(["longrun", "longrun", "adhoc", "short", undefined, undefined]);
  expect([quietOf("4h"), quietOf("90m"), quietOf(240), quietOf("1.5h"), quietOf("soon"), quietOf(0)]).toEqual([240, 90, 240, 90, undefined, undefined]);
});

test("a member its team file calls long run gets an entry and is woken through its team", async () => {
  const { d, calls } = deps({ members: () => [member] });
  await keeperTick(d);
  expect(calls).toEqual(["member governor-sim/prat-wiang-oracle -"]);
  expect(readKeep()[MK]).toMatchObject({ sleep: "longrun", state: "waking", cwd: member.cwd, member: { ws: "governor-sim", name: "ปราชญ์เวียง" } });
});

test("a member is awake when a claude runs in its folder, whatever its session", async () => {
  const { d, calls } = deps({ members: () => [member], agents: () => [inFolder()] });
  await keeperTick(d);
  expect(calls).toEqual([]);
  expect(readKeep()[MK]).toMatchObject({ state: "awake", pane: "w5:p1", hsession: "governor-sim", gen: "g1" });
});

test("a member a person put to sleep stays asleep, also after a restart, until someone wakes it", async () => {
  setKeep(MK, { sleep: "longrun", cwd: member.cwd, member: { ws: member.ws, bot: member.bot, name: member.name }, state: "awake", pane: "w5:p1", hsession: "governor-sim", gen: "g1" });
  const closed = deps({ members: () => [member] });
  await keeperTick(closed.d);
  expect(closed.calls).toEqual([]);
  expect(readKeep()[MK]).toMatchObject({ sleep: "longrun", state: "stopped" });
  const restarted = deps({ members: () => [member], generation: () => ({ gen: "g2", ageMs: 10 * 60_000 }) });
  await keeperTick(restarted.d);
  expect(restarted.calls).toEqual([]);
  expect(readKeep()[MK].state).toBe("stopped");
});

test("after a restart a member is woken again, in the pane herdr brought back", async () => {
  setKeep(MK, { sleep: "longrun", cwd: member.cwd, member: { ws: member.ws, bot: member.bot, name: member.name }, state: "awake", pane: "w5:p1", hsession: "governor-sim", gen: "old" });
  const { d, calls } = deps({ members: () => [member] });
  await keeperTick(d);
  expect(calls).toEqual(["member governor-sim/prat-wiang-oracle w5:p1"]);
  expect(readKeep()[MK].state).toBe("waking");
});

test("a member its file no longer calls long run loses its entry; a session's own choice is untouched", async () => {
  setKeep(MK, { sleep: "longrun", cwd: member.cwd, member: { ws: member.ws, bot: member.bot, name: member.name }, state: "awake", gen: "g1" });
  setKeep(ID, { sleep: "short" });
  const { d, calls } = deps({ members: () => [] });
  await keeperTick(d);
  expect(calls).toEqual([]);
  expect(readKeep()[MK]).toBeUndefined();
  expect(readKeep()[ID].sleep).toBe("short");
});

test("a long-run member falls asleep after its quiet time and stays long run in its file", async () => {
  const quiet = { ...member, quietMin: 60 };
  const { d, calls } = deps({ members: () => [quiet], agents: () => [inFolder()], quietMs: () => 2 * 3600_000 });
  await keeperTick(d);
  expect(calls).toEqual(["sleep 9999"]);
  expect(readKeep()[MK]).toMatchObject({ sleep: "longrun", state: "slept" });
  const later = deps({ members: () => [quiet] });
  await keeperTick(later.d);
  expect(later.calls).toEqual([]);
});
