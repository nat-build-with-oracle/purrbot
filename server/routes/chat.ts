// A chat turn and what hangs off it: start / stop a turn (NDJSON stream), the permission cards (approvals), a local
// image named in a reply, an upload, the proof log of turns, GitHub links for paths.
import { Elysia, t } from "elysia";
import { dlog } from "../core/debug";
import { githubUrls } from "../workspaces/github";
import { parsers } from "../http/http";
import { expandDir } from "../core/paths";
import { readProofs, runProof, sessionsStartedFor } from "../sessions/proof";
import { saveUpload } from "../sessions/uploads";
import { macros, UUID } from "./macros";
import { commonModels } from "../models/common";
import { chatModels } from "../models/chat";
import type { Purr } from "../app";

export const chatRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/chat", prefix: "/api", tags: ["Chat"] })
    .use(parsers)
    .use(macros)
    .model({ ...commonModels, ...chatModels })
    .decorate("purr", purr)
    // one turn, streamed as NDJSON; a closed client aborts it (the turn reads request.signal). The 200 is a stream
    // (a Response, one TurnEvent per line), so it is not in the map; the refusals before the stream are.
    .post(
      "/turn",
      {
        parse: "strict",
        body: "TurnRequest",
        response: { 400: "ErrorBody", 409: "TurnRejected" },
        detail: {
          summary: "Run one chat turn",
          description:
            "Starts a new session or resumes one and streams its events as NDJSON (application/x-ndjson, one TurnEvent per line). Leaving only detaches: the turn runs to its end; POST /api/turn/stop ends it. Called by the web chat, the CLI (ask, talk), the iOS app, rooms and the hub.",
        },
      },
      async ({ purr, request, body }) => await purr.turn(request, body),
    )
    .post(
      "/turn/stop",
      {
        parse: "strict",
        body: t.Object({
          turnId: t.Optional(t.Nullable(t.String({ description: "the turnId the turn was started with (tried first)", examples: ["turn-demo-1"] }))),
          sessionId: t.Optional(t.Nullable(t.String({ examples: ["11111111-2222-3333-4444-555555555555"] }))),
        }),
        response: { 200: "TurnStopped" },
        detail: { summary: "Stop a running turn", description: "Aborts the turn with this turnId, else the one running in this session. Called by the chat's Stop button, the CLI and the iOS app." },
      },
      ({ purr, body }) => {
        const a = (body.turnId && purr.turns.get(body.turnId)) || (body.sessionId && purr.turns.get(body.sessionId));
        dlog("turn.stop", body.sessionId ?? null, { turnId: body.turnId, found: Boolean(a) });
        if (a) a.abort();
        return { stopped: Boolean(a) };
      },
    )
    // the claude -p engine's permission prompt (mcp/approve.ts): the same card as the SDK engines
    .post(
      "/approvals/ask",
      {
        parse: "strict",
        body: t.Object({
          turn: t.Optional(t.String({ description: "the running turn's id (PURRBOT_TURN)", examples: ["turn-demo-1"] })),
          tool: t.Optional(t.String({ examples: ["Write"] })),
          input: t.Optional(t.Record(t.String(), t.Unknown(), { description: "the tool's input" })),
          toolUseId: t.Optional(t.String()),
        }),
        response: { 200: "ApprovalAskAnswer" },
        detail: {
          summary: "Ask the person about a tool call",
          description: "The claude -p engine's permission prompt (mcp/approve.ts): shows the Allow / Deny card and waits for the answer. An unknown turn or no tool is a deny.",
        },
      },
      async ({ purr, body }) => {
        const tr = body.turn ? purr.turnAsk.get(body.turn) : undefined;
        if (!tr || !body.tool) return { behavior: "deny", message: "that turn is not running in purrbot" };
        const r = await tr.canUse(body.tool, body.input ?? {}, { signal: tr.signal, toolUseID: body.toolUseId });
        return { behavior: r.behavior, updatedInput: r.updatedInput, message: r.message };
      },
    )
    .get(
      "/approvals",
      {
        query: t.Object({ session: t.Optional(t.String({ description: "only this session's cards", examples: ["11111111-2222-3333-4444-555555555555"] })) }),
        response: { 200: t.Array(chatModels.ApprovalPending) },
        detail: { summary: "List waiting approvals", description: "Tool calls waiting for Allow / Deny, all or one session's. Read by the chat, the notifications bell, the Office and the iOS app." },
      },
      ({ purr, query }) =>
        [...purr.approvals.values()].filter((a) => !query.session || a.session === query.session).map(({ id, session, cwd, tool, input, at }) => ({ id, session, cwd, tool, input, at })),
    )
    .post(
      "/approvals/:id",
      {
        match: { id: UUID },
        parse: "strict",
        body: t.Object({
          allow: t.Optional(t.Boolean({ examples: [true] })),
          always: t.Optional(t.Boolean({ description: "allow this tool for the rest of the session (in memory)" })),
          reason: t.Optional(t.String({ description: "why not, told to Claude on a deny" })),
        }),
        response: { 200: "Ok", 404: "ErrorBody" },
        detail: { summary: "Answer an approval card", description: "Allow or deny one waiting tool call; the turn carries on. Called by the chat's card and the iOS app." },
      },
      ({ purr, params, body, status }) => {
        const ap = purr.approvals.get(params.id);
        if (!ap) return status(404, { error: "that approval is no longer waiting" });
        ap.resolve({ allow: Boolean(body.allow), always: Boolean(body.always), reason: body.reason });
        return { ok: true };
      },
    )
    // a local image named in a reply (/tmp/x.png ...): shown inline in the chat; images only, loopback server
    .get(
      "/file",
      {
        query: t.Object({ path: t.Optional(t.String({ description: "an image file (png, jpeg, gif, webp, avif, svg); \"~\" expanded", examples: ["/home/you/Code/demo-app/shot.png"] })) }),
        response: { 400: "ErrorBody", 404: "ErrorBody", 413: "ErrorBody" },
        detail: { summary: "Read a local image", description: "The image file a reply names, for the chat to show inline. Images only, at most 40 MB." },
      },
      async ({ query, status }) => {
        const fp = expandDir(query.path ?? "");
        if (!/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(fp)) return status(400, { error: "images only" });
        const f = Bun.file(fp);
        if (!(await f.exists())) return status(404, { error: "not found" });
        if (f.size > 40 * 1024 * 1024) return status(413, { error: "too large" });
        // the file itself with its own type, not JSON: stays a Response
        return new Response(f, { headers: { "cache-control": "no-store" } });
      },
    )
    // the raw file is the body (not a form): read by saveUpload itself, so nothing is parsed here
    .post(
      "/upload",
      {
        parse: "none",
        query: t.Object({
          name: t.Optional(t.String({ description: "the file's name (cleaned, last 80 chars)", examples: ["shot.png"] })),
          type: t.Optional(t.String({ description: "its media type", examples: ["image/png"] })),
        }),
        response: { 200: "UploadedFile" },
        detail: {
          summary: "Stage a file for a turn",
          description: "The raw file as the body (at most 20 MB) is saved under purrbot's uploads; put { path, mediaType } in TurnRequest.attachments. An empty or too large file is a 500 { error }.",
        },
      },
      async ({ request, query }) => await saveUpload(request, query),
    )
    .get(
      "/proof",
      {
        query: t.Object({ limit: t.Optional(t.Number({ description: "newest rows to read (default 200)", examples: [50] })) }),
        // rows are whatever proof-log.jsonl holds (its shape grew over time): free-form objects
        response: { 200: t.Array(t.Unknown({ description: "one proof-log row: engine, process, dest, creds, model, session, cwd ..." })) },
        detail: { summary: "Read the proof log", description: "Which engine, process, destination and credential names each turn really used, newest first. Read by the Proof page and the CLI." },
      },
      ({ query }) => readProofs(query.limit ?? 200),
    )
    // the sessions started for a subfolder, which ran at its repo's root (#68): the CLI's talk and --resume pick
    .get(
      "/proof/started",
      {
        query: t.Object({ dir: t.Optional(t.String({ description: "an absolute folder, compared by realpath", examples: ["/home/you/Code/demo-app/web"] })) }),
        response: { 200: t.Object({ sessions: t.Array(t.String()) }) },
        detail: { summary: "List sessions started for a subfolder", description: "The sessions whose first turn was asked for this folder while running at its repo root. Used by the CLI's talk and --resume." },
      },
      ({ query }) => ({ sessions: sessionsStartedFor(query.dir ?? "") }),
    )
    .post(
      "/proof/run",
      {
        parse: "lenient",
        body: t.Object({ token: t.Optional(t.String({ description: "a maw token name to try as well ([A-Za-z0-9_-], up to 40); anything else is ignored", examples: ["alpha"] })) }),
        response: { 200: t.Object({ ok: t.Boolean(), output: t.String() }) },
        detail: { summary: "Run the engine proof", description: "Runs scripts/prove-engine.ts against this server (two engines, server env and one token) and answers its output. Called by the Proof page." },
      },
      async ({ purr, body }) => {
        const tk = body.token;
        return await runProof(purr.port, tk && /^[A-Za-z0-9_-]{1,40}$/.test(tk) ? tk : undefined);
      },
    )
    .post(
      "/github",
      {
        parse: "strict",
        body: t.Object({ paths: t.Optional(t.Array(t.String(), { description: "local paths (at most 200 are looked up)", examples: [["/home/you/Code/demo-app/README.md"]] })) }),
        response: { 200: t.Record(t.String(), t.Nullable(t.String()), { description: "path -> its GitHub URL, or null outside a GitHub repo" }) },
        detail: { summary: "Find paths on GitHub", description: "Each path's GitHub URL, read from its folder's own git remote. Called by the chat's path links." },
      },
      ({ body }) => githubUrls(body.paths ?? []),
    );
