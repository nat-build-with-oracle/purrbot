// Orchestra: a bot has one main session (the host) and many worktree sessions. `sync` gathers every worktree's
// state in one shot (branch, git, who is writing, its last answer) and hands it to main as one message, the way
// herdr's ⌘L (herdr-wtcast) reaches the whole repo. Nat 2026-11-28: "1 call cli to sync one shot to center main".
import { getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
import { theSessionIndex } from "../sessions/index";
import type { Session } from "../models/sessions";
import { existsSync, realpathSync } from "node:fs";
import { machineName } from "./env";
import { getWorkspace, sessionTag, botForPath, type WsBot } from "../workspaces/workspaces";

type Writer = { by: "chat" | "terminal" | "herdr"; pane?: string; hsession?: string } | null;
export type TreeNode = {
  cwd: string;
  main: boolean; // the bot's own checkout (not a worktree)
  branch: string | null;
  git: { changed: number; ahead: number | null; behind: number | null; last: string | null } | null;
  sessions: { id: string; title: string; at: number; writer: Writer }[];
  last: string | null; // the newest session's last assistant words
};

const real = (p: string) => {
  try {
    return realpathSync(p).replace(/\/+$/, "");
  } catch {
    return p.replace(/\/+$/, "");
  }
};
const git = (cwd: string, args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe", timeout: 5000 });
  return r.exitCode === 0 ? r.stdout.toString().trim() : null;
};
const titleOf = (s: Pick<Session, "customTitle" | "summary" | "firstPrompt" | "sessionId">) => (s.customTitle || s.summary || s.firstPrompt || s.sessionId.slice(0, 8)).replace(/\s+/g, " ").slice(0, 80);

function gitInfo(cwd: string): TreeNode["git"] {
  if (!existsSync(cwd)) return null;
  const st = git(cwd, ["status", "--porcelain"]);
  if (st === null) return null;
  const lr = git(cwd, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]);
  const [behind, ahead] = lr ? lr.split(/\s+/).map(Number) : [null, null];
  return { changed: st ? st.split("\n").length : 0, ahead, behind, last: git(cwd, ["log", "-1", "--format=%h %s (%cr)"]) };
}

async function lastWords(id: string, cwd: string) {
  try {
    const msgs = await getSessionMessages(id, { dir: cwd });
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i] as { type?: string; message?: { content?: unknown } };
      if (m.type !== "assistant") continue;
      const c = m.message?.content;
      const text = Array.isArray(c) ? c.filter((b: { type?: string }) => b?.type === "text").map((b: { text?: string }) => b.text ?? "").join(" ") : typeof c === "string" ? c : "";
      if (text.trim()) return text.replace(/\s+/g, " ").trim().slice(-420);
    }
  } catch {}
  return null;
}

// by id, name or any alias ("mali", "Mali Oracle", "มะลิ")
export function findBot(wsId: string, ref: string): WsBot | null {
  const bots = getWorkspace(wsId)?.bots ?? [];
  const low = ref.trim().toLowerCase();
  const names = (b: WsBot) => [b.id, b.name, ...(b.aliases ?? [])].map((n) => n.toLowerCase());
  return bots.find((b) => b.id === ref) ?? bots.find((b) => names(b).some((n) => n === low || n.replace(/[- ]oracle$/, "") === low)) ?? null;
}

// Every checkout of the bot's repo that has a session (main first, then worktrees by newest activity).
export async function botTree(wsId: string, bot: WsBot, writerOf: (id: string) => Writer) {
  const home = real(bot.cwd);
  const tag = sessionTag(wsId, bot.id);
  const all = (await theSessionIndex().list()).rows;
  const mine = all.filter((s) => s.tag === tag || (s.cwd && botForPath(s.cwd, wsId)?.bot.id === bot.id));
  // the repo's own worktree list, so a worktree outside the repo folder (~/.herdr/worktrees/...) still counts
  const wt = new Map<string, string | null>();
  const porcelain = git(home, ["worktree", "list", "--porcelain"]) ?? "";
  let cur = "";
  for (const line of porcelain.split("\n")) {
    if (line.startsWith("worktree ")) wt.set((cur = real(line.slice(9))), null);
    else if (line.startsWith("branch ") && cur) wt.set(cur, line.slice(7).replace("refs/heads/", ""));
  }
  const byCwd = new Map<string, Session[]>();
  for (const s of mine) {
    const c = real(s.cwd ?? home);
    byCwd.set(c, [...(byCwd.get(c) ?? []), s]);
  }
  const nodes: TreeNode[] = [];
  for (const [cwd, list] of byCwd) {
    list.sort((a, b) => b.lastModified - a.lastModified);
    nodes.push({
      cwd,
      main: cwd === home,
      branch: wt.get(cwd) ?? git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
      git: gitInfo(cwd),
      sessions: list.slice(0, 6).map((s) => ({ id: s.sessionId, title: titleOf(s), at: s.lastModified, writer: writerOf(s.sessionId) })),
      last: null,
    });
  }
  nodes.sort((a, b) => Number(b.main) - Number(a.main) || b.sessions[0].at - a.sessions[0].at);
  await Promise.all(nodes.filter((n) => !n.main).map(async (n) => (n.last = await lastWords(n.sessions[0].id, n.cwd))));
  const mainNode = nodes.find((n) => n.main);
  const main = bot.mainSession && mine.some((x) => x.sessionId === bot.mainSession) ? bot.mainSession : mainNode?.sessions[0]?.id ?? null;
  return { bot: { id: bot.id, name: bot.name, cwd: home }, main, nodes };
}

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const state = (w: Writer) => (!w ? "idle" : w.by === "herdr" ? `live in herdr ${w.pane}` : w.by === "terminal" ? "live in the Terminal view" : "answering now");

// The one message main gets.
export function syncReport(tree: Awaited<ReturnType<typeof botTree>>) {
  const wts = tree.nodes.filter((n) => !n.main);
  const when = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Bangkok" }).slice(0, 16);
  const lines = [`[purrbot sync → ${tree.bot.name} main] ${when} · ${wts.length} worktree${wts.length === 1 ? "" : "s"}`, ""];
  wts.forEach((n, i) => {
    const s = n.sessions[0];
    const g = n.git;
    lines.push(`${i + 1}. ${n.branch ?? n.cwd.split("/").pop()} · ${state(s.writer)} · ${ago(s.at)}`);
    lines.push(`   session ${s.id.slice(0, 8)} "${s.title}"${n.sessions.length > 1 ? ` (+${n.sessions.length - 1} more)` : ""}`);
    if (g) lines.push(`   git: ${g.changed} changed${g.ahead !== null ? ` · ahead ${g.ahead} · behind ${g.behind}` : " · no upstream"}${g.last ? ` · last ${g.last}` : ""}`);
    lines.push(`   path: ${n.cwd}`);
    if (n.last) lines.push(`   last words: "${n.last}"`);
    lines.push("");
  });
  if (!wts.length) lines.push("No worktree sessions right now.", "");
  lines.push("You are main for this bot. Read this as the state of your worktrees: say in a few lines what each one is doing, which are stuck, done or need Nat, and what you would send each one next. Do not change files for this.");
  return lines.join("\n");
}

// ── Broadcast + report back (Nat 2026-11-28: "ยิงไปบอกทุก session แล้วให้ report กลับมา") ─────────────────────
// purrbot is the post office. Each worktree session gets the ask:
//   idle            → purrbot resumes it for one turn and keeps its answer (no pane needs to be open)
//   live (herdr /   → the ask is typed there with a callback line: `purrbot report <sync> <session> "..."`
//   Terminal view)
//   answering now   → skipped, marked busy
// When every report is in (or after the deadline) the reports go to main as one message.
// where: the machine, and for a live one the herdr session + pane it was in when the ask went out
export type SyncReport = { session: string; branch: string | null; cwd: string; where: { machine: string; herdr?: string; pane?: string; terminal?: boolean }; via: "turn" | "live" | "busy" | "error"; text: string | null; at: number | null };
export type Sync = {
  id: string;
  bot: { ws: string; id: string; name: string };
  main: string | null;
  mainCwd: string;
  ask: string;
  started: number;
  deadline: number;
  reports: SyncReport[];
  delivered: null | { to: string; at: number } | { error: string };
};
export const syncs = new Map<string, Sync>();

export type SyncDeps = {
  writerOf: (id: string) => Writer;
  herdrPrompt?: (to: { hsession?: string; pane: string }, text: string) => boolean; // type into any herdr pane
  sendLive: (id: string, text: string) => Promise<boolean>;
  turn: (b: { sessionId: string; cwd: string; prompt: string }) => Promise<string>; // the final answer text
};

const DEFAULT_ASK = "Report in 3 short lines: what you are doing, what is done, what is stuck or needs Nat.";
// how a one-shot (purrbot turn) worktree answers: its reply IS the report, so no tools and no sending anywhere
const TURN_RULE = "Answer from what you already know, in plain text. Do not use any tools and do not message anyone: your reply is the report, and purrbot hands it to main.";

export async function startSync(wsId: string, bot: WsBot, opts: { ask?: string; minutes?: number; from?: string }, deps: SyncDeps) {
  const tree = await botTree(wsId, bot, deps.writerOf);
  const id = Math.random().toString(36).slice(2, 8);
  const ask = (opts.ask ?? "").trim() || DEFAULT_ASK;
  const s: Sync = {
    id,
    bot: { ws: wsId, id: bot.id, name: bot.name },
    main: tree.main,
    mainCwd: tree.nodes.find((n) => n.sessions.some((x) => x.id === tree.main))?.cwd ?? tree.bot.cwd,
    ask,
    started: Date.now(),
    deadline: Date.now() + (opts.minutes ?? 6) * 60000,
    reports: [],
    delivered: null,
  };
  syncs.set(id, s);
  const wts = tree.nodes.filter((n) => !n.main);
  const host = machineName();
  const header = (sid: string) =>
    `[purrbot sync ${id} · from ${opts.from ? `${opts.from} via purrbot ⌘J` : `${bot.name} main`} on ${host} → all ${bot.name} worktrees] ${ask}\n(Your answer is collected by purrbot and handed to ${bot.name}'s main session with the others; main sums up for Nat and sends next steps.)`;
  // the asks go out in the background: the caller gets the sync id at once and polls /api/orchestra/sync/<id>
  void Promise.all(
    wts.map(async (n) => {
      const ses = n.sessions[0];
      const w = deps.writerOf(ses.id);
      const r: SyncReport = {
        session: ses.id,
        branch: n.branch,
        cwd: n.cwd,
        where: { machine: machineName(), ...(w?.by === "herdr" ? { herdr: w.hsession, pane: w.pane } : w?.by === "terminal" ? { terminal: true } : {}) },
        via: "turn",
        text: null,
        at: null,
      };
      s.reports.push(r);
      if (w?.by === "chat") return Object.assign(r, { via: "busy", text: "(answering something else right now)", at: Date.now() });
      if (w) {
        r.via = "live";
        const ok = await deps.sendLive(ses.id, `${header(ses.id)}\nWhen done, run exactly: purrbot report ${id} ${ses.id.slice(0, 8)} "<your 3 lines>"`);
        if (!ok) Object.assign(r, { via: "error", text: "could not type into its pane", at: Date.now() });
        return;
      }
      try {
        const text = await deps.turn({ sessionId: ses.id, cwd: n.cwd, prompt: `${header(ses.id)}\n${TURN_RULE}` });
        Object.assign(r, { text: text || "(no answer)", at: Date.now() });
      } catch (e) {
        Object.assign(r, { via: "error", text: (e as Error).message, at: Date.now() });
      }
      maybeDeliver(s, deps);
    }),
  ).then(() => maybeDeliver(s, deps));
  const timer = setInterval(() => {
    if (s.delivered) return clearInterval(timer);
    if (Date.now() > s.deadline) {
      maybeDeliver(s, deps, true);
      clearInterval(timer);
    }
  }, 5000);
  return s;
}

export function addReport(syncId: string, session: string, text: string, deps: SyncDeps) {
  const s = syncs.get(syncId);
  if (!s) return null;
  const r = s.reports.find((x) => x.session.startsWith(session));
  if (!r) return null;
  Object.assign(r, { text: text.slice(0, 2000), at: Date.now() });
  maybeDeliver(s, deps);
  return s;
}

const delivering = new Set<string>();
async function maybeDeliver(s: Sync, deps: SyncDeps, force = false) {
  if (s.delivered || delivering.has(s.id)) return;
  const waiting = s.reports.filter((r) => r.at === null);
  if (waiting.length && !force) return;
  delivering.add(s.id);
  const lines = [`[purrbot sync ${s.id} → ${s.bot.name} main] ${s.reports.length} worktree report${s.reports.length === 1 ? "" : "s"} for: "${s.ask}"`, ""];
  s.reports.forEach((r, i) => {
    const where = [r.where.machine, r.where.herdr ? `herdr ${r.where.herdr} ${r.where.pane}` : r.where.terminal ? "Terminal view" : "purrbot"].join(" · ");
    lines.push(`${i + 1}. ${r.branch ?? r.session.slice(0, 8)} · session ${r.session.slice(0, 8)} · ${where} · ${r.via === "turn" ? "answered in one purrbot turn" : r.via === "live" ? "answered from its pane" : r.via}`);
    lines.push(`   ${r.text ? r.text.replace(/\s+/g, " ").slice(0, 700) : "(no report before the deadline)"}`);
    lines.push("");
  });
  lines.push(
    `You are main. Sum this up for Nat in a few lines: who is done, who is stuck, what each one should do next. Then act: for each worktree that has a clear next step that does not need Nat, send it with: purrbot send ${s.bot.id} "<step>" --to <session id> --ws ${s.bot.ws}. List what you sent and what waits for Nat.`,
  );
  const text = lines.join("\n");
  try {
    if (!s.main) throw new Error("this bot has no main session yet");
    const w = deps.writerOf(s.main);
    if (w?.by === "chat") {
      // main is answering: try again shortly
      delivering.delete(s.id);
      setTimeout(() => maybeDeliver(s, deps, true), 15000);
      return;
    }
    if (w) {
      const ok = await deps.sendLive(s.main, text);
      s.delivered = ok ? { to: `main (live, ${w.pane ?? w.by})`, at: Date.now() } : { error: "could not type into main's pane" };
    } else {
      s.delivered = { to: "main (turn)", at: Date.now() };
      deps.turn({ sessionId: s.main, cwd: s.mainCwd, prompt: text }).catch(() => {});
    }
  } catch (e) {
    s.delivered = { error: (e as Error).message };
  }
  delivering.delete(s.id);
}

// ── ⌘J: one line to main, to all (main + every worktree), or to one session ─────────────────────────────
export type SendResult = { session: string; branch: string | null; how: "turn" | "live" | "busy" | "queued" | "error"; note?: string };
// replyTo: a herdr pane (the asker, e.g. an agent that ran `maw purr ask`). A one-shot turn's answer is typed back
// there by purrbot itself, so the asked bot needs no tools; a live bot is told how to answer there.
export type ReplyTo = { hsession?: string; pane: string } | { session: string };

// A reply for a session: wait while a turn is writing it (the asker's own turn, usually), then type it in if the
// session is live in herdr / Terminal, else give it one more turn. Up to 15 minutes.
export async function deliverToSession(session: string, text: string, deps: SyncDeps) {
  const until = Date.now() + 15 * 60000;
  while (deps.writerOf(session)?.by === "chat") {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (deps.writerOf(session)) return deps.sendLive(session, text);
  const info = await theSessionIndex().get(session);
  if (!info) return false;
  await deps.turn({ sessionId: session, cwd: info.cwd ?? "", prompt: text });
  return true;
}

export async function sendTo(wsId: string, bot: WsBot, to: string, text: string, deps: SyncDeps, replyTo?: ReplyTo, sender?: string, opts: { worktreesOnly?: boolean; guide?: (mainId: string | null) => string } = {}) {
  const tree = await botTree(wsId, bot, deps.writerOf);
  const targets: { id: string; cwd: string; branch: string | null; main: boolean }[] = [];
  for (const n of tree.nodes) {
    const id = n.main && tree.main ? tree.main : n.sessions[0].id;
    targets.push({ id, cwd: n.cwd, branch: n.branch, main: n.main });
  }
  const chosen = to === "all" ? targets.filter((t) => !(opts.worktreesOnly && t.main)) : to === "main" ? targets.filter((t) => t.id === tree.main) : targets.filter((t) => t.id === to);
  if (to === "main" && !chosen.length && tree.main) chosen.push({ id: tree.main, cwd: tree.bot.cwd, branch: null, main: true });
  // a bot with no session yet: its first session starts here (it becomes its main)
  if ((to === "main" || to === "all") && !chosen.length) chosen.push({ id: "", cwd: tree.bot.cwd, branch: null, main: true });
  if (!chosen.length) throw new Error("no such session in this bot");
  const label = to === "all" ? `all ${bot.name}` : to === "main" ? `${bot.name} main` : "you";
  // who sent it, from which machine, and where an answer goes: the agent reading the line must know all three
  const host = machineName();
  const who = (sender ?? "").replace(/[\[\]\n]/g, "").slice(0, 40);
  const from = !replyTo
    ? `${who || "Nat"} via purrbot ⌘J on ${host}`
    : "session" in replyTo
      ? `${who ? `${who}, ` : ""}session ${replyTo.session.slice(0, 8)} via purrbot on ${host}`
      : `${who ? `${who}, ` : ""}herdr ${replyTo.hsession ?? ""} ${replyTo.pane} on ${host}`.replace(/\s+/g, " ");
  // where an answer goes: a pane (typed in) or a session (a new turn there, once it is free)
  const answer = (t: string) =>
    !replyTo ? undefined : "session" in replyTo ? void deliverToSession(replyTo.session, t, deps) : deps.herdrPrompt?.(replyTo, t);
  const count = chosen.length > 1 ? ` · ${chosen.length} sessions` : "";
  // how to answer, spelled out: where the reply goes, and the exact command for reaching main or a teammate
  const back = [
    !replyTo ? "(Answer here in this session: your reply is what Nat reads in purrbot.)" : "",
    `(To tell ${bot.name}'s main session: purrbot send ${bot.id} "<text>" --ws ${wsId}`,
    ` · another bot: purrbot send <bot-id> "<text>" --ws ${wsId} · their answer comes back to you as a new turn.)`,
  ].join("");
  const where = opts.guide ? `\n${opts.guide(tree.main)}` : `\n${back}`;
  const line = `[⌘J from ${from} → ${label}${count}] ${text}${where}`;
  return Promise.all(
    chosen.map(async (t): Promise<SendResult> => {
      const w = t.id ? deps.writerOf(t.id) : null;
      // answering something else: queue it, it goes in as the next turn (never dropped)
      if (w?.by === "chat") {
        void deliverToSession(t.id, line, deps);
        return { session: t.id, branch: t.branch, how: "queued" as SendResult["how"], note: "answering now; goes in when it is done" };
      }
      const liveLine = !replyTo
        ? `${line}\n(How: typed into your ${w?.by === "herdr" ? `herdr pane ${w.pane}` : "Terminal view"} by purrbot.)`
        : "session" in replyTo
          ? `${line}\nAnswer back with: purrbot reply ${replyTo.session} "[reply from ${bot.name}] <your answer>"`
          : `${line}\nAnswer back with: herdr${replyTo.hsession ? ` --session ${replyTo.hsession}` : ""} agent prompt ${replyTo.pane} "[reply from ${bot.name}] <your answer>"`;
      if (w) return (await deps.sendLive(t.id, liveLine)) ? { session: t.id, branch: t.branch, how: "live", note: w.pane ?? w.by } : { session: t.id, branch: t.branch, how: "error", note: "could not type into its pane" };
      deps
        .turn({
          sessionId: t.id,
          cwd: t.cwd,
          prompt: replyTo
            ? `${line}\n(How: purrbot runs this as one turn in your session${t.id ? "" : " (your first)"}. Just answer here in plain text: purrbot hands your reply to the asker. Do not send it yourself.)`
            : `${line}\n(How: purrbot runs this as one turn in your session${t.id ? "" : " (your first)"}.)`,
        })
        .then((a) => answer(`[reply from ${bot.name}${chosen.length > 1 ? ` · ${t.branch ?? t.id.slice(0, 8)}` : ""}] ${a || "(no answer)"}`))
        .catch((e) => answer(`[reply from ${bot.name}] failed: ${(e as Error).message}`)); // one-shot turn in the background
      return { session: t.id, branch: t.branch, how: "turn" };
    }),
  );
}
