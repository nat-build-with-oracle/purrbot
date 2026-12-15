// One interface every engine of a direct turn implements (Nat, 2026-12-15: "make interface and go!").
//
// A direct turn (turn.ts) wakes a SLEEPING session with no purrbot server: it finds the folder's sessions on disk, makes
// sure nobody else is writing the one it picks, runs the engine's own CLI in the folder, and reads its output as the
// same TurnEvent lines the full server streams. Each engine knows its own part of that, and only that:
//
//   claude   built in (claude.ts)   claude -p --resume <id>, stream-json; sessions in ~/.claude/projects/<folder>/
//   codex    built in (codex.ts)    codex exec [resume <id>] --json; sessions in $CODEX_HOME/sessions/**/rollout-*.jsonl
//   thclaws  plugin (plugins/thclaws/direct.ts, plugin.json engine.direct)   thclaws -p [--resume <id>];
//            sessions in <folder>/.thclaws/state/sessions/
//
// An engine plugin brings its own direct engine by naming a module in plugin.json ("engine": {"direct": "direct.ts"}),
// which exports `engine` (a DirectEngine). Codex is built in: the full server has no Codex engine, and a plugin's
// manifest needs an ACP agent (engine.acp) that Codex does not have; a built-in module is one file and no new contract.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { TurnEvent } from "../models/chat";
import type { HerdrAgent } from "../herdr/herdr";
import { discover } from "../host/plugin-manager";
import { claudeEngine } from "./claude";
import { codexEngine } from "./codex";

/** what a turn may do: purrbot's permission modes (--skip, --edits, --ask), or null for the engine's own settings */
export type DirectPermission = "bypassPermissions" | "acceptEdits" | "default" | null;

/** is the engine's CLI on this machine */
export interface DirectAvailability {
  ok: boolean;
  bin: string | null;
  version: string | null;
  /** why not, when ok is false */
  error?: string;
}

/** one session of an engine, as its own files say */
export interface DirectSession {
  sessionId: string;
  /** its transcript */
  file: string;
  mtime: number;
  /** the folder it runs in (where the engine filed it; a Claude subfolder's session lives at its repo root) */
  cwd: string;
}

/** who writes a session now: a second writer would split it */
export interface DirectHolder {
  /** a herdr pane, a live process seen with no pane (a terminal), or another purrbot-lite turn */
  by: "herdr" | "process" | "lite";
  pane?: string;
  hsession?: string;
  /** the writing process, when known */
  pid?: number;
}

/** a checked turn, as an engine builds its command from it */
export interface DirectArgvPlan {
  /** the engine's binary */
  bin: string;
  /** where it runs */
  cwd: string;
  /** resume this one; null: a new session */
  session: string | null;
  prompt: string;
  model: string | null;
  permissionMode: DirectPermission;
}

/** the command a turn runs, and how its output is read */
export interface DirectCommand {
  argv: string[];
  /** written to its stdin, then stdin is closed */
  stdin: string;
  /** stdout cut into lines (JSONL engines) or handed over as it comes (a plain text answer) */
  output: "lines" | "chunks";
}

/** reads one run's output into TurnEvents; made fresh for each turn (it may keep state) */
export interface DirectParser {
  stdout(text: string): TurnEvent[];
  stderr(line: string): TurnEvent[];
  /** the process ended: whatever is still owed (a result, or an error when none came) */
  end(code: number, stderrTail: string[]): TurnEvent[];
}

/** one engine a direct turn can run on */
export interface DirectEngine {
  id: string;
  label: string;
  /** other names `--engine` may give it (cli, pool ... are Claude) */
  aliases?: string[];
  /** the binary to run, or null when there is none */
  bin(): string | null;
  available(): DirectAvailability;
  /** the folder's sessions of this engine, newest first */
  sessions(folder: string): DirectSession[];
  /** the folder a session runs in, or null when the folder has no such session */
  sessionHome(folder: string, session: string): string | null;
  /** the transcript of a session that ran in cwd (for the CLI's "file" line), or null when unknown */
  sessionFile(cwd: string, session: string): string | null;
  /** who writes this session now, from the herdr panes of this machine; null: nobody this engine can see */
  heldBy(session: string, panes: HerdrAgent[]): Promise<DirectHolder | null>;
  argv(plan: DirectArgvPlan): DirectCommand;
  parse(plan: DirectArgvPlan): DirectParser;
  /** a line that says the engine cannot reach its model (not logged in, no key, a quota): error_api, exit 3 */
  apiError(line: string): boolean;
}

/** a plugin module that brings a direct engine */
export interface DirectEngineModule {
  engine: DirectEngine;
}

/** what `purrbot engines`-like listings show of a direct engine */
export interface DirectEngineView extends DirectAvailability {
  id: string;
  label: string;
  from: "builtin" | "plugin";
}

const BUILTIN: DirectEngine[] = [claudeEngine, codexEngine];

let plugins: Promise<DirectEngine[]> | null = null;
/** the direct engines engine plugins bring (plugin.json engine.direct), loaded once */
export function pluginEngines(): Promise<DirectEngine[]> {
  plugins ??= (async () => {
    const out: DirectEngine[] = [];
    for (const p of discover()) {
      if (!p.engine?.direct) continue;
      const file = resolve(p.dir, p.engine.direct);
      if (!existsSync(file)) continue;
      try {
        const m = (await import(file)) as Partial<DirectEngineModule>;
        if (m.engine && typeof m.engine.argv === "function" && !BUILTIN.some((b) => b.id === m.engine!.id)) out.push(m.engine);
      } catch (e) {
        console.error(`plugin ${p.id}: its direct engine ${file} did not load: ${(e as Error).message}`);
      }
    }
    return out;
  })();
  return plugins;
}

/** every direct engine: the built-ins, then the plugins' */
export async function directEngines(): Promise<DirectEngine[]> {
  return [...BUILTIN, ...(await pluginEngines())];
}

/** the engine a name means: its id or an alias; none given is Claude. null: no such direct engine */
export async function directEngine(name?: string | null): Promise<DirectEngine | null> {
  const want = (name ?? "").trim().toLowerCase().replace(/^(direct|lite):/, "");
  if (!want || want === "direct" || want === "lite") return claudeEngine;
  return (await directEngines()).find((e) => e.id === want || e.aliases?.includes(want)) ?? null;
}

/** the direct engines with whether each can run here */
export async function directEngineViews(): Promise<DirectEngineView[]> {
  const builtin = new Set(BUILTIN.map((e) => e.id));
  return (await directEngines()).map((e) => ({ id: e.id, label: e.label, from: builtin.has(e.id) ? "builtin" : "plugin", ...e.available() }));
}
