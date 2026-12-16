// #146 end to end, on a whole test server (test-server.ts: own port, own data, fake claude that answers after 300 ms):
// a turn sent with a trace, a queue time and a sender comes back with that trace in init, leaves one proof row with its
// end folded in, and GET /api/timings answers its wait / wake / work / cost. A user reads only their own turns' timings.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { cookieOf, REMOTE, startServer } from "./test-server";
// 20 s a test, set here at the top: see test-server.ts for why a file that starts a test server needs it
setDefaultTimeout(20_000);

let s: Awaited<ReturnType<typeof startServer>>;
type Ev = { type: string; [k: string]: any };
const events = (text: string): Ev[] =>
  text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

beforeAll(async () => {
  s = await startServer({ FAKE_CLAUDE_WAKE_MS: "300" });
}, 30_000);
afterAll(async () => {
  await s?.stop();
});

describe("timings of a turn", () => {
  const folder = () => join(s.dir, "bots", "lisa-oracle");
  let session = "";

  test("the caller's trace comes back in init; the result carries api time and tokens", async () => {
    mkdirSync(folder(), { recursive: true });
    const queuedAt = Date.now() - 1500;
    const r = await s.call("POST", "/api/turn", { prompt: "hi", cwd: folder(), engine: "cli", trace: "oc-e2e-1", queuedAt, from: "iss", via: "oracle-chat" });
    expect(r.status).toBe(200);
    const ev = events(r.text);
    const init = ev.find((e) => e.type === "init")!;
    expect(init.trace).toBe("oc-e2e-1");
    session = init.sessionId;
    expect(ev.find((e) => e.type === "result")).toMatchObject({ apiMs: 1, costUsd: 0.0012, tokens: { in: 7, out: 3, cacheRead: 100, cacheWrite: 20 } });
  });

  test("GET /api/timings: wait, wake, work and cost of that message", async () => {
    const r = await s.call("GET", "/api/timings");
    expect(r.status).toBe(200);
    const t = r.body.find((x: { trace: string }) => x.trace === "oc-e2e-1");
    expect(t).toMatchObject({ session, oracle: "lisa-oracle", engine: "cli", model: "fake", from: "iss", via: "oracle-chat", ok: true, error: null, costUsd: 0.0012, numTurns: 1 });
    expect(t.waitMs).toBeGreaterThanOrEqual(1500);
    expect(t.waitMs).toBeLessThan(5000);
    expect(t.wakeMs).toBeGreaterThanOrEqual(300); // the fake's slow first answer
    expect(t.workMs).toBeGreaterThanOrEqual(0);
    expect(t.totalMs).toBe(t.endedAt - t.queuedAt);
    expect((await s.call("GET", "/api/timings?oracle=nobody")).body).toEqual([]);
  });

  test("the proof log keeps one row for the turn, its end folded in", async () => {
    const rows = (await s.call("GET", "/api/proof")).body.filter((x: { trace?: string }) => x.trace === "oc-e2e-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ engine: "cli", session, ok: true, costUsd: 0.0012 });
    expect(rows[0].endedAt).toBeGreaterThan(rows[0].startedAt);
  });

  test("no trace sent: purrbot makes one", async () => {
    const r = await s.call("POST", "/api/turn", { prompt: "again", cwd: folder(), engine: "cli" });
    const init = events(r.text).find((e) => e.type === "init")!;
    expect(init.trace).toMatch(/^t-[0-9a-f-]{36}$/);
    expect((await s.call("GET", "/api/timings")).body.some((x: { trace: string }) => x.trace === init.trace)).toBe(true);
  });

  test("a user reads only their own sessions' timings, and is the sender of their own turns", async () => {
    const bot = join(s.dir, "bots", "alpha");
    mkdirSync(bot, { recursive: true });
    expect((await s.call("POST", "/api/workspaces/new", { name: "Demo team" })).status).toBe(200);
    expect((await s.call("POST", "/api/workspaces/demo-team/add", { cwd: bot, name: "Alpha" })).status).toBe(200);
    const inv = await s.call("POST", "/api/users/invite", { login: "mai", name: "Mai" });
    const token = new URL(inv.body.link).searchParams.get("invite")!;
    const acc = await s.call("POST", "/api/auth/invite", { token, password: "correct horse battery" }, REMOTE);
    const mai = { ...REMOTE, cookie: cookieOf(acc.headers) };
    const r = await s.call("POST", "/api/turn", { prompt: "hello", workspace: "demo-team", bot: "alpha", trace: "mai-1", from: "someone-else" }, mai);
    expect(r.status).toBe(200);
    const mine = (await s.call("GET", "/api/timings", undefined, mai)).body as { trace: string; from: string }[];
    expect(mine.map((x) => x.trace)).toEqual(["mai-1"]);
    expect(mine[0].from).toBe("mai");
    // the admin sees all three
    expect((await s.call("GET", "/api/timings")).body.length).toBeGreaterThanOrEqual(3);
  });
});
