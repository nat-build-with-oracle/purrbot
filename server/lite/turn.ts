// One direct turn: talk to a sleeping session with no purrbot server at all (Nat, 2026-12-15).
//
// m5 rebooted and the full server did not come back, so `purrbot ask` / `talk` / `maw purr` all died with "no purrbot
// server answers". A sleeping session needs no server: its engine files it on disk, and the engine's own CLI continues
// it (`claude -p --resume <id>`, `codex exec resume <id>`, `thclaws -p --resume <id>`). This module runs that through
// the engine's DirectEngine (engines.ts) and streams the same TurnEvent lines the full server's POST /api/turn sends,
// so the CLI prints a direct turn with its usual code. Claude Code is the engine when none is named.
//
// Used in process by `purrbot ask|talk --direct` (and as the fallback when the server does not answer), and over HTTP
// by purrbot-lite (bin/purrbot-lite.ts). Nothing else is here: no pool, no queue, no approvals, no plugins' processes.
//
// Two writers on one transcript split a session, so a session someone holds (a herdr pane) is refused (talk types into
// that pane when the server is up). The folder's own credentials come from its .envrc (direnv exec), else the caller's
// env, without what ties a process to a terminal or a Claude Code session (core/env.ts baseEnv).
import { neverAnswered } from "../sessions/answered";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { TurnEvent } from "../models/chat";
import type { HerdrAgent } from "../herdr/herdr";
import { herdrAgentsAsync } from "../herdr/herdr";
import { baseEnv } from "../core/env";
import { realCwd } from "../sessions/session-home";
import { noteOrigin, originOf, type Origin } from "../sessions/origin";
import type { DirectArgvPlan, DirectEngine, DirectHolder, DirectPermission, DirectSession } from "./engines";
import { directEngine, directEngines } from "./engines";
import { TurnClock } from "../sessions/timings";

/** what one direct turn is asked to do */
export type DirectRequest = {
  /** the folder, as asked (resolved to its real path here) */
  folder: string;
  /** resume this session; none: a new session (the CLI picks the newest one itself, see newestSession) */
  session?: string | null;
  prompt: string;
  model?: string | null;
  /** bypassPermissions | acceptEdits | default; none: the engine's own settings */
  permissionMode?: string | null;
  /** claude (none), codex, thclaws, or an alias (cli, pool ...) */
  engine?: string | null;
  /** who is typing, kept in origins.json for a new session (sessions/origin.ts): agent when not said */
  origin?: Origin | null;
  /** the way it came in, kept with the origin: "direct" (the CLI, in process) when not said, "lite" for purrbot-lite */
  via?: string | null;
} & DirectStamps;

/** what a direct turn's timings (#146) are told about the message: its trace, when it was queued, who sent it */
export type DirectStamps = { trace?: string | null; queuedAt?: number | null; from?: string | null; via?: string | null };

/** a direct turn, checked and ready to run */
export interface DirectPlan extends DirectArgvPlan {
  engine: DirectEngine;
  /** the argv, direnv exec in front when the folder has an .envrc */
  argv: string[];
  stdin: string;
  output: "lines" | "chunks";
  /** the folder's .envrc is used (direnv exec) */
  direnv: boolean;
  /** recorded with the session in origins.json when the engine says its id (runDirect) */
  origin: Origin;
  via: string;
}

/** why a direct turn was not started */
export type DirectRefusalKind = "pane" | "no-folder" | "no-session" | "no-bin" | "no-engine" | "empty";
export class DirectRefused extends Error {
  readonly kind: DirectRefusalKind;
  /** who holds the session, for kind "pane" */
  readonly holder?: DirectHolder;
  constructor(kind: DirectRefusalKind, message: string, holder?: DirectHolder) {
    super(message);
    this.name = "DirectRefused";
    this.kind = kind;
    this.holder = holder;
  }
}

/** the Claude Code sessions open in herdr panes on this machine (none when herdr is not installed) */
export async function herdrPanes(): Promise<HerdrAgent[]> {
  if (!Bun.which("herdr")) return [];
  return herdrAgentsAsync().catch(() => []);
}

/** the engine a name means, or a refusal naming the ones there are */
export async function engineOrRefuse(name?: string | null): Promise<DirectEngine> {
  const e = await directEngine(name);
  if (e) return e;
  const ids = (await directEngines()).map((x) => x.id);
  throw new DirectRefused("no-engine", `no direct engine "${name}": ${ids.join(", ")}`);
}

/** a folder's sessions of an engine, newest first */
export const folderSessions = (folder: string, engine: DirectEngine): DirectSession[] => engine.sessions(folder);

/** the newest session of a folder that nobody holds, or undefined */
export async function newestSession(folder: string, engine: DirectEngine, panes: HerdrAgent[]): Promise<DirectSession | undefined> {
  // a session whose every turn failed (only Claude Code error lines) is no conversation to carry on (#155)
  for (const s of engine.sessions(folder)) if (!neverAnswered(s.file) && !(await engine.heldBy(s.sessionId, panes))) return s;
  return undefined;
}

/** the folder a session of this folder runs in, or null when it is not this folder's */
export const sessionHome = (folder: string, session: string, engine: DirectEngine): string | null => engine.sessionHome(folder, session);

/** a holder as one line: "herdr laris-co w1:p1" */
export const holderText = (h: DirectHolder) =>
  h.by === "herdr" ? `herdr ${h.hsession ?? "default"} ${h.pane ?? "?"}` : h.by === "process" ? `a live claude process (pid ${h.pid}) outside herdr` : "another purrbot-lite turn";

const PERMISSIONS: DirectPermission[] = ["bypassPermissions", "acceptEdits", "default"];

/** check a request and decide how it runs; throws DirectRefused when it may not */
export async function planDirect(req: DirectRequest, panes?: HerdrAgent[]): Promise<DirectPlan> {
  const prompt = req.prompt.trim();
  if (!prompt) throw new DirectRefused("empty", "empty prompt");
  if (!existsSync(req.folder)) throw new DirectRefused("no-folder", `no such folder: ${req.folder}`);
  const engine = await engineOrRefuse(req.engine);
  const bin = engine.bin();
  if (!bin) throw new DirectRefused("no-bin", `${engine.available().error ?? `no ${engine.id} binary`} (${engine.label})`);
  let cwd = realCwd(req.folder);
  const session = req.session || null;
  if (session) {
    const holder = await engine.heldBy(session, panes ?? (await herdrPanes()));
    if (holder)
      throw new DirectRefused("pane", `session ${session} is open in ${holderText(holder)}: two writers would split it. Use talk (types into that pane while the server is up), or start a new session`, holder);
    const home = engine.sessionHome(req.folder, session);
    if (!home) throw new DirectRefused("no-session", `no ${engine.id} session ${session} in ${cwd}`);
    cwd = home;
  }
  const permissionMode = PERMISSIONS.includes(req.permissionMode as DirectPermission) ? (req.permissionMode as DirectPermission) : null;
  const base: DirectArgvPlan = { bin, cwd, session, prompt, model: req.model ?? null, permissionMode };
  const cmd = engine.argv(base);
  const direnv = existsSync(join(cwd, ".envrc")) && Boolean(Bun.which("direnv"));
  return { ...base, engine, argv: [...(direnv ? ["direnv", "exec", cwd] : []), ...cmd.argv], stdin: cmd.stdin, output: cmd.output, direnv, origin: originOf(req.origin), via: req.via || "direct" };
}

/** the env a direct turn runs with: the caller's, without what ties a process to a terminal or a Claude Code session */
export function directEnv(): Record<string, string> {
  return baseEnv();
}

/** run a planned turn: the engine's output as TurnEvents. An engine that exits before its result ends with an error */
export async function* runDirect(plan: DirectPlan, signal?: AbortSignal, stamps: DirectStamps = {}): AsyncGenerator<TurnEvent> {
  // its start and end rows go in proof-log like a server turn's, marked direct (#146)
  const clock = new TurnClock({ trace: stamps.trace, engine: plan.engine.id, engineName: plan.engine.label, cwd: plan.cwd, queuedAt: stamps.queuedAt, from: stamps.from, via: stamps.via ?? "direct", origin: plan.origin, login: "local", direct: true });
  let failed = false;
  try {
    for await (const e of runDirectRaw(plan, signal)) {
      const out = e.type === "init" ? { ...e, trace: clock.trace } : e;
      clock.see(out);
      yield out;
    }
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    clock.end({ stopped: Boolean(signal?.aborted), failed });
  }
}

async function* runDirectRaw(plan: DirectPlan, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
  const p = Bun.spawn(plan.argv, { cwd: plan.cwd, env: directEnv(), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const parse = plan.engine.parse(plan);
  const stop = () => {
    try {
      p.kill("SIGINT");
    } catch {}
  };
  signal?.addEventListener("abort", stop);
  p.stdin.write(plan.stdin);
  p.stdin.end();
  // stdout and stderr are read side by side; their events meet in one queue, in the order they came
  const queue: TurnEvent[] = [];
  let wake: (() => void) | null = null;
  const push = (es: TurnEvent[]) => {
    if (!es.length) return;
    queue.push(...es);
    wake?.();
  };
  const tail: string[] = [];
  const readLines = async (stream: ReadableStream<Uint8Array>, each: (line: string) => void) => {
    const dec = new TextDecoder();
    let rest = "";
    for await (const chunk of stream) {
      const lines = (rest + dec.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) each(l);
    }
    if (rest.trim()) each(rest);
  };
  const out =
    plan.output === "lines"
      ? readLines(p.stdout, (l) => push(parse.stdout(l)))
      : (async () => {
          const dec = new TextDecoder();
          for await (const chunk of p.stdout) push(parse.stdout(dec.decode(chunk, { stream: true })));
        })();
  const err = readLines(p.stderr, (l) => {
    tail.push(l);
    if (tail.length > 30) tail.shift();
    push(parse.stderr(l));
  });
  let finished = false;
  let read = false;
  const all = Promise.all([out, err]).finally(() => {
    finished = true;
    wake?.();
  });
  try {
    while (true) {
      while (queue.length) yield noted(plan, queue.shift()!);
      if (finished) break;
      await new Promise<void>((r) => (wake = r));
      wake = null;
    }
    await all;
    while (queue.length) yield noted(plan, queue.shift()!);
    read = true;
  } finally {
    signal?.removeEventListener("abort", stop);
    // the reader left before the output ended (Ctrl-C, a client that went away): the engine stops too
    if (!read && p.exitCode === null) stop();
  }
  const code = await p.exited;
  if (signal?.aborted) return;
  yield* parse.end(code, tail);
}

// the engine said which session it writes: who and how go in origins.json, as the full server does for its turns, so the
// Sessions page knows a direct turn's session too. `by` only for a new one (noteOrigin keeps an entry's first values).
function noted(plan: DirectPlan, e: TurnEvent): TurnEvent {
  if (e.type === "init" && e.sessionId) noteOrigin(e.sessionId, plan.origin, plan.via, Date.now(), plan.session ? null : "local");
  return e;
}

/** plan and run in one call; a refusal comes back as one error event */
export async function* directTurn(req: DirectRequest, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
  let plan: DirectPlan;
  try {
    plan = await planDirect(req);
  } catch (e) {
    if (e instanceof DirectRefused) {
      yield { type: "error", message: e.message };
      return;
    }
    throw e;
  }
  yield* runDirect(plan, signal, req);
}
