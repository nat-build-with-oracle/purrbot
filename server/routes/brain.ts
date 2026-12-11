// The brain: a folder's memory index (brain.ts). Status, on/off, search, overview, a node, the graph, and a build
// (plain, or streamed as NDJSON: every line maw brain prints, then the result).
import { Elysia } from "elysia";
import { existsSync } from "node:fs";
import { brainBuild, brainGraph, brainNode, brainOverview, brainPending, brainSearch, brainStatus, setBrainOn } from "../core/brain";
import { traced } from "../core/debug";
import { Fail, or, parsers } from "../http/http";
import { expandDir } from "../core/paths";
import { getWorkspace } from "../workspaces/workspaces";

type Build = { cwd?: string; name?: string; title?: string; model?: string; workspace?: string };
// what a build is told about the bot and its team
const buildOf = (b: Build) => {
  const folder = expandDir(b.cwd ?? "");
  const ws = b.workspace ? getWorkspace(b.workspace) : null;
  return { name: b.name || folder.split("/").pop() || "bot", title: b.title, folder, model: b.model, team: ws?.name, mates: ws?.bots.filter((x) => x.cwd !== folder).slice(0, 12).map((x) => ({ name: x.name, title: x.title })) };
};

export const brainRoutes = new Elysia({ name: "purr/brain", prefix: "/api/brain" , tags: ["Brain"] })
  .use(parsers)
  .get("", ({ query }) =>
    or(400, () => {
      const dir = expandDir(query.cwd ?? "");
      return { ...brainStatus(dir), ...(brainPending(dir) ?? {}) };
    }),
  )
  .put("", { parse: "strict400" }, ({ body }) => or(400, () => setBrainOn(expandDir((body as { cwd?: string }).cwd ?? ""), Boolean((body as { on?: boolean }).on))))
  .post("/search", { parse: "strict400" }, ({ body }) =>
    or(400, async () => {
      const b = body as { cwd?: string; q?: string; k?: number };
      return await brainSearch(expandDir(b.cwd ?? ""), String(b.q ?? ""), Math.min(20, Math.max(1, Number(b.k ?? 5))));
    }),
  )
  .get("/overview", ({ query }) => {
    const dir = expandDir(query.cwd ?? "");
    return { ...(brainOverview(dir) ?? {}), ...(brainPending(dir) ?? {}) };
  })
  .get("/node", ({ query }) => or(400, () => brainNode(expandDir(query.cwd ?? ""), Number(query.i ?? -1))))
  .get("/graph", ({ query }) => or(400, () => brainGraph(expandDir(query.cwd ?? ""))))
  // the body is read here: a broken one is a 500 when streamed, a 400 otherwise (as the old route read it)
  .post("/build", { parse: "none" }, async ({ request, query }) => {
    if (query.stream) {
      const b = buildOf((await request.json()) as Build);
      const enc = new TextEncoder();
      return new Response(
        new ReadableStream({
          async start(ctrl) {
            const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
            try {
              const r = await brainBuild(b, (line) => send({ type: "log", line: line.slice(0, 300) }));
              send({ type: "done", status: r });
            } catch (e) {
              send({ type: "error", message: (e as Error).message });
            }
            ctrl.close();
          },
        }),
        { headers: { "content-type": "application/x-ndjson" } },
      );
    }
    return or(400, async () => {
      const b = buildOf((await request.json()) as Build);
      if (!existsSync(b.folder)) throw new Fail(400, `no such folder: ${b.folder}`);
      return await traced("brainBuild()", { folder: b.folder }, () => brainBuild(b));
    });
  });
