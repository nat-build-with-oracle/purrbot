// Timings (#146): every hop of one message, stamped and joined by one trace id.
//
// A turn already leaves a start row in proof-log.jsonl (proof.ts logProof, at init). A TurnClock watches the turn's
// TurnEvents (the same lines POST /api/turn streams, and a direct turn yields) and, when the stream ends, appends the
// turn's END row to the same log: { kind: "end", trace, startedAt, firstTokenAt, endedAt, cost, tokens, ok, error ... }.
// readProofs folds an end row into its start row; readTimings turns the pairs into wait / wake / work per message.
//
//   wait = startedAt - queuedAt      (the caller's queue: Oracle Chat sends queuedAt with the turn)
//   wake = firstTokenAt - startedAt  (waking the session: transcript load, process start, first token)
//   work = endedAt - firstTokenAt
//
// Names and numbers only, like the rest of proof-log: never the prompt, the answer, or an error's text (its kind only).
import { appendFileSync, existsSync, readFileSync } from "fs";
import { basename } from "path";
import { dataDir } from "../core/datadir";
import type { ProofRow, Timing, TimingRow, TurnEvent, TurnTokens } from "../models/chat";

const proofLog = () => dataDir("proof-log.jsonl");

const TRACE = /^[A-Za-z0-9._:-]{1,64}$/;
const FROM = /^[\w.@:-]{1,40}$/u;
const VIA = /^[a-z0-9][a-z0-9:_-]{0,39}$/;
/** a caller's trace id when it has the right shape, else a new one */
export const traceOf = (x: unknown): string => (typeof x === "string" && TRACE.test(x) ? x : `t-${crypto.randomUUID()}`);
/** a sender's name when it has the right shape, else null */
export const fromOf = (x: unknown): string | null => (typeof x === "string" && FROM.test(x) ? x : null);
const viaOf = (x: unknown): string | null => (typeof x === "string" && VIA.test(x) ? x : null);
// a queue time only when it is a time before now (and not years old)
const queuedOf = (x: unknown, now: number): number | null => (typeof x === "number" && Number.isFinite(x) && x <= now && now - x < 30 * 86_400_000 ? x : null);

const num = (...xs: unknown[]) => {
  for (const x of xs) if (typeof x === "number" && Number.isFinite(x)) return x;
  return 0;
};
/** an engine's usage object (Claude's snake_case, ACP's camelCase, omp's short names, Codex's) as TurnTokens; null
 *  when it names no token at all */
export function tokensOf(u: unknown): TurnTokens | null {
  if (!u || typeof u !== "object") return null;
  const r = u as Record<string, unknown>;
  const t: TurnTokens = {
    in: num(r.input_tokens, r.inputTokens, r.input),
    out: num(r.output_tokens, r.outputTokens, r.output),
    cacheRead: num(r.cache_read_input_tokens, r.cachedReadTokens, r.cacheReadTokens, r.cacheRead, r.cached_input_tokens),
    cacheWrite: num(r.cache_creation_input_tokens, r.cachedWriteTokens, r.cacheWriteTokens, r.cacheWrite),
  };
  return t.in || t.out || t.cacheRead || t.cacheWrite ? t : null;
}

/** what a TurnClock is told when the turn starts */
export type TurnClockStart = {
  trace?: unknown;
  engine: string;
  cwd: string;
  /** the folder it was asked for, when not where it ran */
  asked?: string;
  queuedAt?: unknown;
  from?: unknown;
  via?: unknown;
  origin?: "human" | "agent" | null;
  login?: string | null;
  /** a direct turn: the clock writes the start row too (no server's logProof runs) */
  direct?: boolean;
  engineName?: string;
  /** when the turn started (default now) */
  at?: number;
};
/** how the stream ended, as the turn's runner saw it */
export type TurnClockEnd = { stopped?: boolean; failed?: boolean };
type ResultEvent = Extract<TurnEvent, { type: "result" }>;
// the events that are the engine's own output: the first one stamps firstTokenAt
const OUTPUT = new Set(["delta", "thinking_delta", "phase", "assistant"]);

/** Watches one turn's TurnEvents and writes its end row once (see the top of this file). */
export class TurnClock {
  readonly trace: string;
  readonly startedAt: number;
  firstTokenAt: number | null = null;
  session: string | null = null;
  model: string | null = null;
  private result: ResultEvent | null = null;
  private done = false;
  private readonly o: TurnClockStart;
  private readonly queuedAt: number | null;
  constructor(o: TurnClockStart) {
    this.o = o;
    this.startedAt = o.at ?? Date.now();
    this.trace = traceOf(o.trace);
    this.queuedAt = queuedOf(o.queuedAt, this.startedAt);
  }
  /** one event of the turn, as it goes out */
  see(e: TurnEvent): void {
    if (e.type === "init") {
      this.session = e.sessionId || this.session;
      this.model = e.model || this.model;
      if (this.o.direct)
        // the shape of a server's proof row (the Proof page reads every field), with what a direct turn knows
        writeRow({ at: Date.now(), engine: this.o.engine, engineName: this.o.engineName ?? this.o.engine, process: null, viaP: this.o.engine === "claude", sdkStdio: null, dest: "direct (the engine's own login)", creds: [], model: this.model, claudeCode: e.claudeCode || null, provider: null, keyRef: null, session: this.session, cwd: e.cwd || this.o.cwd, trace: this.trace, direct: true });
    } else if (e.type === "result") {
      this.result = e;
      this.session = e.sessionId || this.session;
    } else if (this.firstTokenAt === null && OUTPUT.has(e.type)) this.firstTokenAt = Date.now();
  }
  /** the end row (written once; later calls answer null) */
  end(how: TurnClockEnd = {}): TimingRow | null {
    if (this.done) return null;
    this.done = true;
    const endedAt = Date.now();
    const r = this.result;
    const error = how.stopped ? "stopped" : how.failed ? "exception" : !r ? "no-result" : r.isError || r.subtype !== "success" ? (/^[\w-]{1,40}$/.test(r.subtype) && r.subtype !== "success" ? r.subtype : "error") : null;
    const row: TimingRow = {
      kind: "end",
      at: endedAt,
      trace: this.trace,
      session: this.session,
      engine: this.o.engine,
      model: this.model,
      cwd: this.o.cwd,
      ...(this.o.asked ? { asked: this.o.asked } : {}),
      ...(this.o.direct ? { direct: true } : {}),
      queuedAt: this.queuedAt,
      startedAt: this.startedAt,
      firstTokenAt: this.firstTokenAt,
      endedAt,
      durationMs: r ? r.ms : null,
      apiMs: r?.apiMs ?? null,
      costUsd: r ? r.costUsd : null,
      tokens: r?.tokens ?? null,
      numTurns: r ? r.turns : null,
      ok: error === null,
      error,
      origin: this.o.origin ?? null,
      via: viaOf(this.o.via),
      from: fromOf(this.o.from),
      login: this.o.login ?? null,
    };
    writeRow(row);
    return row;
  }
}

function writeRow(row: object) {
  try {
    appendFileSync(proofLog(), JSON.stringify(row) + "\n");
  } catch {}
}

/** a turn's end row in the log */
export const isEndRow = (r: unknown): r is TimingRow => Boolean(r && typeof r === "object" && (r as { kind?: unknown }).kind === "end");

/** every row of the log, oldest first (start rows and end rows) */
function allRows(): Record<string, unknown>[] {
  if (!existsSync(proofLog())) return [];
  const out: Record<string, unknown>[] = [];
  for (const l of readFileSync(proofLog(), "utf8").split("\n")) {
    if (!l) continue;
    try {
      const r = JSON.parse(l);
      if (r && typeof r === "object") out.push(r);
    } catch {}
  }
  return out;
}

/** Proof rows with their end rows folded in (by trace), oldest first. An end row whose start row is not among them (cut
 *  off, or a turn that failed before it started) is left out: it is no proof of what ran (GET /api/timings has it). */
export function foldEnds(rows: Record<string, unknown>[]): ProofRow[] {
  const byTrace = new Map<string, Record<string, unknown>>();
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    if (isEndRow(r)) {
      const start = byTrace.get(r.trace);
      const { kind: _k, at: _a, ...end } = r;
      if (start) {
        // the start row's own fields stay (its model is what the backend answered with); the end's are added
        for (const [k, v] of Object.entries(end)) if (start[k] === undefined || start[k] === null) start[k] = v;
        byTrace.delete(r.trace);
      }
      continue;
    }
    const row = { ...r };
    if (typeof row.trace === "string") byTrace.set(row.trace, row);
    out.push(row);
  }
  return out as ProofRow[];
}

/** the oracle a folder is: its last part */
export const oracleOf = (dir: string) => basename(dir.replace(/\/+$/, "")) || dir;

const diff = (a: number | null | undefined, b: number | null | undefined) => (typeof a === "number" && typeof b === "number" && a >= b ? a - b : null);

/** what GET /api/timings and `purrbot timings` read */
export type TimingQuery = { since?: number; oracle?: string; limit?: number };

/** the timed turns of the log, newest first: only turns with an end row (#146 came later than most rows) */
export function readTimings(q: TimingQuery = {}): Timing[] {
  const starts = new Map<string, Record<string, unknown>>();
  const out: Timing[] = [];
  const want = q.oracle?.toLowerCase();
  for (const r of allRows()) {
    if (!isEndRow(r)) {
      if (typeof r.trace === "string") starts.set(r.trace, r);
      continue;
    }
    if (q.since && r.endedAt < q.since) continue;
    const s = starts.get(r.trace);
    const oracle = oracleOf(r.asked ?? r.cwd ?? "");
    if (want && !oracle.toLowerCase().includes(want)) continue;
    const begin = r.queuedAt ?? r.startedAt;
    out.push({
      trace: r.trace,
      session: r.session ?? (typeof s?.session === "string" ? s.session : null),
      oracle,
      engine: r.engine,
      model: (typeof s?.model === "string" ? s.model : null) ?? r.model ?? null,
      from: r.from ?? null,
      via: r.via ?? null,
      direct: Boolean(r.direct),
      queuedAt: r.queuedAt ?? null,
      startedAt: r.startedAt,
      firstTokenAt: r.firstTokenAt ?? null,
      endedAt: r.endedAt,
      waitMs: diff(r.startedAt, r.queuedAt),
      wakeMs: diff(r.firstTokenAt, r.startedAt),
      workMs: diff(r.endedAt, r.firstTokenAt),
      totalMs: r.endedAt - begin,
      apiMs: r.apiMs ?? null,
      costUsd: r.costUsd ?? null,
      tokens: r.tokens ?? null,
      numTurns: r.numTurns ?? null,
      ok: Boolean(r.ok),
      error: r.error ?? null,
    });
  }
  out.reverse();
  return q.limit ? out.slice(0, q.limit) : out;
}

/** p50 / p90 of a list of numbers (nearest rank), null for an empty list */
export type Percentiles = { p50: number | null; p90: number | null };
export function percentiles(xs: (number | null)[]): Percentiles {
  const v = xs.filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  const at = (p: number) => (v.length ? v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))] : null);
  return { p50: at(0.5), p90: at(0.9) };
}

/** one oracle's turns, summed up */
export type TimingStats = { oracle: string; turns: number; failed: number; wait: Percentiles; wake: Percentiles; work: Percentiles; total: Percentiles; costUsd: number };
/** p50 / p90 per oracle of wait, wake, work and total, and what they cost; most turns first */
export function timingStats(turns: Timing[]): TimingStats[] {
  const by = new Map<string, Timing[]>();
  for (const t of turns) by.set(t.oracle, [...(by.get(t.oracle) ?? []), t]);
  return [...by]
    .map(([oracle, ts]) => ({
      oracle,
      turns: ts.length,
      failed: ts.filter((t) => !t.ok).length,
      wait: percentiles(ts.map((t) => t.waitMs)),
      wake: percentiles(ts.map((t) => t.wakeMs)),
      work: percentiles(ts.map((t) => t.workMs)),
      total: percentiles(ts.map((t) => t.totalMs)),
      costUsd: ts.reduce((a, t) => a + (t.costUsd ?? 0), 0),
    }))
    .sort((a, b) => b.turns - a.turns || a.oracle.localeCompare(b.oracle));
}
