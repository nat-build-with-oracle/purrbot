// #146: every hop of one message, stamped. A TurnClock watches a turn's TurnEvents and appends its end row to the proof
// log; readProofs folds it into the start row by trace; readTimings answers wait / wake / work / cost per turn. The proof
// log is in a temp data folder: this machine's log is never read or written.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dataDir } from "../../../server/core/datadir";
import { logProof, readProofs, sessionsStartedFor } from "../../../server/sessions/proof";
import { percentiles, readTimings, timingStats, tokensOf, traceOf, TurnClock } from "../../../server/sessions/timings";

const tmp = mkdtempSync(join(tmpdir(), "purr-timings-"));
let was: string | undefined;
const log = () => dataDir("proof-log.jsonl");
const rows = () =>
  readFileSync(log(), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
const SID = "11111111-2222-3333-4444-555555555555";
const proofOf = (session: string, cwd: string, trace: string) =>
  logProof({ engine: "cli", engineName: "claude -p", process: null, viaP: true, sdkStdio: null, dest: "api.anthropic.com", creds: [], model: "fake", claudeCode: "9", provider: null, keyRef: null, session, cwd, trace });

beforeAll(() => {
  was = process.env.PURRBOT_DATA_DIR;
  process.env.PURRBOT_DATA_DIR = join(tmp, "data");
});
beforeEach(() => {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(log(), "");
});
afterAll(() => {
  if (was === undefined) delete process.env.PURRBOT_DATA_DIR;
  else process.env.PURRBOT_DATA_DIR = was;
  rmSync(tmp, { recursive: true, force: true });
});

test("a trace: the caller's when it has the shape, else a new one", () => {
  expect(traceOf("oc-20261216-ab12")).toBe("oc-20261216-ab12");
  expect(traceOf("has space")).toMatch(/^t-[0-9a-f-]{36}$/);
  expect(traceOf("x".repeat(65))).toMatch(/^t-/);
  expect(traceOf(undefined)).toMatch(/^t-/);
});

test("tokens: Claude's, ACP's, omp's and Codex's usage all read; none named is null", () => {
  expect(tokensOf({ input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 })).toEqual({ in: 1, out: 2, cacheRead: 3, cacheWrite: 4 });
  expect(tokensOf({ inputTokens: 5, outputTokens: 6, cachedReadTokens: 7 })).toEqual({ in: 5, out: 6, cacheRead: 7, cacheWrite: 0 });
  expect(tokensOf({ input: 8, output: 9, cacheRead: 1, cacheWrite: 2, cost: { total: 1 } })).toEqual({ in: 8, out: 9, cacheRead: 1, cacheWrite: 2 });
  expect(tokensOf({ input_tokens: 10, cached_input_tokens: 4, output_tokens: 5 })).toEqual({ in: 10, out: 5, cacheRead: 4, cacheWrite: 0 });
  expect(tokensOf({})).toBeNull();
  expect(tokensOf(undefined)).toBeNull();
});

test("a turn's clock: start, first output, result; the end row has every stamp, cost and tokens, names only", async () => {
  const t0 = Date.now() - 5000;
  const c = new TurnClock({ trace: "oc-1", engine: "cli", cwd: "/x/lisa-oracle", queuedAt: t0 - 2000, from: "iss", via: "oracle-chat", origin: "agent", login: "local", at: t0 });
  c.see({ type: "init", sessionId: SID, model: "fake", cwd: "/x/lisa-oracle", claudeCode: "9" });
  proofOf(SID, "/x/lisa-oracle", c.trace);
  await Bun.sleep(5);
  c.see({ type: "delta", text: "the secret answer" });
  c.see({ type: "result", subtype: "success", isError: false, sessionId: SID, ms: 900, turns: 2, costUsd: 0.5, apiMs: 700, tokens: { in: 1, out: 2, cacheRead: 3, cacheWrite: 4 } });
  const row = c.end()!;
  expect(c.end()).toBeNull(); // once
  expect(row).toMatchObject({ kind: "end", trace: "oc-1", session: SID, engine: "cli", queuedAt: t0 - 2000, startedAt: t0, durationMs: 900, apiMs: 700, costUsd: 0.5, numTurns: 2, ok: true, error: null, from: "iss", via: "oracle-chat", origin: "agent", login: "local" });
  expect(row.firstTokenAt).toBeGreaterThan(t0);
  expect(row.endedAt).toBeGreaterThanOrEqual(row.firstTokenAt!);
  // never the words of the turn
  expect(readFileSync(log(), "utf8")).not.toContain("secret answer");

  const [t] = readTimings();
  expect(t).toMatchObject({ trace: "oc-1", oracle: "lisa-oracle", model: "fake", waitMs: 2000, from: "iss", costUsd: 0.5, ok: true });
  expect(t.wakeMs).toBe(row.firstTokenAt! - t0);
  expect(t.workMs).toBe(row.endedAt - row.firstTokenAt!);
  expect(t.totalMs).toBe(row.endedAt - (t0 - 2000));

  // the proof page reads one row per turn: the end folded into its start
  const proofs = readProofs();
  expect(proofs).toHaveLength(1);
  expect(proofs[0]).toMatchObject({ engine: "cli", session: SID, trace: "oc-1", ok: true, costUsd: 0.5, endedAt: row.endedAt });
  // and an end row does not change where a session was started (#68)
  expect(sessionsStartedFor("/x/lisa-oracle")).toEqual([]);
});

test("failures are kinds: the result's subtype, stopped, exception, no result", () => {
  const run = (end: Parameters<TurnClock["end"]>[0], subtype?: string) => {
    const c = new TurnClock({ engine: "pool", cwd: "/x/a" });
    if (subtype) c.see({ type: "result", subtype, isError: subtype !== "success", sessionId: SID, ms: 1, turns: 1, costUsd: 0 });
    return c.end(end)!;
  };
  expect(run({}, "error_api")).toMatchObject({ ok: false, error: "error_api" });
  expect(run({}, "success")).toMatchObject({ ok: true, error: null });
  expect(run({ stopped: true }, "success")).toMatchObject({ ok: false, error: "stopped" });
  expect(run({ failed: true })).toMatchObject({ ok: false, error: "exception" });
  expect(run({})).toMatchObject({ ok: false, error: "no-result", firstTokenAt: null, durationMs: null });
  // a bad sender or via is not written; a queue time in the future is not one
  const c = new TurnClock({ engine: "cli", cwd: "/x/a", from: "a b; rm", via: "BAD VIA", queuedAt: Date.now() + 60_000 });
  expect(c.end()).toMatchObject({ from: null, via: null, queuedAt: null });
});

test("p50 / p90 per oracle, filters by oracle and since", () => {
  expect(percentiles([])).toEqual({ p50: null, p90: null });
  expect(percentiles([5, 1, 3, null, 2, 4])).toEqual({ p50: 3, p90: 5 });
  for (const [cwd, n] of [["/x/lisa-oracle", 3], ["/x/pim-oracle", 1]] as const)
    for (let i = 0; i < n; i++) {
      const c = new TurnClock({ engine: "cli", cwd, at: Date.now() - 1000 });
      c.see({ type: "init", sessionId: SID, model: "m", cwd, claudeCode: "" });
      c.see({ type: "phase", phase: "writing" });
      c.see({ type: "result", subtype: i === 2 ? "error_api" : "success", isError: i === 2, sessionId: SID, ms: 1, turns: 1, costUsd: 0.25 });
      c.end();
    }
  const all = readTimings();
  expect(all).toHaveLength(4);
  expect(readTimings({ oracle: "LISA" })).toHaveLength(3);
  expect(readTimings({ since: Date.now() + 1000 })).toHaveLength(0);
  const stats = timingStats(all);
  expect(stats.map((s) => [s.oracle, s.turns, s.failed])).toEqual([["lisa-oracle", 3, 1], ["pim-oracle", 1, 0]]);
  expect(stats[0].costUsd).toBeCloseTo(0.75);
  expect(stats[0].wait).toEqual({ p50: null, p90: null }); // nobody queued these
  expect(stats[0].wake.p50).toBeGreaterThanOrEqual(1000);
});

test("a direct turn writes its own start row, marked direct", () => {
  const c = new TurnClock({ engine: "claude", engineName: "Claude Code (claude -p)", cwd: "/x/a", direct: true, trace: "d-1" });
  c.see({ type: "init", sessionId: SID, model: "fake-direct", cwd: "/x/a", claudeCode: "" });
  c.end();
  const r = rows();
  expect(r).toHaveLength(2);
  expect(r[0]).toMatchObject({ engine: "claude", session: SID, trace: "d-1", direct: true });
  expect(r[1]).toMatchObject({ kind: "end", trace: "d-1", direct: true, ok: false, error: "no-result" });
  expect(readProofs()).toHaveLength(1);
});
