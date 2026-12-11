// /openapi and /openapi/json (server/http/openapi.ts) behind purrbot's shell: the pair gate, the hosted-site refusal,
// the document's title, version, tags and a route's path. app.handle() only: no port, a throwaway data folder.
import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Elysia, t } from "elysia";

let app: { handle: (r: Request) => Promise<Response> };
let token = "";
beforeAll(async () => {
  process.env.PURRBOT_DATA_DIR = mkdtempSync(join(tmpdir(), "purr-openapi-"));
  const { shell } = await import("../../../server/http/http");
  const { docs } = await import("../../../server/http/openapi");
  const { pairToken } = await import("../../../server/http/pair");
  token = pairToken();
  // a stand-in route plugin shaped like server/routes/*.ts (a prefix, a tag, a schema)
  const routes = new Elysia({ name: "test/sessions", prefix: "/api/sessions", tags: ["Sessions"] }).post(
    "/:id/rename",
    { body: t.Object({ title: t.String() }), detail: { summary: "Rename a session" } },
    ({ body }) => ({ ok: true, title: body.title }),
  );
  const a = shell({ machine: "test", websocket: {} }).use(routes);
  a.use(docs("26.12.11"));
  app = a;
});

// app.handle() has no socket, so every request counts as remote: the pair token is what lets it in
const get = (path: string, headers: Record<string, string> = {}) =>
  app.handle(new Request(`http://127.0.0.1:4799${path}`, { headers: { authorization: `Bearer ${token}`, ...headers } }));

describe("/openapi", () => {
  test("the document: purrbot API, the calver version, tags, the route with its body schema", async () => {
    const res = await get("/openapi/json");
    expect(res.status).toBe(200);
    const doc = (await res.json()) as {
      info: { title: string; version: string };
      tags: { name: string }[];
      paths: Record<string, Record<string, { tags?: string[]; summary?: string; requestBody?: unknown }>>;
    };
    expect(doc.info.title).toBe("purrbot API");
    expect(doc.info.version).toBe("26.12.11");
    expect(doc.tags.map((x) => x.name)).toContain("Sessions");
    const op = doc.paths["/api/sessions/{id}/rename"]?.post;
    expect(op?.tags).toEqual(["Sessions"]);
    expect(op?.summary).toBe("Rename a session");
    expect(JSON.stringify(op?.requestBody)).toContain('"title"');
    // the web app's catch-all files and the JSON 404 are not operations
    expect(Object.keys(doc.paths).some((p) => p === "/*" || p === "/api/*")).toBe(false);
  });

  test("the page is Scalar at a pinned version, titled purrbot API", async () => {
    const res = await get("/openapi");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("purrbot API");
    expect(html).toContain("@scalar/api-reference@1.88.0");
  });

  test("an unpaired device is refused, like for /api/*", async () => {
    const res = await app.handle(new Request("http://127.0.0.1:4799/openapi/json"));
    expect(res.status).toBe(401);
    const page = await app.handle(new Request("http://127.0.0.1:4799/openapi"));
    expect(page.status).toBe(401);
  });

  test("a page on a hosted site (ginger / lilac / flame) may not read it", async () => {
    for (const p of ["/openapi", "/openapi/json"]) {
      const res = await get(p, { origin: "https://ginger.buildwithoracle.com" });
      expect(res.status).toBe(403);
    }
  });
});
