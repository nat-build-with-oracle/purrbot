// A chat turn and what hangs off it: start / stop a turn (NDJSON stream), the permission cards (approvals), a local
// image named in a reply, an upload, the proof log of turns, GitHub links for paths.
import { Elysia } from "elysia";
import { dlog } from "../core/debug";
import { githubUrls } from "../workspaces/github";
import { parsers } from "../http/http";
import { expandDir } from "../core/paths";
import { readProofs, runProof, sessionsStartedFor } from "../sessions/proof";
import { saveUpload } from "../sessions/uploads";
import { macros, UUID } from "./macros";
import type { Purr } from "../app";

export const chatRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/chat", prefix: "/api" , tags: ["Chat"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    // one turn, streamed as NDJSON; a closed client aborts it (the turn reads request.signal)
    .post("/turn", { parse: "none" }, async ({ purr, request }) => await purr.turn(request, await request.json()))
    .post("/turn/stop", { parse: "strict" }, ({ purr, body }) => {
      const b = body as { turnId?: string; sessionId?: string };
      const a = (b.turnId && purr.turns.get(b.turnId)) || (b.sessionId && purr.turns.get(b.sessionId));
      dlog("turn.stop", b.sessionId ?? null, { turnId: b.turnId, found: Boolean(a) });
      if (a) a.abort();
      return { stopped: Boolean(a) };
    })
    // the claude -p engine's permission prompt (mcp/approve.ts): the same card as the SDK engines
    .post("/approvals/ask", { parse: "strict" }, async ({ purr, body }) => {
      const b = body as { turn?: string; tool?: string; input?: Record<string, unknown>; toolUseId?: string };
      const t = b.turn ? purr.turnAsk.get(b.turn) : undefined;
      if (!t || !b.tool) return { behavior: "deny", message: "that turn is not running in purrbot" };
      const r = await t.canUse(b.tool, b.input ?? {}, { signal: t.signal, toolUseID: b.toolUseId });
      return { behavior: r.behavior, updatedInput: r.updatedInput, message: r.message };
    })
    .get("/approvals", ({ purr, query }) =>
      [...purr.approvals.values()].filter((a) => !query.session || a.session === query.session).map(({ id, session, cwd, tool, input, at }) => ({ id, session, cwd, tool, input, at })),
    )
    .post("/approvals/:id", { match: { id: UUID }, parse: "strict" }, ({ purr, params, body, status }) => {
      const ap = purr.approvals.get(params.id);
      if (!ap) return status(404, { error: "that approval is no longer waiting" });
      const b = body as { allow?: boolean; always?: boolean; reason?: string };
      ap.resolve({ allow: Boolean(b.allow), always: Boolean(b.always), reason: b.reason });
      return { ok: true };
    })
    // a local image named in a reply (/tmp/x.png ...): shown inline in the chat; images only, loopback server
    .get("/file", async ({ query, status }) => {
      const fp = expandDir(query.path ?? "");
      if (!/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(fp)) return status(400, { error: "images only" });
      const f = Bun.file(fp);
      if (!(await f.exists())) return status(404, { error: "not found" });
      if (f.size > 40 * 1024 * 1024) return status(413, { error: "too large" });
      return new Response(f, { headers: { "cache-control": "no-store" } });
    })
    .post("/upload", { parse: "none" }, async ({ request }) => await saveUpload(request, new URL(request.url)))
    .get("/proof", ({ query }) => readProofs(Number(query.limit ?? 200)))
    // the sessions started for a subfolder, which ran at its repo's root (#68): the CLI's talk and --resume pick
    .get("/proof/started", ({ query }) => ({ sessions: sessionsStartedFor(query.dir ?? "") }))
    .post("/proof/run", { parse: "lenient" }, async ({ purr, body }) => {
      const t = (body as { token?: string }).token;
      return await runProof(purr.port, typeof t === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(t) ? t : undefined);
    })
    .post("/github", { parse: "strict" }, ({ body }) => {
      const p = (body as { paths?: string[] }).paths;
      return githubUrls(Array.isArray(p) ? p.filter((x) => typeof x === "string") : []);
    });
