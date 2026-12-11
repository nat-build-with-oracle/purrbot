// Sessions: the list, one session's history, and what can be done to one (rename, fork, file, summon into herdr,
// release, keep, status). Server state comes in as `purr` (server.ts), everything else from its own module.
import { Elysia } from "elysia";
import { forkSession, listSessions, renameSession, tagSession } from "@anthropic-ai/claude-agent-sdk";
import { dlog, traced } from "../core/debug";
import { herdrEnv, machineName, paneResume } from "../core/env";
import { herdrAgents, herdrAgentsAsync, herdrArgs, herdrSessions, runInHerdr, showInWezterm, spaceLabel } from "../herdr/herdr";
import { keepOf, setKeep, SLEEPS, type Sleep } from "../sessions/keep";
import { ompSessionFile } from "../engines/omp";
import { readProofs } from "../sessions/proof";
import { botForPath, sessionTag } from "../workspaces/workspaces";
import { parsers } from "../http/http";
import { macros, UUID } from "./macros";
import type { Purr } from "../app";

const OMP_NO_FORK = "an omp session: Fork and Run in herdr copy Claude Code transcripts only (not built for omp yet). Open it in Terminal, or keep chatting here.";
const id = { match: { id: UUID } };

export const sessionRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/sessions", prefix: "/api/sessions" , tags: ["Sessions"] })
    .use(parsers)
    .use(macros)
    .decorate("purr", purr)
    .get("", ({ purr, request }) => purr.sessions(new URL(request.url)))
    .get("/:id", id, ({ purr, params, headers }) => purr.history(params.id, headers["if-none-match"]))
    .post("/:id/rename", { ...id, parse: "strict" }, async ({ purr, params, body, status }) => {
      const title = String((body as { title?: string }).title ?? "").trim().slice(0, 200);
      if (!title) return status(400, { error: "empty title" });
      const busy = purr.sessionWriter(params.id);
      if (busy) return status(409, { error: `this session is being written by ${busy.by}; rename it when that ends` });
      await renameSession(params.id, title);
      return { ok: true, title };
    })
    // a session's folder and title in one small call (the bell names a session too new for the page's list)
    .get("/:id/meta", id, async ({ params, status }) => {
      const info = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === params.id);
      return info ? { cwd: info.cwd ?? "", title: info.customTitle || info.summary || info.firstPrompt || "" } : status(404, { error: "no such session" });
    })
    .get("/:id/writer", id, ({ purr, params }) => ({ writer: traced("sessionWriter()", { id: params.id }, () => purr.sessionWriter(params.id)) }))
    .post("/:id/send", { ...id, parse: "strict" }, async ({ purr, params, body, status }) => {
      const text = String((body as { text?: string }).text ?? "").trim();
      return text ? await traced("sendToLive()", { id: params.id }, () => purr.sendToLive(params.id, text)) : status(400, { error: "empty" });
    })
    // Open in herdr: a session live in a herdr pane -> focus its workspace and open WezTerm attached to it
    // (a failed WezTerm call is the shell's 500 { error })
    .post("/:id/open-herdr", id, ({ params, status }) => {
      const live = herdrAgents(true).find((a) => a.sessionId === params.id);
      if (!live) return status(409, { error: "this session is not running in herdr (use Fork → run in herdr)" });
      return showInWezterm(live.hsession, live.pane.split(":")[0], live.pane);
    })
    // Summon = Wake for a long run (Nat 2026-11-29: "the summon like open in herdr"; 2026-12-07: "should wake and set
    // sleep short adhoc or longrun"): the SAME session moves to a herdr pane and is kept awake (keep.ts), so purrbot
    // wakes it again when a restart took the pane away. Live already -> brought to the front.
    .post("/:id/summon", { ...id, parse: "lenient" }, async ({ purr, params: { id }, body, status }) => {
      const b = body as { hsession?: string; show?: boolean; quietMin?: number };
      const r = await purr.wakeSession(id, b);
      if (!r.ok) return status(r.status, { error: r.error });
      const cwd = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id)?.cwd;
      setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], ...(typeof b.quietMin === "number" ? { quietMin: b.quietMin || undefined } : {}) });
      const { ok: _ok, ...rest } = r;
      return { ...rest, sessionId: id, sleep: "longrun" };
    })
    // Fork → run in herdr: a copy with a new id, started with `claude --resume <new>` in a new herdr workspace
    // of the bot's herdr session (where its other agents live), then shown in WezTerm. The original stays here.
    .post("/:id/fork-herdr", { ...id, parse: "lenient" }, async ({ purr, params: { id }, body, status }) => {
      if (ompSessionFile(id)) return status(409, { error: OMP_NO_FORK });
      const b = body as { hsession?: string; target?: string; show?: boolean };
      const here = machineName();
      const tSession = b.target?.startsWith(`${here}:`) ? b.target.slice(here.length + 1) : b.hsession;
      // another machine: its claude cannot resume a session whose transcript lives here; the transcript (and
      // the repo state) must travel first, which the herdr board's move/fork does. Not done from purrbot yet.
      if (b.target && !b.target.startsWith(`${here}:`))
        return status(409, { error: `another machine (${b.target}): the session's transcript must travel there first. Not built in purrbot yet; for now ask that machine's agent or use the herdr board's fork.` });
      if (tSession) b.hsession = tSession;
      const info = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id);
      if (!info?.cwd) return status(404, { error: "no such session" });
      try {
        const r = await forkSession(id, { dir: info.cwd, title: `${(info.customTitle || info.summary || "session").slice(0, 60)} (herdr)` });
        if (info.tag) await tagSession(r.sessionId, info.tag).catch(() => {});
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
    .post("/:id/fork", { ...id, parse: "lenient" }, async ({ purr, params: { id }, body, status }) => {
      if (ompSessionFile(id)) return status(409, { error: OMP_NO_FORK });
      const b = body as { title?: string };
      const info = (await listSessions({ limit: 2000 })).find((x) => x.sessionId === id);
      if (!info) return status(404, { error: "no such session" });
      try {
        const r = await forkSession(id, { ...(info.cwd ? { dir: info.cwd } : {}), ...(b.title ? { title: b.title.slice(0, 120) } : {}) });
        // keep it in the same workspace / bot as the original
        if (info.tag) await tagSession(r.sessionId, info.tag).catch((e) => dlog("session.fork.tag-failed", r.sessionId, String(e)));
        dlog("session.fork", id, { to: r.sessionId, writer: purr.sessionWriter(id), tag: info.tag ?? null });
        return { sessionId: r.sessionId, cwd: info.cwd ?? null };
      } catch (e) {
        return status(500, { error: (e as Error).message });
      }
    })
    // file a session under its team bot (by the oracle in its path), so the team workspace lists it
    .post("/:id/file", { ...id, parse: "strict" }, async ({ purr, params: { id }, body, status }) => {
      const b = body as { workspace?: string };
      if (purr.sessionWriter(id)) return status(409, { error: "this session is running somewhere; file it when it is idle" });
      const info = (await listSessions({ limit: 2000 })).find((x) => x.sessionId === id);
      const hit = info?.cwd ? botForPath(info.cwd, b.workspace && b.workspace !== "local" ? b.workspace : undefined) : null;
      if (!hit) return status(404, { error: "no team workspace has this oracle as a bot" });
      await tagSession(id, sessionTag(hit.workspace, hit.bot.id));
      dlog("session.filed", id, { workspace: hit.workspace, bot: hit.bot.id });
      return { workspace: hit.workspace, bot: hit.bot.id, name: hit.bot.name };
    })
    // Sleep = give a session back to the web (Nat 2026-11-29: "i need it close and adhoc claude -p for each session"):
    // close the herdr pane that holds it (the transcript stays), so the next message wakes it for one turn again. A
    // pane that is working is not closed. A long-run choice ends with it (keep.ts), so it is not woken again.
    .post("/:id/release", id, ({ purr, params: { id }, status }) => {
      const r = purr.sleepSession(id);
      if (!r.ok) return status(r.status, { error: r.error });
      if (keepOf(id)?.sleep === "longrun") setKeep(id, null);
      const { ok: _ok, ...rest } = r;
      return r.released === "free" ? { ...rest, note: "no herdr pane holds this session" } : rest;
    })
    // How a session lives between messages (keep.ts): GET = its Sleep choice now (saved, or its folder's / Settings'),
    // with the long-run state; POST {sleep: "adhoc" | "short" | "longrun" | null, quietMin?, cwd?} sets it. longrun
    // wakes it in herdr now; adhoc / short put a pane that holds it to sleep first; null = back to the folder's choice.
    .get("/:id/keep", id, ({ purr, params: { id }, query }) => purr.keepView(id, query.cwd ?? keepOf(id)?.cwd))
    .post("/:id/keep", { ...id, parse: "lenient" }, async ({ purr, params: { id }, body, status }) => {
      const b = body as { sleep?: Sleep | null; quietMin?: number; cwd?: string; hsession?: string };
      if (b.sleep != null && !SLEEPS.includes(b.sleep)) return status(400, { error: `sleep must be one of ${SLEEPS.join(", ")}, or null` });
      const cwd = b.cwd || keepOf(id)?.cwd || (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id)?.cwd;
      if (b.sleep === "longrun") {
        const r = await purr.wakeSession(id, { hsession: b.hsession, show: false });
        if (!r.ok) return status(r.status, { error: r.error });
        setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], quietMin: b.quietMin || undefined });
        return purr.keepView(id, cwd);
      }
      // ad hoc / short / back to the folder's choice: nothing stays awake in herdr for it
      if (herdrAgents(true).some((a) => a.sessionId === id) || purr.wakingIn(id)) {
        const r = purr.sleepSession(id);
        if (!r.ok) return status(r.status, { error: r.error });
      }
      setKeep(id, b.sleep ? { sleep: b.sleep, cwd } : null);
      return purr.keepView(id, cwd);
    })
    // what really runs a session now (Nat 2026-11-29: "can you show current like this", Claude Code's statusline):
    // a herdr pane that holds it → that pane's own bottom lines (its statusline, model, ctx); else the last turn's proof
    .get("/:id/status", id, async ({ purr, params: { id } }) => {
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
      const p = (readProofs(400) as { session?: string; cwd?: string; engine?: string; engineName?: string; dest?: string; model?: string; creds?: string[]; at?: number }[]).find((x) => x.session === id);
      const ctx = p?.cwd ? purr.lastContext(p.cwd, id) : null;
      return { kind: "turn", engine: p?.engineName ?? p?.engine ?? null, dest: p?.dest ?? null, model: p?.model ?? null, creds: p?.creds ?? [], ctx, at: p?.at ?? null };
    });

