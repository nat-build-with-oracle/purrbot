// /api/sessions route schemas: query / body validation (422), handler checks that stay 400 / 409, and answer shapes
// normalized by the response models. `purr` is a fake; no route here reaches herdr, claude or the real config.
import { describe, expect, test } from "bun:test";
import { harness, ID } from "./harness";
import { sessionRoutes } from "../../../server/routes/sessions";

const row = { sessionId: ID, summary: "Fix the login page", lastModified: 1765445400000, cwd: "/home/you/Code/demo-app", engine: "omp", extra: "dropped" };
const keepView = { sleep: "adhoc", chosen: null, fallback: "adhoc", keep: null, team: null, live: null };

describe("/api/sessions", () => {
  test("GET list: limit coerced from the query, plain values passed, rows normalized", async () => {
    let asked: unknown;
    const h = await harness((purr) => sessionRoutes(purr), { sessions: async (q: unknown) => ((asked = q), [row]) });
    const r = await h.call("GET", "/api/sessions?limit=5&dir=/home/you/Code/demo-app");
    expect(r.status).toBe(200);
    expect(asked).toEqual({ limit: 5, dir: "/home/you/Code/demo-app" });
    expect(r.body).toEqual([{ sessionId: ID, summary: "Fix the login page", lastModified: 1765445400000, cwd: "/home/you/Code/demo-app", engine: "omp" }]);
  });

  test("GET table: the index's rows with who, project, folder and engine; then from the snapshot; meta by id from it", async () => {
    const { noteOrigin, noteOwner } = await import("../../../server/sessions/origin");
    const B = "22222222-2222-3333-4444-555555555555";
    const C = "33333333-2222-3333-4444-555555555555";
    noteOrigin(ID, "human", "web", 1000, "local");
    noteOrigin(B, "agent", "cli", 1000, "local");
    noteOwner(C, "mai");
    let asked: unknown;
    const rows = [
      { sessionId: ID, summary: "Fix the login page", customTitle: "Login", lastModified: 3, createdAt: 1, cwd: "/home/you/Code/demo-app/wt/login-fix-x", gitBranch: "login-fix" },
      { sessionId: B, summary: "Tidy", lastModified: 2, cwd: "/home/you/Code/demo-app", engine: "omp" },
      { sessionId: C, summary: "Hello", lastModified: 1, cwd: "/home/you/Code/bots/alpha/.purrbot-users/mai" },
    ];
    let calls = 0;
    const h = await harness((purr) => sessionRoutes(purr), { sessions: async (q: unknown) => ((asked = q), calls++, rows) });
    const r = await h.call("GET", "/api/sessions/table?refresh=1");
    expect(r.status).toBe(200);
    expect(asked).toEqual({ limit: 1000 });
    const body = r.body as { builtAt: number; refreshing: boolean; rows: unknown[] };
    expect(typeof body.builtAt).toBe("number");
    expect(body.refreshing).toBe(false);
    expect(body.rows).toEqual([
      { sessionId: ID, title: "Login", who: "you", whoKind: "human", via: "web", project: "/home/you/Code/demo-app", projectName: "demo-app", folder: "wt/login-fix-x", cwd: rows[0].cwd, engine: "claude", branch: "login-fix", createdAt: 1, lastModified: 3 },
      { sessionId: B, title: "Tidy", who: "agent · cli", whoKind: "agent", via: "cli", project: "/home/you/Code/demo-app", projectName: "demo-app", folder: "(root)", cwd: rows[1].cwd, engine: "omp", lastModified: 2 },
      { sessionId: C, title: "Hello", who: "mai", whoKind: "owner", project: "/home/you/Code/bots/alpha", projectName: "alpha", folder: ".purrbot-users/mai", cwd: rows[2].cwd, engine: "claude", lastModified: 1 },
    ]);
    // the next read is the snapshot: no new list, the limit cuts it
    const again = await h.call("GET", "/api/sessions/table?limit=1");
    expect(calls).toBe(1);
    expect((again.body as { rows: { sessionId: string }[] }).rows.map((x) => x.sessionId)).toEqual([ID]);
    // meta: the SDK knows no such session here (an empty CLAUDE_CONFIG_DIR), so the index's row answers
    expect((await h.call("GET", `/api/sessions/${B}/meta`)).body).toEqual({ cwd: "/home/you/Code/demo-app", title: "Tidy" });
    expect((await h.call("GET", "/api/sessions/99999999-2222-3333-4444-555555555555/meta")).status).toBe(404);
  });

  test("GET list: a limit that is not a number is 422", async () => {
    const h = await harness((purr) => sessionRoutes(purr), { sessions: async () => [] });
    const r = await h.call("GET", "/api/sessions?limit=lots");
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ on: "query", property: expect.stringContaining("limit") });
    expect(typeof (r.body as { error: string }).error).toBe("string");
  });

  test("GET history: etag header on 200, 304 when it matches", async () => {
    const msgs = [{ role: "user", uuid: "u1", blocks: [{ type: "text", text: "hi" }] }, { role: "recall", uuid: "recall-0", blocks: [], recall: { ms: 12, hits: [{ where: "a", score: 1, text: "b" }] } }];
    const h = await harness((purr) => sessionRoutes(purr), {
      history: async (_id: string, inm?: string) => (inm === '"7-r0"' ? { etag: '"7-r0"', notModified: true, messages: [] } : { etag: '"7-r0"', notModified: false, messages: msgs }),
    });
    const r = await h.call("GET", `/api/sessions/${ID}`);
    expect(r.status).toBe(200);
    expect(r.headers.get("etag")).toBe('"7-r0"');
    expect(r.body).toEqual(msgs);
    const again = await h.call("GET", `/api/sessions/${ID}`, undefined, { "if-none-match": '"7-r0"' });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe('"7-r0"');
  });

  test("a bad id stays the catch-all 404", async () => {
    const h = await harness((purr) => sessionRoutes(purr));
    const r = await h.call("POST", "/api/sessions/not-a-uuid/rename", { title: "x" });
    expect(r.status).toBe(404);
  });

  test("POST rename: a non-string title is 422; empty stays 400; a writer stays 409", async () => {
    const h = await harness((purr) => sessionRoutes(purr), { sessionWriter: () => ({ by: "herdr", pane: "w1:p2" }) });
    const bad = await h.call("POST", `/api/sessions/${ID}/rename`, { title: 5 });
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({ on: "body", property: expect.stringContaining("title") });
    expect((await h.call("POST", `/api/sessions/${ID}/rename`, { title: "  " })).status).toBe(400);
    const busy = await h.call("POST", `/api/sessions/${ID}/rename`, { title: "New name" });
    expect(busy.status).toBe(409);
    expect(busy.body).toEqual({ error: "this session is being written by herdr; rename it when that ends" });
  });

  test("GET writer: { writer } normalized", async () => {
    const h = await harness((purr) => sessionRoutes(purr), { sessionWriter: () => ({ by: "terminal", junk: 1 }) });
    const r = await h.call("GET", `/api/sessions/${ID}/writer`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ writer: { by: "terminal" } });
  });

  test("POST send: empty is 400, a live writer answers { sent, to }, not live is 409", async () => {
    let live = true;
    const h = await harness((purr) => sessionRoutes(purr), {
      sendToLive: async () => (live ? { ok: true, sent: true, to: "herdr w1:p2" } : { ok: false, status: 409, error: "not live" }),
    });
    expect((await h.call("POST", `/api/sessions/${ID}/send`, { text: " " })).status).toBe(400);
    expect((await h.call("POST", `/api/sessions/${ID}/send`, { text: 3 })).status).toBe(422);
    const ok = await h.call("POST", `/api/sessions/${ID}/send`, { text: "go on" });
    expect(ok).toMatchObject({ status: 200, body: { sent: true, to: "herdr w1:p2" } });
    live = false;
    expect(await h.call("POST", `/api/sessions/${ID}/send`, { text: "go on" })).toMatchObject({ status: 409, body: { error: "not live" } });
  });

  test("GET keep: KeepView shape; POST keep: unknown sleep stays 400, wrong types are 422", async () => {
    const h = await harness((purr) => sessionRoutes(purr), { keepView: () => keepView });
    const g = await h.call("GET", `/api/sessions/${ID}/keep?cwd=/home/you/Code/demo-app`);
    expect(g).toMatchObject({ status: 200, body: keepView });
    const bad = await h.call("POST", `/api/sessions/${ID}/keep`, { sleep: "forever" });
    expect(bad).toMatchObject({ status: 400, body: { error: "sleep must be one of adhoc, short, longrun, or null" } });
    expect((await h.call("POST", `/api/sessions/${ID}/keep`, { sleep: 1 })).status).toBe(422);
    expect((await h.call("POST", `/api/sessions/${ID}/keep`, { sleep: null, quietMin: "ten" })).status).toBe(422);
  });

  test("POST summon: a non-boolean show is 422 before anything wakes", async () => {
    const h = await harness((purr) => sessionRoutes(purr));
    const r = await h.call("POST", `/api/sessions/${ID}/summon`, { show: "yes" });
    expect(r.status).toBe(422);
  });

  test("POST fork: a non-string title is 422", async () => {
    const h = await harness((purr) => sessionRoutes(purr));
    expect((await h.call("POST", `/api/sessions/${ID}/fork`, { title: 7 })).status).toBe(422);
  });
});
