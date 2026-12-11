// Orchestra (orchestra.ts): a bot's tree (main + worktrees), sync = ask every worktree, collect, hand to main; send to
// one session or all; a reply into a session; a worktree's report back into a running sync.
import { Elysia, t } from "elysia";
import { dlog } from "../core/debug";
import { parsers } from "../http/http";
import { addReport, botTree, deliverToSession, findBot, sendTo, startSync, syncReport, syncs } from "../core/orchestra";
import { macros } from "./macros";
import { commonModels } from "../models/common";
import { orchestraModels } from "../models/orchestra";
import type { Purr } from "../app";

const NO_BOT = { error: "no such bot in that workspace" };
const SYNC_ID = /^[a-z0-9]{6}$/;
const SID = "11111111-2222-3333-4444-555555555555";

const WS = t.String({ description: "the workspace (team) id", examples: ["demo-team"] });
const BOT = t.String({ description: "the bot: id, name, alias, or a name without \"-oracle\" / \" oracle\"", examples: ["alpha"] });
const SyncParams = t.Object({ id: t.String({ description: "the 6-char sync id", examples: ["k3x9qa"] }) });

export const orchestraRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/orchestra", prefix: "/api/orchestra", tags: ["Orchestra"] })
    .use(parsers)
    .use(macros)
    .model({ ...commonModels, ...orchestraModels })
    .decorate("purr", purr)
    .get(
      "/tree",
      {
        query: t.Object({ ws: WS, bot: BOT }),
        response: { 200: "OrchestraTree", 404: "ErrorBody" },
        detail: { summary: "Read a bot's tree", description: "Every checkout of the bot's repo that has a session (main first, then worktrees), with git state, who writes each session, and the report a sync would hand to main. The ⌘J bar lists its targets from it." },
      },
      async ({ purr, query, status }) => {
        const bot = findBot(query.ws, query.bot);
        if (!bot) return status(404, NO_BOT);
        const t = await botTree(query.ws, bot, (id) => purr.sessionWriter(id));
        return { ...t, report: syncReport(t) };
      },
    )
    .post(
      "/sync",
      {
        parse: "strict",
        body: t.Object({
          ws: WS,
          bot: BOT,
          ask: t.Optional(t.String({ description: "what every worktree is asked; default: a 3-line status", examples: ["What is left before the release?"] })),
          // the CLI sends Number(--minutes): a typo there is NaN, which JSON makes null (then the default)
          minutes: t.Optional(t.Nullable(t.Number({ description: "deadline in minutes, default 6", examples: [6] }))),
        }),
        response: { 200: "OrchestraSync", 404: "ErrorBody" },
        detail: { summary: "Sync a bot's worktrees", description: "Asks every worktree session of the bot (one purrbot turn when idle, typed into its pane when live) and answers the sync at once; the reports go to main when all are in or at the deadline. Poll GET /api/orchestra/sync/:id. `purrbot sync` calls it." },
      },
      async ({ purr, body, status }) => {
        const bot = findBot(body.ws, body.bot);
        if (!bot) return status(404, NO_BOT);
        const s = await startSync(body.ws, bot, { ask: body.ask, minutes: body.minutes ?? undefined }, purr.syncDeps);
        dlog("orchestra.sync", s.main, { id: s.id, bot: bot.id, worktrees: s.reports.length });
        return s;
      },
    )
    .post(
      "/send",
      {
        parse: "strict",
        body: t.Object({
          ws: WS,
          bot: BOT,
          to: t.Optional(t.String({ description: "\"main\" (default), \"all\", or one session id", examples: ["main"] })),
          text: t.String({ description: "the line; trimmed, at most 8000 chars (4000 for \"all\")", examples: ["Please rebase on main and run the tests."] }),
          replyTo: t.Optional(
            t.Object(
              {
                session: t.Optional(t.String({ description: "a session id: the answer comes back as a new turn there", examples: [SID] })),
                turn: t.Optional(t.String({ description: "a running turn's id (PURRBOT_TURN): its session gets the answer" })),
                pane: t.Optional(t.String({ description: "a herdr pane: the answer is typed into it", examples: ["w1:p2"] })),
                hsession: t.Optional(t.String({ description: "the herdr session of that pane", examples: ["demo"] })),
              },
              { description: "where answers go; one of session, turn, or pane (+ hsession)" },
            ),
          ),
          from: t.Optional(t.String({ description: "the sender's name in the line", examples: ["Alpha"] })),
        }),
        response: { 200: "OrchestraSent", 400: "ErrorBody", 404: "ErrorBody" },
        detail: { summary: "Send a line to a bot's sessions (⌘J)", description: "Sends to main, to all worktrees, or to one session: typed into a live pane, queued behind a running turn, or run as one purrbot turn. With replyTo the answer goes back to the asker. `purrbot send` and the ⌘J bar call it." },
      },
      async ({ purr, body: b, status }) => {
        const bot = findBot(b.ws, b.bot);
        const rt = b.replyTo;
        const rtSession = rt?.session && /^[0-9a-f-]{36}$/.test(rt.session) ? rt.session : rt?.turn ? purr.turnSession.get(rt.turn) : undefined;
        if (rt?.turn && !rtSession) return status(400, { error: "replyTo turn is not known (has that turn started?)" });
        const replyTo = rtSession
          ? { session: rtSession }
          : rt?.pane && /^[\w:]+$/.test(rt.pane)
            ? { pane: rt.pane, hsession: rt.hsession && /^[\w.-]+$/.test(rt.hsession) ? rt.hsession : undefined }
            : undefined;
        const text = b.text.trim();
        if (!bot) return status(404, NO_BOT);
        if (!text) return status(400, { error: "empty" });
        // Nat's ⌘J to "all": every worktree gets it with the exact command to send its answer to main itself
        // (Nat: "guide all to purrbot send to bce88ac2 ... it can!"); main gets each report as a turn
        if (b.to === "all" && !replyTo) {
          const sent = await sendTo(b.ws, bot, "all", text.slice(0, 4000), purr.syncDeps, undefined, b.from ?? "Nat", {
            worktreesOnly: true,
            guide: (mainId) =>
              mainId
                ? `(Do what is asked. Then send your answer to ${bot.name}'s main session yourself, with exactly this command:\n` +
                  `purrbot send ${bot.id} "<your answer, a few lines>" --to ${mainId} --ws ${b.ws} --no-reply\n` +
                  "Main collects every worktree's answer, sums up for Nat and sends next steps.)"
                : "(Answer here in this session: Nat reads it in purrbot.)",
          });
          return { sent };
        }
        try {
          const sent = await sendTo(b.ws, bot, b.to ?? "main", text.slice(0, 8000), purr.syncDeps, replyTo, b.from);
          dlog("orchestra.send", null, { bot: bot.id, to: b.to, sent: sent.map((x) => `${x.session.slice(0, 8)}:${x.how}`) });
          return { sent };
        } catch (e) {
          return status(400, { error: (e as Error).message });
        }
      },
    )
    .post(
      "/reply",
      {
        parse: "strict",
        body: t.Object({
          session: t.String({ description: "a full session id", examples: [SID] }),
          text: t.String({ description: "the answer, cut to 12000 chars", examples: ["[reply from alpha] The tests pass."] }),
        }),
        response: { 200: "OrchestraQueued", 400: "ErrorBody" },
        detail: { summary: "Reply into a session", description: "Delivers an answer to a session in the background: waits (up to 15 minutes) while a chat turn writes it, then types it into its pane or runs one turn. `purrbot reply` calls it." },
      },
      ({ purr, body, status }) => {
        if (!/^[0-9a-f-]{36}$/.test(body.session) || !body.text.trim()) return status(400, { error: "reply needs {session, text}" });
        void deliverToSession(body.session, body.text.slice(0, 12000), purr.syncDeps);
        return { ok: true, queued: true };
      },
    )
    .get(
      "/sync/:id",
      {
        match: { id: SYNC_ID },
        params: SyncParams,
        response: { 200: "OrchestraSync", 404: "ErrorBody" },
        detail: { summary: "Read a sync", description: "The sync's reports so far and whether they went to main. Kept in memory only." },
      },
      ({ params, status }) => syncs.get(params.id) ?? status(404, { error: "no such sync" }),
    )
    .post(
      "/sync/:id/report",
      {
        match: { id: SYNC_ID },
        params: SyncParams,
        parse: "strict",
        body: t.Object({
          session: t.String({ description: "the worktree's session id or its prefix", examples: ["11111111"] }),
          text: t.String({ description: "the report, cut to 2000 chars", examples: ["Done: login page. Stuck: none. Next: tests."] }),
        }),
        response: { 200: "OrchestraSyncAck", 404: "ErrorBody" },
        detail: { summary: "Report into a running sync", description: "A live worktree's answer (`purrbot report`); when every report is in, they go to main." },
      },
      ({ purr, params, body, status }) => {
        const s = addReport(params.id, body.session, body.text, purr.syncDeps);
        return s ? { ok: true, waiting: s.reports.filter((r) => r.at === null).length, delivered: s.delivered } : status(404, { error: "no such sync or session" });
      },
    );
