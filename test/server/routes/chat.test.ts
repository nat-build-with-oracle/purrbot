// routes/chat.ts and routes/term.ts behind the real shell: validation (422), the refusals before a turn's stream, and
// answer shapes. purr is a fake: no turn is ever started, no upload written, no terminal opened.
import { describe, expect, test } from "bun:test";
import { status } from "elysia";
import { harness, ID } from "./harness";
import { chatRoutes } from "../../../server/routes/chat";
import { termRoutes } from "../../../server/routes/term";

// a stand-in for app.ts turn(): its refusals before the stream, as status() values, and the body it was given
const seen: unknown[] = [];
const fakeTurn = async (_req: Request, body: { prompt?: string | null; sessionId?: string | null }) => {
  seen.push(body);
  if (!(body.prompt ?? "").trim()) return status(400, { error: "empty prompt" });
  if (body.sessionId === ID) return status(409, { error: "this session is being written by herdr pane w1:p2", writer: { by: "herdr", pane: "w1:p2", hsession: "demo" } });
  return new Response('{"type":"delta","text":"hi"}\n', { headers: { "content-type": "application/x-ndjson" } });
};

describe("POST /api/turn", () => {
  test("a malformed TurnRequest is 422 { error, on, property }", async () => {
    const h = await harness((p) => chatRoutes(p), { turn: fakeTurn });
    const r = await h.call("POST", "/api/turn", { prompt: 5, cwd: "/home/you/Code/demo-app" });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ on: "body", property: "prompt" });
    expect(typeof (r.body as { error: string }).error).toBe("string");
    const a = await h.call("POST", "/api/turn", { prompt: "hi", attachments: "shot.png" });
    expect(a.status).toBe(422);
    expect(a.body).toMatchObject({ on: "body", property: "attachments" });
  });

  test("an empty prompt is the route's 400; a busy session is 409 with its writer kept", async () => {
    const h = await harness((p) => chatRoutes(p), { turn: fakeTurn });
    const e = await h.call("POST", "/api/turn", { prompt: "  ", cwd: "/home/you/Code/demo-app" });
    expect(e).toMatchObject({ status: 400, body: { error: "empty prompt" } });
    const b = await h.call("POST", "/api/turn", { prompt: "hi", sessionId: ID });
    expect(b.status).toBe(409);
    expect(b.body).toEqual({ error: "this session is being written by herdr pane w1:p2", writer: { by: "herdr", pane: "w1:p2", hsession: "demo" } });
  });

  test("what clients send today passes: null sessionId (web), engine (CLI), extra keys; the 200 stream stays a stream", async () => {
    const h = await harness((p) => chatRoutes(p), { turn: fakeTurn });
    seen.length = 0;
    const r = await h.call("POST", "/api/turn", {
      prompt: "hi",
      cwd: "/home/you/Code/demo-app",
      sessionId: null,
      engine: "cli",
      debug: false,
      attachments: [{ path: "/home/you/x.png", mediaType: "image/png" }],
      turnId: "turn-demo-1",
      somethingNew: 1,
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/x-ndjson");
    expect(r.body).toEqual({ type: "delta", text: "hi" });
    expect(seen[0]).toMatchObject({ prompt: "hi", sessionId: null, engine: "cli", turnId: "turn-demo-1" });
  });
});

describe("turn stop and approvals", () => {
  test("stop: malformed is 422, unknown is stopped false, a running turn is aborted", async () => {
    const ac = new AbortController();
    const h = await harness((p) => chatRoutes(p), { turns: new Map([["turn-demo-1", ac]]) });
    expect((await h.call("POST", "/api/turn/stop", { turnId: 7 })).status).toBe(422);
    expect(await h.call("POST", "/api/turn/stop", { sessionId: null })).toMatchObject({ status: 200, body: { stopped: false } });
    expect(await h.call("POST", "/api/turn/stop", { turnId: "turn-demo-1" })).toMatchObject({ status: 200, body: { stopped: true } });
    expect(ac.signal.aborted).toBe(true);
  });

  test("GET /api/approvals answers the card fields only, filtered by session", async () => {
    const approvals = new Map([
      ["a", { id: ID, session: "s1", cwd: "/home/you/Code/demo-app", tool: "Write", input: { file_path: "x" }, at: 1, resolve: () => {} }],
      ["b", { id: "b", session: null, cwd: "", tool: "Bash", input: null, at: 2, resolve: () => {} }],
    ]);
    const h = await harness((p) => chatRoutes(p), { approvals });
    const all = await h.call("GET", "/api/approvals");
    expect(all.status).toBe(200);
    expect(all.body).toEqual([
      { id: ID, session: "s1", cwd: "/home/you/Code/demo-app", tool: "Write", input: { file_path: "x" }, at: 1 },
      { id: "b", session: null, cwd: "", tool: "Bash", input: null, at: 2 },
    ]);
    expect(((await h.call("GET", "/api/approvals?session=s1")).body as unknown[]).length).toBe(1);
  });

  test("answer a card: 422 for a non-boolean allow, 404 when gone, ok when waiting", async () => {
    let got: unknown = null;
    const approvals = new Map([[ID, { resolve: (a: unknown) => (got = a) }]]);
    const h = await harness((p) => chatRoutes(p), { approvals });
    expect((await h.call("POST", `/api/approvals/${ID}`, { allow: "yes" })).status).toBe(422);
    expect(await h.call("POST", "/api/approvals/22222222-2222-3333-4444-555555555555", { allow: true })).toMatchObject({ status: 404 });
    expect(await h.call("POST", "/api/approvals/not-a-uuid", { allow: true })).toMatchObject({ status: 404, body: { error: "not found" } });
    expect(await h.call("POST", `/api/approvals/${ID}`, { allow: true, always: true })).toMatchObject({ status: 200, body: { ok: true } });
    expect(got).toEqual({ allow: true, always: true, reason: undefined });
  });

  test("approvals/ask: an unknown turn is a deny, a running one answers with the person's answer", async () => {
    const turnAsk = new Map([["turn-demo-1", { signal: new AbortController().signal, canUse: async () => ({ behavior: "allow", updatedInput: { a: 1 }, updatedPermissions: [] }) }]]);
    const h = await harness((p) => chatRoutes(p), { turnAsk });
    expect(await h.call("POST", "/api/approvals/ask", { turn: "nope", tool: "Write" })).toMatchObject({ status: 200, body: { behavior: "deny", message: "that turn is not running in purrbot" } });
    expect(await h.call("POST", "/api/approvals/ask", { turn: "turn-demo-1", tool: "Write", input: {} })).toEqual(expect.objectContaining({ status: 200, body: { behavior: "allow", updatedInput: { a: 1 } } }));
    expect((await h.call("POST", "/api/approvals/ask", { turn: "turn-demo-1", tool: 3 })).status).toBe(422);
  });
});

describe("files, proof, github, upload", () => {
  test("/file is images only; /proof limit must be a number; /proof/started answers sessions", async () => {
    const h = await harness((p) => chatRoutes(p));
    expect(await h.call("GET", "/api/file?path=/home/you/notes.txt")).toMatchObject({ status: 400, body: { error: "images only" } });
    expect(await h.call("GET", "/api/file?path=/home/you/none-here.png")).toMatchObject({ status: 404 });
    expect(await h.call("GET", "/api/proof?limit=abc")).toMatchObject({ status: 422, body: { on: "query", property: "limit" } });
    expect(await h.call("GET", "/api/proof?limit=5")).toMatchObject({ status: 200, body: [] });
    expect(await h.call("GET", "/api/proof/started?dir=/home/you/Code/demo-app")).toMatchObject({ status: 200, body: { sessions: [] } });
  });

  test("/github: paths must be strings; the answer maps each path to a URL or null", async () => {
    const h = await harness((p) => chatRoutes(p));
    expect((await h.call("POST", "/api/github", { paths: "x" })).status).toBe(422);
    expect(await h.call("POST", "/api/github", {})).toMatchObject({ status: 200, body: {} });
    const r = await h.call("POST", "/api/github", { paths: ["/home/you/none-here/README.md"] });
    expect(r).toMatchObject({ status: 200, body: { "/home/you/none-here/README.md": null } });
  });

  test("/upload: an empty body is refused before anything is written", async () => {
    const h = await harness((p) => chatRoutes(p));
    const r = await h.call("POST", "/api/upload?name=shot.png&type=image/png", "", { "content-type": "application/octet-stream" });
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ error: "empty upload" });
  });
});

describe("GET /api/term", () => {
  test("a refusal from termData is its status with { error }", async () => {
    const h = await harness((p) => termRoutes(p), { termData: () => ({ status: 409, error: "a chat turn is running on this session; open the terminal when it ends" }) });
    expect(await h.call("GET", `/api/term?session=${ID}`)).toMatchObject({ status: 409, body: { error: "a chat turn is running on this session; open the terminal when it ends" } });
  });
});
