// purrbot-lite: the smallest purrbot server (Nat, 2026-12-15). It answers only what `purrbot ask` and `talk` need to
// run a turn: GET /api/info (lite: true) and POST /api/turn, the same request and NDJSON stream as the full server.
// Each turn is a direct turn (server/lite/turn.ts) on the engine the request names (engine: claude when none, codex,
// thclaws ...: server/lite/engines.ts), e.g. `claude -p --resume <id>` in the folder, its .envrc through direnv.
// No UI, no plugins, no pool, no queue, no approvals, no sessions list: the CLI reads those from this machine itself
// when it sees lite: true.
import { hostname } from "node:os";
import type { TurnRequest } from "../models/chat";
import { DirectRefused, planDirect, runDirect } from "./turn";
import { originOf } from "../sessions/origin";
import { directEngineViews, type DirectEngineView } from "./engines";

/** what GET /api/info answers on purrbot-lite */
export type LiteInfo = { lite: true; machine: string; version: string; claude: string | null; pid: number; engines: DirectEngineView[] };

/** the sessions a lite turn is writing now: a second turn on one of them is refused (one writer per .jsonl) */
const busy = new Set<string>();

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** the lite server's whole API */
export function liteHandler(version: string): (req: Request) => Promise<Response> {
  return async (req) => {
    const u = new URL(req.url);
    if (req.method === "GET" && u.pathname === "/api/info") {
      const info: LiteInfo = { lite: true, machine: hostname().split(".")[0], version, claude: process.env.PURRBOT_CLAUDE || Bun.which("claude") || null, pid: process.pid, engines: await directEngineViews() };
      return json(info);
    }
    if (req.method === "POST" && u.pathname === "/api/turn") {
      let body: TurnRequest;
      try {
        body = (await req.json()) as TurnRequest;
      } catch {
        return json({ error: "the body is not JSON" }, 400);
      }
      if (!body.cwd) return json({ error: "cwd is needed: purrbot-lite has no default folder" }, 400);
      const session = body.sessionId || null;
      if (session && busy.has(session)) return json({ error: `session ${session} is answering another lite turn`, writer: { by: "lite" } }, 409);
      let plan;
      try {
        plan = await planDirect({ folder: body.cwd.replace(/^~(?=\/|$)/, process.env.HOME ?? "~"), session, prompt: body.prompt ?? "", model: body.model && body.model !== "default" ? body.model : null, permissionMode: body.permissionMode, engine: body.engine, origin: originOf(body.origin), via: "lite" });
      } catch (e) {
        if (!(e instanceof DirectRefused)) throw e;
        if (e.kind === "pane") return json({ error: e.message, writer: { by: e.holder?.by ?? "herdr", pane: e.holder?.pane ?? null, hsession: e.holder?.hsession ?? null } }, 409);
        return json({ error: e.message }, e.kind === "no-bin" ? 500 : 400);
      }
      if (session) busy.add(session);
      const abort = new AbortController();
      const enc = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(ctl) {
          try {
            for await (const e of runDirect(plan, abort.signal, { trace: body.trace, queuedAt: body.queuedAt, from: body.from, via: body.via ?? "lite" })) ctl.enqueue(enc.encode(JSON.stringify(e) + "\n"));
          } catch (err) {
            ctl.enqueue(enc.encode(JSON.stringify({ type: "error", message: String((err as Error)?.message ?? err) }) + "\n"));
          } finally {
            if (session) busy.delete(session);
            ctl.close();
          }
        },
        // the client left: the turn stops the way Ctrl-C stops it (what was written stays in the .jsonl)
        cancel() {
          abort.abort();
        },
      });
      return new Response(stream, { headers: { "content-type": "application/x-ndjson" } });
    }
    return json({ error: "not found", lite: true }, 404);
  };
}
