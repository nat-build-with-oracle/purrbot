// Sessions: the list, one session's history, and what can be done to one (rename, fork, file, summon into herdr,
// release, keep, status). Server state comes in as `purr` (server.ts), everything else from its own module.
import { Elysia, t } from "elysia";
import { forkSession, renameSession, tagSession } from "@anthropic-ai/claude-agent-sdk";
import { dlog, traced } from "../core/debug";
import { herdrEnv, machineName, paneResume } from "../core/env";
import { bareScreen, herdrAgents, herdrAgentsAsync, herdrArgs, herdrSessions, runInHerdr, showInWezterm, spaceLabel } from "../herdr/herdr";
import { keepOf, setKeep, SLEEPS, type Sleep } from "../sessions/keep";
import { commonModels } from "../models/common";
import { HistoryMessage, Session, SessionTableSnapshot, sessionModels, Writer } from "../models/sessions";
import { sessionTable } from "../sessions/table";
import { sessionIndexOf } from "../sessions/index";
import { ompSessionFile } from "../engines/omp";
import { readProofs } from "../sessions/proof";
import { copyOrigin, noteOrigin, originOf } from "../sessions/origin";
import { botForPath, sessionTag } from "../workspaces/workspaces";
import { parsers } from "../http/http";
import { macros, UUID } from "./macros";
import { scratchRefusal } from "../engines/user-sandbox";
import type { Purr } from "../app";
import { engineSessionOf } from "../engines/engine-sessions";
import { answerAsk, AskRefused, type AskPane } from "../herdr/ask-answer";
import { askAt, type AskMenu } from "../herdr/ask-menu";
import { checkHealth, screenTail, worstOf } from "../sessions/health";
import { closeSync, openSync, readSync, statSync } from "node:fs";

const OMP_NO_FORK = "an omp session: Fork and Run in herdr copy Claude Code transcripts only (not built for omp yet). Open it in Terminal, or keep chatting here.";
// an engine plugin's session (engine-sessions.ts): purrbot keeps only what the turns streamed, so it cannot be copied
const noFork = (id: string) => (ompSessionFile(id) ? OMP_NO_FORK : engineSessionOf(id) ? `a ${engineSessionOf(id)!.engine} session: Fork and Run in herdr copy Claude Code transcripts only. Keep chatting here.` : null);
const id = { match: { id: UUID } };

export const sessionRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/sessions", prefix: "/api/sessions" , tags: ["Sessions"] })
    .use(parsers)
    .use(macros)
    .model({ ...commonModels, ...sessionModels })
    .decorate("purr", purr)
    .get("", {
      query: t.Object({
        limit: t.Optional(t.Number({ description: "rows at most (default 50)", examples: [50] })),
        dir: t.Optional(t.String({ description: "one folder (\"~\" expanded): its own list, probe sessions included", examples: ["/home/you/Code/demo-app"] })),
      }),
      response: { 200: t.Array(Session) },
      detail: {
        summary: "List sessions",
        description: "Claude Code and omp sessions, newest first, cut to limit. Without dir, the list across all folders leaves out the automated probe sessions. The sidebar, the CLI and the iOS app call it.",
      },
    }, ({ purr, query }) => purr.sessions(query))
    // The Sessions page (sessions/table.ts): every session with whose it is and which project / folder it ran in
    .get("/table", {
      query: t.Object({
        limit: t.Optional(t.Number({ description: "rows at most (default 1000, the most the snapshot holds)", examples: [1000] })),
        refresh: t.Optional(t.Union([t.Literal("1"), t.Literal("true")], { description: "1: wait for a fresh read instead of the snapshot", examples: ["1"] })),
      }),
      response: { 200: SessionTableSnapshot },
      detail: {
        summary: "List sessions as a table",
        description:
          "The same list as GET /api/sessions across all folders (probe sessions left out), newest first, each row with who (owner, the person who started it, you, agent · via, or - when purrbot has no record), the project (repo root, cut before /wt/), the folder inside it and the engine. Answered at once from the session index's last snapshot (memory, else <data dir>/sessions-index.json); one older than 30 s is rebuilt in the background (refreshing: true), refresh=1 waits for a rebuild. The web's Sessions page calls it.",
      },
    }, async ({ purr, query }) => {
      // the index's snapshot (sessions/index.ts); who is read from origins.json now, so it is never older than the rows
      const snap = await sessionIndexOf(purr).list({ refresh: Boolean(query.refresh) });
      return { builtAt: snap.builtAt, buildMs: snap.buildMs, refreshing: snap.refreshing, rows: sessionTable(snap.rows.slice(0, Math.max(1, query.limit ?? 1000))) };
    })
    // 200 is a plain array with the etag header set; an unchanged transcript is a 304 Response (no body, etag header),
    // which Elysia's response map cannot express, so it stays a Response
    .get("/:id", {
      ...id,
      response: { 200: t.Array(HistoryMessage) },
      detail: {
        summary: "Read a session's messages",
        description: "The transcript as small drawable blocks, with saved brain recalls after the user message they were made for. Of a transcript over 512 MB only the newest 64 MB are read, so its first messages are missing. Sends an etag; send it back as If-None-Match to get 304 while the transcript is unchanged (the chat page's live mirror).",
      },
    }, async ({ purr, params, headers, set, status }) => {
      const h = await purr.history(params.id, headers["if-none-match"]);
      if (h.etag) set.headers.etag = h.etag;
      // `as never`: with a response map, Elysia's handler type has no room for a raw Response (and status(304) would
      // need a body schema; a 304 has none). Elysia sends a Response as it is, unvalidated.
      if (h.notModified) return new Response(null, { status: 304, headers: { etag: h.etag! } }) as never;
      return h.messages as HistoryMessage[];
    })
    .post("/:id/rename", {
      ...id,
      parse: "strict",
      body: t.Object({ title: t.Optional(t.String({ description: "trimmed, at most 200 chars; empty -> 400", examples: ["Fix the login page"] })) }),
      response: { 200: "SessionRenamed", 400: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Rename a session", description: "Sets the session's custom title in its transcript. Refused (409) while another writer has the session. The sidebar's Rename calls it." },
    }, async ({ purr, params, body, status }) => {
      const title = (body.title ?? "").trim().slice(0, 200);
      if (!title) return status(400, { error: "empty title" });
      const busy = purr.sessionWriter(params.id);
      if (busy) return status(409, { error: `this session is being written by ${busy.by}; rename it when that ends` });
      await renameSession(params.id, title);
      return { ok: true, title };
    })
    // a session's folder and title in one small call (the bell names a session too new for the page's list)
    .get("/:id/meta", {
      ...id,
      response: { 200: "SessionMeta", 404: "ErrorBody" },
      detail: { summary: "Get a session's folder and title", description: "One small lookup by id (the bell names a session too new for the page's list)." },
    }, async ({ purr, params, status }) => {
      // the index's fresh lookup by id (sessions/index.ts): ~2 ms, where scanning the whole list took ~2 s
      const info = await sessionIndexOf(purr).get(params.id);
      return info ? { cwd: info.cwd ?? "", title: info.customTitle || info.summary || info.firstPrompt || "" } : status(404, { error: "no such session" });
    })
    .get("/:id/writer", {
      ...id,
      response: { 200: t.Object({ writer: Writer }) },
      detail: { summary: "Who writes a session now", description: "A running chat turn, a Terminal view or a herdr pane, or null. One writer per session." },
    }, ({ purr, params }) => ({ writer: traced("sessionWriter()", { id: params.id }, () => purr.sessionWriter(params.id)) }))
    .post("/:id/send", {
      ...id,
      parse: "strict",
      body: t.Object({
        text: t.Optional(t.String({ description: "trimmed; empty -> 400", examples: ["run the tests again"] })),
        origin: t.Optional(t.String({ description: "human (a person, from the web or the iOS app) or agent; none or anything else: agent (origin.ts)", examples: ["human"] })),
        via: t.Optional(t.String({ description: "the client, for the record", examples: ["web"] })),
      }),
      response: { 200: "SessionSent", 400: "ErrorBody", 409: "ErrorBody", 502: "ErrorBody" },
      detail: { summary: "Type text into a live session", description: "For a session a Terminal view or a herdr pane runs: the text is typed there. 409 when nothing live holds it, a chat turn runs, or its pane waits at a menu (`/ask`)." },
    }, async ({ purr, params, body, status }) => {
      const text = (body.text ?? "").trim();
      if (!text) return status(400, { error: "empty" });
      const r = await traced("sendToLive()", { id: params.id }, () => purr.sendToLive(params.id, text));
      if (!r.ok) return r.status === 409 ? status(409, { error: r.error }) : status(502, { error: r.error });
      noteOrigin(params.id, originOf(body.origin), body.via);
      return { sent: r.sent, to: r.to };
    })
    // Open in herdr: a session live in a herdr pane -> focus its workspace and open WezTerm attached to it
    // (a failed WezTerm call is the shell's 500 { error })
    .post("/:id/open-herdr", {
      ...id,
      response: { 200: "SessionShown", 409: "ErrorBody" },
      detail: { summary: "Show a live session in WezTerm", description: "Focuses the herdr pane that runs the session and raises (or opens) the WezTerm window attached to it. 409 when no herdr pane runs it." },
    }, ({ params, status }) => {
      const live = herdrAgents(true).find((a) => a.sessionId === params.id);
      if (!live) return status(409, { error: "this session is not running in herdr (use Fork → run in herdr)" });
      return showInWezterm(live.hsession, live.pane.split(":")[0], live.pane);
    })
    // Summon = Wake for a long run (Nat 2026-11-29: "the summon like open in herdr"; 2026-12-07: "should wake and set
    // sleep short adhoc or longrun"): the SAME session moves to a herdr pane and is kept awake (keep.ts), so purrbot
    // wakes it again when a restart took the pane away. Live already -> brought to the front.
    .post("/:id/summon", {
      ...id,
      parse: "lenient",
      body: t.Object({
        hsession: t.Optional(t.String({ description: "herdr session to use (started headless when not running)", examples: ["default"] })),
        show: t.Optional(t.Boolean({ description: "false = do not raise WezTerm" })),
        quietMin: t.Optional(t.Nullable(t.Number({ description: "fall asleep after this many quiet minutes; 0 = never; missing = keep the saved value" }))),
      }),
      response: { 200: "SessionSummoned", 403: "ErrorBody", 404: "ErrorBody", 409: "ErrorBody", 500: "ErrorBody" },
      detail: {
        summary: "Wake a session for a long run in herdr",
        description: "The SAME session moves to a herdr pane (claude --resume) and is kept awake, woken again after a restart. Live already: brought to the front. The Summon button, `purrbot summon` and !stay call it.",
      },
    }, async ({ purr, params: { id }, body, status }) => {
      const b = body;
      const r = await purr.wakeSession(id, { hsession: b.hsession, show: b.show });
      if (!r.ok) return r.status === 403 ? status(403, { error: r.error }) : r.status === 404 ? status(404, { error: r.error }) : r.status === 409 ? status(409, { error: r.error }) : status(500, { error: r.error });
      const cwd = (await sessionIndexOf(purr).get(id))?.cwd ?? undefined;
      setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], ...(typeof b.quietMin === "number" ? { quietMin: b.quietMin || undefined } : {}) });
      const { ok: _ok, ...rest } = r;
      return { ...rest, sessionId: id, sleep: "longrun" };
    })
    // Fork → run in herdr: a copy with a new id, started with `claude --resume <new>` in a new herdr workspace
    // of the bot's herdr session (where its other agents live), then shown in WezTerm. The original stays here.
    .post("/:id/fork-herdr", {
      ...id,
      parse: "lenient",
      body: t.Object({
        hsession: t.Optional(t.String({ description: "herdr session on this machine", examples: ["default"] })),
        target: t.Optional(t.String({ description: "<machine>:<herdr session>; another machine is refused (409)", examples: ["alpha:default"] })),
        show: t.Optional(t.Boolean({ description: "false = do not raise WezTerm" })),
        origin: t.Optional(t.String({ description: "human (a person, from the web or the iOS app) or agent; none or anything else: agent (origin.ts)", examples: ["human"] })),
        via: t.Optional(t.String({ description: "the client, for the record", examples: ["web"] })),
      }),
      response: { 200: "SessionForkedHerdr", 403: "ErrorBody", 404: "ErrorBody", 409: "ErrorBody", 500: "ErrorBody" },
      detail: { summary: "Fork a session into a new herdr workspace", description: "Copies the transcript to a new session id and starts it with claude --resume in a new herdr workspace, then shows it in WezTerm. The original stays here." },
    }, async ({ purr, params: { id }, body, status }) => {
      if (noFork(id)) return status(409, { error: noFork(id)! });
      const b = { ...body };
      const here = machineName();
      const tSession = b.target?.startsWith(`${here}:`) ? b.target.slice(here.length + 1) : b.hsession;
      // another machine: its claude cannot resume a session whose transcript lives here; the transcript (and
      // the repo state) must travel first, which the herdr board's move/fork does. Not done from purrbot yet.
      if (b.target && !b.target.startsWith(`${here}:`))
        return status(409, { error: `another machine (${b.target}): the session's transcript must travel there first. Not built in purrbot yet; for now ask that machine's agent or use the herdr board's fork.` });
      if (tSession) b.hsession = tSession;
      const info = await sessionIndexOf(purr).get(id);
      if (!info?.cwd) return status(404, { error: "no such session" });
      const theirs = scratchRefusal(info.cwd);
      if (theirs) return status(403, { error: theirs });
      try {
        const r = await forkSession(id, { dir: info.cwd, title: `${(info.customTitle || info.summary || "session").slice(0, 60)} (herdr)` });
        if (info.tag) await tagSession(r.sessionId, info.tag).catch(() => {});
        copyOrigin(id, r.sessionId, originOf(b.origin), b.via);
        const running = herdrSessions();
        const repo = info.cwd.split("/").find((x) => x.endsWith("-oracle"));
        const near = herdrAgents(true).find((a) => a.cwd && repo && a.cwd.includes(repo));
        if (b.hsession && !running.includes(b.hsession)) return status(409, { error: `herdr session "${b.hsession}" is not running: start it in herdr first` });
        const hs = b.hsession ?? near?.hsession ?? running[0];
        if (!hs) return status(409, { error: "no herdr session is running" });
        const skip = purr.folderSkips(info.cwd) ? " --dangerously-skip-permissions" : "";
        const ran = runInHerdr(hs, info.cwd, `${spaceLabel(info.cwd)} fork`, paneResume(info.cwd, `${purr.claude() ?? "claude"} --resume ${r.sessionId}${purr.paneModel(info.cwd, r.sessionId)}${skip}`));
        if (b.show !== false) showInWezterm(hs, ran.workspace);
        dlog("session.fork-herdr", id, { to: r.sessionId, ...ran });
        return { sessionId: r.sessionId, ...ran };
      } catch (e) {
        return status(500, { error: (e as Error).message });
      }
    })
    // Fork: copy the transcript into a new session id. Works while the original is locked by another writer
    // (a herdr pane, a terminal, a running chat turn): the copy has no writer, so it can continue here at once.
    .post("/:id/fork", {
      ...id,
      parse: "lenient",
      body: t.Object({
        title: t.Optional(t.String({ description: "the copy's title, at most 120 chars", examples: ["discord alpha"] })),
        origin: t.Optional(t.String({ description: "human (a person, from the web or the iOS app) or agent; none or anything else: agent (origin.ts)", examples: ["human"] })),
        via: t.Optional(t.String({ description: "the client, for the record", examples: ["web"] })),
      }),
      response: { 200: "SessionForked", 404: "ErrorBody", 409: "ErrorBody", 500: "ErrorBody" },
      detail: { summary: "Fork a session", description: "Copies the transcript into a new session id that can continue here at once, even while the original has another writer. The copy keeps the original's workspace tag." },
    }, async ({ purr, params: { id }, body, status }) => {
      if (noFork(id)) return status(409, { error: noFork(id)! });
      const b = body;
      const info = await sessionIndexOf(purr).get(id);
      if (!info) return status(404, { error: "no such session" });
      try {
        const r = await forkSession(id, { ...(info.cwd ? { dir: info.cwd } : {}), ...(b.title ? { title: b.title.slice(0, 120) } : {}) });
        // keep it in the same workspace / bot as the original
        if (info.tag) await tagSession(r.sessionId, info.tag).catch((e) => dlog("session.fork.tag-failed", r.sessionId, String(e)));
        dlog("session.fork", id, { to: r.sessionId, writer: purr.sessionWriter(id), tag: info.tag ?? null });
        copyOrigin(id, r.sessionId, originOf(b.origin), b.via);
        return { sessionId: r.sessionId, cwd: info.cwd ?? null };
      } catch (e) {
        return status(500, { error: (e as Error).message });
      }
    })
    // file a session under its team bot (by the oracle in its path), so the team workspace lists it
    .post("/:id/file", {
      ...id,
      parse: "strict",
      body: t.Object({ workspace: t.Optional(t.String({ description: "the workspace to look in first; \"local\" = none preferred", examples: ["alpha"] })) }),
      response: { 200: "SessionFiled", 404: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "File a session under its team bot", description: "Tags the session to the team bot of the oracle in its folder, so the team workspace lists it. Refused (409) while the session runs somewhere." },
    }, async ({ purr, params: { id }, body, status }) => {
      const b = body;
      if (purr.sessionWriter(id)) return status(409, { error: "this session is running somewhere; file it when it is idle" });
      const info = await sessionIndexOf(purr).get(id);
      const hit = info?.cwd ? botForPath(info.cwd, b.workspace && b.workspace !== "local" ? b.workspace : undefined) : null;
      if (!hit) return status(404, { error: "no team workspace has this oracle as a bot" });
      await tagSession(id, sessionTag(hit.workspace, hit.bot.id));
      dlog("session.filed", id, { workspace: hit.workspace, bot: hit.bot.id });
      return { workspace: hit.workspace, bot: hit.bot.id, name: hit.bot.name };
    })
    // Sleep = give a session back to the web (Nat 2026-11-29: "i need it close and adhoc claude -p for each session"):
    // close the herdr pane that holds it (the transcript stays), so the next message wakes it for one turn again. A
    // pane that is working is not closed. A long-run choice ends with it (keep.ts), so it is not woken again.
    .post("/:id/release", {
      ...id,
      response: { 200: "SessionReleased", 409: "ErrorBody", 500: "ErrorBody" },
      detail: { summary: "Put a session to sleep", description: "Closes the herdr pane that holds the session (the transcript stays), so the next message wakes it for one turn. A working pane is not closed (409). A long-run choice is forgotten." },
    }, ({ purr, params: { id }, status }) => {
      const r = purr.sleepSession(id);
      if (!r.ok) return r.status === 409 ? status(409, { error: r.error }) : status(500, { error: r.error });
      if (keepOf(id)?.sleep === "longrun") setKeep(id, null);
      const { ok: _ok, ...rest } = r;
      return r.released === "free" ? { ...rest, note: "no herdr pane holds this session" } : rest;
    })
    // How a session lives between messages (keep.ts): GET = its Sleep choice now (saved, or its folder's / Settings'),
    // with the long-run state; POST {sleep: "adhoc" | "short" | "longrun" | null, quietMin?, cwd?} sets it. longrun
    // wakes it in herdr now; adhoc / short put a pane that holds it to sleep first; null = back to the folder's choice.
    .get("/:id/keep", {
      ...id,
      query: t.Object({ cwd: t.Optional(t.String({ description: "the session's folder; else the saved one", examples: ["/home/you/Code/demo-app"] })) }),
      response: { 200: "KeepView" },
      detail: { summary: "Read a session's Sleep choice", description: "Its saved choice, else its team's / folder's / Settings' fallback, with the long-run state and a herdr pane that holds it." },
    }, ({ purr, params: { id }, query }) => purr.keepView(id, query.cwd ?? keepOf(id)?.cwd))
    .post("/:id/keep", {
      ...id,
      parse: "lenient",
      body: t.Object({
        sleep: t.Optional(t.Nullable(t.String({ description: "adhoc, short or longrun; null or missing = back to the folder's choice; another word -> 400", examples: ["longrun"] }))),
        quietMin: t.Optional(t.Nullable(t.Number({ description: "longrun only: fall asleep after this many quiet minutes; 0 or missing = never" }))),
        cwd: t.Optional(t.Nullable(t.String({ description: "the session's folder; else the saved one, else the SDK's", examples: ["/home/you/Code/demo-app"] }))),
        hsession: t.Optional(t.String({ description: "longrun only: the herdr session to wake it in", examples: ["default"] })),
      }),
      response: { 200: "KeepView", 400: "ErrorBody", 404: "ErrorBody", 409: "ErrorBody", 500: "ErrorBody" },
      detail: {
        summary: "Set how a session lives between messages",
        description: "longrun wakes it in herdr now and keeps it awake; adhoc / short put a herdr pane that holds it to sleep first; null goes back to the folder's choice. The Sleep menu and `purrbot keep` call it.",
      },
    }, async ({ purr, params: { id }, body, status }) => {
      const b = body;
      if (b.sleep != null && !SLEEPS.includes(b.sleep as Sleep)) return status(400, { error: `sleep must be one of ${SLEEPS.join(", ")}, or null` });
      const cwd = b.cwd || keepOf(id)?.cwd || ((await sessionIndexOf(purr).get(id))?.cwd ?? undefined);
      if (b.sleep === "longrun") {
        const r = await purr.wakeSession(id, { hsession: b.hsession, show: false });
        if (!r.ok) return r.status === 404 ? status(404, { error: r.error }) : r.status === 409 ? status(409, { error: r.error }) : status(500, { error: r.error });
        setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], quietMin: b.quietMin || undefined });
        return purr.keepView(id, cwd);
      }
      // ad hoc / short / back to the folder's choice: nothing stays awake in herdr for it
      if (herdrAgents(true).some((a) => a.sessionId === id) || purr.wakingIn(id)) {
        const r = purr.sleepSession(id);
        if (!r.ok) return r.status === 409 ? status(409, { error: r.error }) : status(500, { error: r.error });
      }
      setKeep(id, b.sleep ? { sleep: b.sleep as Sleep, cwd } : null);
      return purr.keepView(id, cwd);
    })
    // what really runs a session now (Nat 2026-11-29: "can you show current like this", Claude Code's statusline):
    // a herdr pane that holds it → that pane's own bottom lines (its statusline, model, ctx); else the last turn's proof
    .get("/:id/status", {
      ...id,
      response: { 200: "SessionStatus" },
      detail: { summary: "Show what runs a session now", description: "A herdr pane that holds it: that pane's statusline rows. Else the last turn's proof: engine, destination, model, credentials and context size." },
    }, async ({ purr, params: { id } }) => {
      const live = (await herdrAgentsAsync()).find((a) => a.sessionId === id);
      if (live) {
        const rp = Bun.spawn(["herdr", ...herdrArgs(live.hsession), "pane", "read", live.pane, "--source", "visible"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe" });
        const rt = setTimeout(() => rp.kill(), 4000);
        const rout = await new Response(rp.stdout).text();
        clearTimeout(rt);
        const all = rout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
        // Claude Code draws its input box between two rules; the statusline is what follows the last rule
        const rules = all.map((l, i) => (/^[─━]{20,}/.test(l.trim()) ? i : -1)).filter((i) => i >= 0);
        const tail = (rules.length ? all.slice(rules.at(-1)! + 1) : all.slice(-6)).filter((l) => l.trim());
        return { kind: "pane", hsession: live.hsession, pane: live.pane, status: live.status, lines: tail.slice(0, 8) };
      }
      const p = readProofs(400).find((x) => x.session === id);
      const ctx = p?.cwd ? purr.lastContext(p.cwd, id) : null;
      return { kind: "turn", engine: p?.engineName ?? p?.engine ?? null, dest: p?.dest ?? null, model: p?.model ?? null, creds: p?.creds ?? [], ctx, at: p?.at ?? null };
    })
    // why a session may not answer (Oracle Chat Paper S41): quota, login, model, a menu, context, a stall; each check
    // with the line it was decided on. A pane that holds the session also gives its screen's last lines (lines=N).
    .get("/:id/health", {
      ...id,
      query: t.Object({ lines: t.Optional(t.Numeric({ minimum: 0, maximum: 200, description: "how many screen lines to return (default 0)" })) }),
      response: { 200: "SessionHealth" },
      detail: { summary: "Check why a session may not answer", description: "Reads the end of the session's transcript and, when a herdr pane holds it, that pane's screen. Each check: ok / warn / bad, its text, and its proof (the line read, and from where)." },
    }, async ({ purr, params: { id }, query }) => {
      const live = (await herdrAgentsAsync()).find((a) => a.sessionId === id) ?? null;
      const screen = live ? await paneScreen(live.hsession, live.pane) : null;
      const f = purr.findTranscript(id);
      let text: string | null = null;
      let mtimeMs: number | null = null;
      if (f) {
        const st = statSync(f);
        mtimeMs = st.mtimeMs;
        const fd = openSync(f, "r");
        try {
          const len = Math.min(st.size, 400_000);
          const buf = Buffer.alloc(len);
          readSync(fd, buf, 0, len, st.size - len);
          text = buf.toString("utf8");
        } finally {
          closeSync(fd);
        }
      }
      const checks = checkHealth({ transcript: text, mtimeMs, now: Date.now(), agent: live, screen });
      const n = query.lines ?? 0;
      return {
        level: worstOf(checks),
        checks,
        ...(live ? { pane: live.pane, hsession: live.hsession, status: live.status } : {}),
        ...(screen !== null && n > 0 ? { screen: screenTail(screen, n) } : {}),
        at: new Date().toISOString(),
      };
    })
    // A pane stopped at a Claude Code menu (model switch, permission, a question of the model): the menu, so a chat can
    // show it (Paper S35)
    .get("/:id/ask", {
      ...id,
      response: { 200: "SessionAsk" },
      detail: { summary: "Show the menu a session's pane waits at", description: "The herdr pane that holds the session, when it waits at a menu: its question and choices. ask: null when nothing waits." },
    }, async ({ params: { id } }) => {
      await answering.get(id); // the menu half answered is nobody's business
      const at = await askOf(id);
      return at ? { pane: at.pane, hsession: at.hsession, ask: at.menu } : { ask: null };
    })
    .post("/:id/ask", {
      ...id,
      parse: "strict",
      body: t.Object({
        choose: t.Optional(t.Number({ description: "the option's number as the menu shows it. On a question with several answers this one alone is ticked and sent", examples: [2] })),
        several: t.Optional(t.Array(t.Number(), { minItems: 1, description: "a question with several answers (its options have `on`): the numbers of all boxes that shall be ticked when it is sent, and of no others", examples: [[1, 3]] })),
        text: t.Optional(t.String({ description: "words for the choice that takes them (`text`: \"Type something else\")" })),
        cancel: t.Optional(t.Boolean({ description: "true: press Esc instead" })),
      }),
      response: { 200: "SessionAsked", 400: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Answer the menu a session's pane waits at", description: "Moves the cursor to the choice, sees it there, and presses Enter (or Esc). Several answers: ticks and unticks the boxes, types the words, sees all of it on the screen, and sends it. 400 when the answer does not fit the menu, 409 when the pane no longer waits at it or another answer is on its way: nothing is sent then." },
    }, async ({ params: { id }, body, status }) => {
      if (answering.has(id)) return status(409, { error: "another answer to this menu is on its way" });
      const mine = Promise.withResolvers<void>();
      answering.set(id, mine.promise);
      try {
        const at = await askOf(id);
        if (!at) return status(409, { error: "the pane is not waiting at a menu (anymore)" });
        const pane = keyboard(at.hsession, at.pane);
        if (body.cancel) {
          await pane.press(["esc"]);
          dlog("session.ask", id, { pane: at.pane, did: "esc" });
          return { did: "cancel", pane: at.pane };
        }
        const picks = await answerAsk(pane, at.menu, body);
        const did = `choose ${picks.join(", ")}`;
        dlog("session.ask", id, { pane: at.pane, did });
        return { did, label: picks.map((n) => at.menu.options[n - 1]!.label).join(", "), pane: at.pane };
      } catch (e) {
        if (e instanceof AskRefused) return status(e.status, { error: e.message });
        throw e;
      } finally {
        answering.delete(id);
        mine.resolve();
      }
    })

/** the sessions whose menu is being answered: one answer at a time, or the second one would be for the next question */
const answering = new Map<string, Promise<void>>();

/** a pane's visible screen, ANSI codes removed; null when it cannot be read */
async function paneScreen(hsession: string, pane: string): Promise<string | null> {
  const rp = Bun.spawn(["herdr", ...herdrArgs(hsession), "pane", "read", pane, "--source", "visible"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe" });
  const rt = setTimeout(() => rp.kill(), 4000);
  const out = await new Response(rp.stdout).text();
  clearTimeout(rt);
  return (await rp.exited) === 0 ? bareScreen(out) : null;
}

/** the menu the pane holding a session waits at, read off its screen; null when no pane holds it or it waits at none */
async function askOf(id: string): Promise<{ pane: string; hsession: string; menu: AskMenu } | null> {
  const live = (await herdrAgentsAsync()).find((a) => a.sessionId === id);
  const screen = live ? await paneScreen(live.hsession, live.pane) : null;
  const menu = live && screen !== null ? askAt(live.status, screen) : null;
  return live && menu ? { pane: live.pane, hsession: live.hsession, menu } : null;
}

/** a pane to answer in */
function keyboard(hsession: string, pane: string): AskPane {
  const tell = async (...args: string[]) => {
    const p = Bun.spawn(["herdr", ...herdrArgs(hsession), "pane", ...args], { env: herdrEnv(), stdout: "ignore", stderr: "ignore" });
    const t = setTimeout(() => p.kill(), 4000);
    const code = await p.exited;
    clearTimeout(t);
    if (code !== 0) throw new AskRefused(409, "herdr did not reach the pane");
  };
  return {
    screen: async () => (await paneScreen(hsession, pane)) ?? "",
    press: (keys) => tell("send-keys", pane, ...keys),
    type: (words) => tell("send-text", pane, words),
  };
}
