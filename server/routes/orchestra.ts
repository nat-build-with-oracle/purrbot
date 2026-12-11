// Orchestra (orchestra.ts): a bot's tree (main + worktrees), sync = ask every worktree, collect, hand to main; send to
// one session or all; a reply into a session; a worktree's report back into a running sync.
import { Elysia } from "elysia";
import { dlog } from "../core/debug";
import { parsers } from "../http/http";
import { addReport, botTree, deliverToSession, findBot, sendTo, startSync, syncReport, syncs } from "../core/orchestra";
import { macros } from "./macros";
import type { Purr } from "../app";

const NO_BOT = { error: "no such bot in that workspace" };

export const orchestraRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/orchestra", prefix: "/api/orchestra" , tags: ["Orchestra"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .get("/tree", async ({ purr, query, status }) => {
      const bot = findBot(query.ws ?? "", query.bot ?? "");
      if (!bot) return status(404, NO_BOT);
      const t = await botTree(query.ws!, bot, (id) => purr.sessionWriter(id));
      return { ...t, report: syncReport(t) };
    })
    .post("/sync", { parse: "strict" }, async ({ purr, body, status }) => {
      const b = body as { ws?: string; bot?: string; ask?: string; minutes?: number };
      const bot = findBot(b.ws ?? "", b.bot ?? "");
      if (!bot) return status(404, NO_BOT);
      const s = await startSync(b.ws!, bot, { ask: b.ask, minutes: b.minutes }, purr.syncDeps);
      dlog("orchestra.sync", s.main, { id: s.id, bot: bot.id, worktrees: s.reports.length });
      return s;
    })
    .post("/send", { parse: "strict" }, async ({ purr, body, status }) => {
      const b = body as { ws?: string; bot?: string; to?: string; text?: string; replyTo?: unknown; from?: string };
      const bot = findBot(b.ws ?? "", b.bot ?? "");
      const rt = b.replyTo as { hsession?: string; pane?: string; session?: string; turn?: string } | undefined;
      const rtSession = rt?.session && /^[0-9a-f-]{36}$/.test(rt.session) ? rt.session : rt?.turn ? purr.turnSession.get(String(rt.turn)) : undefined;
      if (rt?.turn && !rtSession) return status(400, { error: "replyTo turn is not known (has that turn started?)" });
      const replyTo = rtSession
        ? { session: rtSession }
        : rt?.pane && /^[\w:]+$/.test(rt.pane)
          ? { pane: rt.pane, hsession: rt.hsession && /^[\w.-]+$/.test(rt.hsession) ? rt.hsession : undefined }
          : undefined;
      const text = String(b.text ?? "").trim();
      if (!bot) return status(404, NO_BOT);
      if (!text) return status(400, { error: "empty" });
      // Nat's ⌘J to "all": every worktree gets it with the exact command to send its answer to main itself
      // (Nat: "guide all to purrbot send to bce88ac2 ... it can!"); main gets each report as a turn
      if (String(b.to) === "all" && !replyTo) {
        const sent = await sendTo(b.ws!, bot, "all", text.slice(0, 4000), purr.syncDeps, undefined, typeof b.from === "string" ? b.from : "Nat", {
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
        const sent = await sendTo(b.ws!, bot, String(b.to ?? "main"), text.slice(0, 8000), purr.syncDeps, replyTo, typeof b.from === "string" ? b.from : undefined);
        dlog("orchestra.send", null, { bot: bot.id, to: b.to, sent: sent.map((x) => `${x.session.slice(0, 8)}:${x.how}`) });
        return { sent };
      } catch (e) {
        return status(400, { error: (e as Error).message });
      }
    })
    .post("/reply", { parse: "strict" }, ({ purr, body, status }) => {
      const b = body as { session?: string; text?: string };
      if (!b.session || !/^[0-9a-f-]{36}$/.test(b.session) || !String(b.text ?? "").trim()) return status(400, { error: "reply needs {session, text}" });
      void deliverToSession(b.session, String(b.text).slice(0, 12000), purr.syncDeps);
      return { ok: true, queued: true };
    })
    .get("/sync/:id", { match: { id: /^[a-z0-9]{6}$/ } }, ({ params, status }) => syncs.get(params.id) ?? status(404, { error: "no such sync" }))
    .post("/sync/:id/report", { match: { id: /^[a-z0-9]{6}$/ }, parse: "strict" }, ({ purr, params, body, status }) => {
      const b = body as { session?: string; text?: string };
      const s = addReport(params.id, String(b.session ?? ""), String(b.text ?? ""), purr.syncDeps);
      return s ? { ok: true, waiting: s.reports.filter((r) => r.at === null).length, delivered: s.delivered } : status(404, { error: "no such sync or session" });
    });
