// The purr SDK against a stand-in server (Bun.serve on a free port): requests, errors of every kind, NDJSON and SSE
// streams, onError, with(). Nothing here reads or writes a file.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Purr, PurrError } from "../../sdk/index";

type Seen = { method: string; path: string; type: string | null; auth: string | null; body: string };
const seen: Seen[] = [];
let server: ReturnType<typeof Bun.serve>;
let url = "";
const enc = new TextEncoder();
// a body that arrives in pieces, cut in the middle of a line
const pieces = (parts: string[], ms = 5) =>
  new ReadableStream<Uint8Array>({
    async start(c) {
      for (const p of parts) {
        c.enqueue(enc.encode(p));
        await Bun.sleep(ms);
      }
      c.close();
    },
  });

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? "" : await req.text();
      seen.push({ method: req.method, path: u.pathname + u.search, type: req.headers.get("content-type"), auth: req.headers.get("authorization"), body });
      const json = (v: unknown, status = 200) => Response.json(v, { status });
      switch (u.pathname) {
        case "/api/info":
          return json({ machine: "test", version: "0.6.0" });
        case "/api/herdr":
          return json([{ sessionId: "s1", pane: "w1:p1", hsession: "default", status: "idle", title: "" }]);
        case "/api/workspaces/nope":
          return json({ error: "no such workspace" }, 404);
        case "/api/old":
          return json({ error: "not found" }, 404);
        case "/api/broken":
          return new Response("Bad Gateway", { status: 502 });
        case "/api/slow":
          await Bun.sleep(400);
          return json({ late: true });
        case "/api/turn":
          return new Response(pieces(['{"type":"init","sessionId":"s1","model":"m","cwd":"/x","claudeCode":"1"}\n{"type":"del', 'ta","text":"hi"}\n\n', '{"type":"result","subtype":"success"}']), {
            headers: { "content-type": "application/x-ndjson" },
          });
        case "/api/stall":
          return new Response(pieces(['{"type":"init","sessionId":"s1","model":"m","cwd":"/x","claudeCode":"1"}\n', ""], 300), { headers: { "content-type": "application/x-ndjson" } });
        case "/api/turn/stop":
          return json({ stopped: true });
        case "/api/debug":
          return new Response(pieces([": ping\n\n", 'data: {"seq":1,"t":1,"session":"s1","kind":"turn.start","data":{}}\n', '\ndata: {"seq":2,"t":2,"session":null,"kind":"app.http","data":{}}\n\n']), {
            headers: { "content-type": "text/event-stream" },
          });
        case "/api/upload":
          return json({ path: "/tmp/u/a.txt", mediaType: u.searchParams.get("type"), name: u.searchParams.get("name"), size: body.length });
        default:
          return json({ error: "not found" }, 404);
      }
    },
  });
  url = `http://127.0.0.1:${server.port}`;
});
afterAll(() => server.stop(true));

const last = () => seen[seen.length - 1];
// a port nothing listens on: a server bound for a moment, then stopped
const closedUrl = () => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const u = `http://127.0.0.1:${s.port}`;
  s.stop(true);
  return u;
};
const caught = async (p: Promise<unknown> | (() => Promise<unknown>)): Promise<PurrError> => {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    expect(e).toBeInstanceOf(PurrError);
    return e as PurrError;
  }
  throw new Error("expected a PurrError");
};

describe("calls", () => {
  test("GET answers JSON, with no body and no content-type", async () => {
    const purr = new Purr({ url });
    expect(await purr.info()).toEqual({ machine: "test", version: "0.6.0" } as never);
    expect(last()).toMatchObject({ method: "GET", path: "/api/info", type: null, body: "" });
  });

  test("POST sends JSON; query values and path parts are encoded", async () => {
    const purr = new Purr({ url });
    await purr.stop("s1");
    expect(last()).toMatchObject({ method: "POST", path: "/api/turn/stop", type: "application/json", body: '{"sessionId":"s1"}' });
    await caught(purr.startedFor("/tmp/a b&c"));
    expect(last().path).toBe("/api/proof/started?dir=%2Ftmp%2Fa%20b%26c");
    await caught(purr.workspaces.get("a/b"));
    expect(last().path).toBe("/api/workspaces/a%2Fb");
    await purr.herdr.agents({ fresh: true });
    expect(last().path).toBe("/api/herdr?fresh=1");
    await purr.herdr.agents();
    expect(last().path).toBe("/api/herdr");
  });

  test("PUT for plugin settings", async () => {
    await caught(new Purr({ url }).plugins.update("mqtt", { on: true }));
    expect(last()).toMatchObject({ method: "PUT", path: "/api/plugin-library/mqtt", body: '{"on":true}' });
  });

  test("a raw upload goes as it is, its name and type in the query", async () => {
    const r = await new Purr({ url }).upload(new TextEncoder().encode("hello"), { name: "a.txt", type: "text/plain" });
    expect(r).toEqual({ path: "/tmp/u/a.txt", mediaType: "text/plain", name: "a.txt", size: 5 });
    expect(last()).toMatchObject({ type: "application/octet-stream", body: "hello", path: "/api/upload?name=a.txt&type=text%2Fplain" });
  });

  test("no hidden idle cut: every fetch goes with Bun's 360 s timeout off (issue #78)", async () => {
    let init: (RequestInit & { timeout?: boolean }) | undefined;
    const spy = ((u: string, i: RequestInit) => ((init = i), fetch(u, i))) as unknown as typeof fetch;
    await new Purr({ url, fetch: spy }).info();
    expect(init?.timeout).toBe(false);
  });

  test("a token goes as Authorization: Bearer, extra headers too", async () => {
    await new Purr({ url, token: "t0k" }).info();
    expect(last().auth).toBe("Bearer t0k");
    await new Purr({ url }).info();
    expect(last().auth).toBeNull();
  });

  test("the address: PURRBOT_URL by default, else 127.0.0.1:4747, never a trailing slash", () => {
    const was = process.env.PURRBOT_URL;
    try {
      process.env.PURRBOT_URL = "http://example.test:9/";
      expect(new Purr().url).toBe("http://example.test:9");
      delete process.env.PURRBOT_URL;
      expect(new Purr().url).toBe("http://127.0.0.1:4747");
      expect(new Purr({ url: "http://other:1//" }).url).toBe("http://other:1");
    } finally {
      if (was === undefined) delete process.env.PURRBOT_URL;
      else process.env.PURRBOT_URL = was;
    }
  });
});

describe("errors", () => {
  test("refused: the server's own words, its status and body", async () => {
    const e = await caught(new Purr({ url }).workspaces.get("nope"));
    expect(e).toMatchObject({ kind: "http", stage: "request", status: 404, error: "no such workspace", method: "GET", path: "/api/workspaces/nope", url });
    expect(e.body).toEqual({ error: "no such workspace" });
    expect(e.missingRoute).toBe(false);
    expect(e.message).toBe("no such workspace");
  });

  test("an older server: 404 not found is a missing route", async () => {
    const e = await caught(new Purr({ url }).request("GET", "/api/old"));
    expect(e.missingRoute).toBe(true);
  });

  test("an answer that is not JSON: HTTP <status>, the text kept as the body", async () => {
    const e = await caught(new Purr({ url }).request("GET", "/api/broken"));
    expect(e).toMatchObject({ kind: "http", status: 502, error: "HTTP 502", body: "Bad Gateway" });
  });

  test("no server: unreachable, with fetch's own error as the cause", async () => {
    const dead = closedUrl();
    const e = await caught(new Purr({ url: dead }).info());
    expect(e).toMatchObject({ kind: "unreachable", status: null, url: dead, path: "/api/info" });
    expect(e.message).toBe(`no purrbot server answers at ${dead}`);
    expect(String((e.cause as { code?: string })?.code ?? (e.cause as Error)?.message)).toMatch(/ECONNREFUSED|connect/i);
  });

  test("a timeout: its own kind, the client's or the call's", async () => {
    const e = await caught(new Purr({ url, timeout: 50 }).request("GET", "/api/slow"));
    expect(e).toMatchObject({ kind: "timeout", error: "no answer in 0.05 s" });
    const f = await caught(new Purr({ url }).request("GET", "/api/slow", undefined, { timeout: 60 }));
    expect(f.kind).toBe("timeout");
  });

  test("stopped by the caller: aborted, not a timeout", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    const e = await caught(new Purr({ url, timeout: 5000 }).request("GET", "/api/slow", undefined, { signal: ac.signal }));
    expect(e).toMatchObject({ kind: "aborted", stage: "request" });
  });

  test("onError sees each failure before it is thrown; it may throw its own", async () => {
    const got: PurrError[] = [];
    const purr = new Purr({ url, onError: (e) => void got.push(e) });
    await caught(purr.workspaces.get("nope"));
    expect(got.map((e) => e.status)).toEqual([404]);
    const loud = new Purr({
      url,
      onError: (e) => {
        throw new Error(`stop: ${e.error}`);
      },
    });
    await expect(loud.workspaces.get("nope")).rejects.toThrow("stop: no such workspace");
  });

  test("with(): the same options, some changed", async () => {
    const got: string[] = [];
    const purr = new Purr({ url, token: "a", onError: (e) => void got.push(e.error) });
    const quiet = purr.with({ onError: undefined });
    await caught(quiet.workspaces.get("nope"));
    expect(got).toEqual([]);
    expect(last().auth).toBe("Bearer a");
    const other = purr.with({ url: closedUrl() });
    expect(other.url).not.toBe(url);
    await caught(other.info());
    expect(got.length).toBe(1);
  });
});

describe("streams", () => {
  test("a turn's NDJSON: one event per line, lines cut across chunks, blank lines skipped, the last without a newline", async () => {
    const events = [];
    for await (const e of new Purr({ url }).turn({ prompt: "hi", cwd: "/x" })) events.push(e);
    expect(events.map((e) => e.type)).toEqual(["init", "delta", "result"]);
    expect(events[1]).toEqual({ type: "delta", text: "hi" });
    // an SDK caller is an agent unless it says otherwise (server/sessions/origin.ts)
    expect(seen.find((s) => s.path === "/api/turn")?.body).toBe('{"origin":"agent","via":"sdk","prompt":"hi","cwd":"/x"}');
  });

  test("a turn can say a human typed it", async () => {
    seen.length = 0;
    for await (const _ of new Purr({ url }).turn({ prompt: "hi", cwd: "/x", origin: "human", via: "app" }));
    expect(JSON.parse(seen.find((s) => s.path === "/api/turn")!.body!)).toMatchObject({ origin: "human", via: "app" });
  });

  test("a refused stream throws before any event", async () => {
    const e = await caught(async () => {
      for await (const _ of new Purr({ url }).stream("/api/old", {})) void _;
    });
    expect(e).toMatchObject({ kind: "http", status: 404, method: "POST" });
    expect(e.missingRoute).toBe(true);
  });

  test("the debug log's Server-Sent Events: each data line parsed, comments skipped", async () => {
    const got = [];
    for await (const e of new Purr({ url }).debug("s1")) got.push(e);
    expect(got.map((e) => e.seq)).toEqual([1, 2]);
    expect(seen.find((s) => s.path.startsWith("/api/debug"))?.path).toBe("/api/debug?session=s1");
  });

  test("a stream that stalls past the timeout: kind timeout, stage stream, after the events that came", async () => {
    const got: string[] = [];
    const e = await caught(async () => {
      for await (const ev of new Purr({ url, timeout: 100 }).stream<{ type: string }>("/api/stall", {})) got.push(ev.type);
    });
    expect(got).toEqual(["init"]);
    expect(e).toMatchObject({ kind: "timeout", stage: "stream", error: "no answer in 0.1 s" });
  });

  test("leaving a stream early closes it", async () => {
    for await (const e of new Purr({ url }).turn({ prompt: "x", cwd: "/x" })) {
      expect(e.type).toBe("init");
      break;
    }
  });
});
