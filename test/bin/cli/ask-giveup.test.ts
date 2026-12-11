// `purrbot ask` when a turn runs out of API retries (#49): the real CLI (bin/purrbot.ts) as a subprocess against a
// fake purrbot on a free port, with a throwaway HOME that holds the turn's transcript. Nothing here talks to this
// machine's server or reads its transcripts. Run with `bun test bin/cli`.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "..", "..", "bin", "purrbot.ts");
const SESSION = "0e4f1e2d-3c4b-4a5b-8c9d-0e1f2a3b4c5d";
const ASKED = "say OK only";
// Claude Code's own error line, and the note it writes to the transcript for each failed request it then retries
const ERROR_LINE = "API Error: Request rejected (429) · [1302][Rate limit reached for requests][fake-request-id]";
const apiError = (n: number, cwd: string) => ({
  type: "system",
  subtype: "api_error",
  level: "error",
  retryAttempt: n,
  maxRetries: 10,
  retryInMs: 516 * n,
  error: { message: `429 {"type":"error","error":{"type":"rate_limit_error","code":"1302","message":"[1302][Rate limit reached for requests][fake-request-id]"}}`, status: 429 },
  cwd,
  sessionId: SESSION,
  uuid: `e-${n}`,
});
const retried = (cwd: string, n = 10) => Array.from({ length: n }, (_, i) => apiError(i + 1, cwd));
const prompt = (cwd: string, text = ASKED) => ({ type: "user", uuid: "u-1", cwd, sessionId: SESSION, promptSource: "sdk", message: { role: "user", content: text } });
const toolResult = (cwd: string) => ({
  type: "user",
  uuid: "u-2",
  cwd,
  sessionId: SESSION,
  toolUseResult: "listed",
  message: { role: "user", content: [{ tool_use_id: "t-1", type: "tool_result", content: "listed" }] },
});
const said = (cwd: string, text: string, extra: Record<string, unknown> = {}) => ({
  type: "assistant",
  uuid: "a-1",
  cwd,
  sessionId: SESSION,
  message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text }], stop_reason: "stop_sequence" },
  ...extra,
});
const thought = (cwd: string) => ({ type: "assistant", uuid: "a-0", cwd, sessionId: SESSION, message: { role: "assistant", model: "<synthetic>", content: [{ type: "thinking", thinking: "one moment" }] } });
const gaveUp = (cwd: string) => said(cwd, ERROR_LINE, { isApiErrorMessage: true, error: "rate_limit", apiErrorStatus: 429, apiErrorType: "rate_limit_error" });
// the lines Claude Code writes that are no message
const noise = [{ type: "api-request-route" }, { type: "attachment", attachment: { type: "diagnostics" } }, { type: "api-request-blob", blob: "x".repeat(5000) }, { type: "cost-state" }];
// what the server streams: init, the reply, the result (a give-up is subtype "success" with isError, never another subtype)
const init = (cwd: string) => ({ type: "init", sessionId: SESSION, model: "test-model", cwd, claudeCode: "0.0.0" });
const errorEvent = { type: "assistant", blocks: [{ type: "text", text: ERROR_LINE }] };
const result = (over: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", isError: false, sessionId: SESSION, ms: 1846, turns: 1, costUsd: 0, denied: [], ...over });

let home = "";
// the transcript of the session, where Claude Code keeps it: ~/.claude/projects/<its folder, with every character but
// letters and digits written as a dash>/<session>.jsonl
function transcript(cwd: string, lines: unknown[]) {
  const dir = join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${SESSION}.jsonl`), lines.map((l) => JSON.stringify(l) + "\n").join(""));
}
// `purrbot ask <cwd> "say OK only" ...args` against a fake purrbot that streams these events. The CLI gets its own
// HOME (so the transcript it reads is the one above), its own config and data folders, and no address but the fake's
async function ask(cwd: string, events: unknown[], args: string[] = [], message: string[] = [ASKED]) {
  const server = Bun.serve({
    hostname: "localhost",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      await req.text().catch(() => "");
      if (path === "/api/turn") return new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), { headers: { "content-type": "application/x-ndjson" } });
      if (path === "/api/proof") return Response.json([]);
      return Response.json({ error: "not found" }, { status: 404 });
    },
  });
  try {
    const p = Bun.spawn([process.execPath, CLI, "ask", cwd, ...message, ...args], {
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, NO_COLOR: "1", PURRBOT_URL: server.url!.href, PURRBOT_DATA_DIR: join(home, "data"), PURRBOT_CLI_CONFIG: join(home, "cli.json") },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 30_000,
    });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { code, out, err };
  } finally {
    server.stop(true);
  }
}
// the same with --json: the one object ask prints when the turn ends
async function askJson(cwd: string, events: unknown[], message: string[] = [ASKED]) {
  const r = await ask(cwd, events, ["--json"], message);
  return { code: r.code, err: r.err, json: JSON.parse(r.out) as Record<string, any> };
}

describe("ask: a turn that gives up on API errors (#49)", () => {
  afterEach(() => {
    if (home) rmSync(home, { recursive: true, force: true });
    home = "";
  });
  const fresh = () => {
    home = mkdtempSync(join(tmpdir(), "purr-ask-"));
    const cwd = join(home, "work");
    mkdirSync(cwd);
    return cwd;
  };

  test("a turn that ran out of retries is no success: exit 3, --json ok false", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), ...noise, ...retried(cwd), toolResult(cwd), gaveUp(cwd), ...noise]);
    const r = await askJson(cwd, [init(cwd), errorEvent, result({ isError: true })]);
    expect(r.code).toBe(3);
    expect(r.err).toBe(""); // --json is quiet: the object carries it all
    expect(r.json.ok).toBe(false);
    expect(r.json.subtype).toBe("error_api");
    expect(r.json.retries).toBe(10);
    expect(r.json.lastError).toBe("429 1302");
    expect(r.json.reply).toBe(ERROR_LINE);
    expect(r.json.error).toBe("the model API gave up after 10 retries (429 1302): the reply is Claude Code's error line, not an answer");
    expect(r.json.session).toBe(SESSION);
  });

  test("the same turn in text mode: the error line is printed as the reply, and stderr says the turn gave up", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), ...retried(cwd), gaveUp(cwd)]);
    const r = await ask(cwd, [init(cwd), errorEvent, result({ isError: true })]);
    expect(r.code).toBe(3);
    expect(r.out).toBe(ERROR_LINE);
    expect(r.err).toContain("· error_api · 1 turns");
    expect(r.err).toContain("10 retries (last 429 1302)");
    expect(r.err).toContain("the model API gave up after 10 retries (429 1302): the reply is Claude Code's error line, not an answer · exit 3");
    expect(r.err).not.toContain("· success ·");
  });

  test("--trace and --ndjson end with exit 3 too", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), ...retried(cwd), gaveUp(cwd)]);
    const events = [init(cwd), errorEvent, result({ isError: true })];
    const trace = await ask(cwd, events, ["--trace"]);
    expect(trace.code).toBe(3);
    expect(trace.err).toContain("result success · 1 turns · 1846 ms");
    expect(trace.err).toContain("gave up · 10 retries (last 429 1302)");
    const ndjson = await ask(cwd, events, ["--ndjson"]);
    expect(ndjson.code).toBe(3);
    expect(ndjson.out.trim().split("\n").map((l) => JSON.parse(l))).toEqual(events);
    expect(ndjson.err).toContain("gave up after 10 retries (429 1302)");
  });

  test("a turn that retried and then answered is a success: exit 0, with the retry count shown", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), ...retried(cwd), thought(cwd), ...noise, said(cwd, "OK"), ...noise]);
    const events = [init(cwd), { type: "delta", text: "OK" }, result()];
    const j = await askJson(cwd, events);
    expect(j.code).toBe(0);
    expect(j.json.ok).toBe(true);
    expect(j.json.subtype).toBe("success");
    expect(j.json.reply).toBe("OK");
    expect(j.json.retries).toBe(10);
    expect(j.json.lastError).toBe("429 1302");
    expect(j.json.error).toBeUndefined();
    const text = await ask(cwd, events);
    expect(text.code).toBe(0);
    expect(text.out).toBe("OK");
    expect(text.err).toContain("· success · 1 turns");
    expect(text.err).toContain("10 retries (last 429 1302)");
    expect(text.err).not.toContain("gave up");
    const trace = await ask(cwd, events, ["--trace"]);
    expect(trace.code).toBe(0);
    expect(trace.err).toContain("result success · 1 turns · 1846 ms");
    expect(trace.err).toContain("] 10 retries (last 429 1302)");
    expect(trace.err).not.toContain("gave up");
  });

  test("a turn without an API error carries retries 0 and no error", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), toolResult(cwd), said(cwd, "OK"), ...noise]);
    const r = await askJson(cwd, [init(cwd), { type: "delta", text: "OK" }, result()]);
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.retries).toBe(0);
    expect(r.json.lastError).toBeNull();
  });

  test("only this turn counts: an earlier turn of the same session that gave up does not mark this one", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd, "first"), ...retried(cwd, 3), gaveUp(cwd), prompt(cwd, "second"), said(cwd, "OK")]);
    const r = await askJson(cwd, [init(cwd), { type: "delta", text: "OK" }, result()]);
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.subtype).toBe("success");
    expect(r.json.retries).toBe(0);
    expect(r.json.lastError).toBeNull();
  });

  test("a give-up without any retry (a limit, a refused request) is exit 3 too", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), said(cwd, "API Error: 529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}", { isApiErrorMessage: true, apiErrorStatus: 529 })]);
    const r = await askJson(cwd, [init(cwd), result({ isError: true })]);
    expect(r.code).toBe(3);
    expect(r.json.ok).toBe(false);
    expect(r.json.subtype).toBe("error_api");
    expect(r.json.retries).toBe(0);
    expect(r.json.lastError).toBe("529");
    expect(r.json.error).toBe("the model API did not answer (529): the reply is Claude Code's error line, not an answer");
  });

  test("one retry is one retry", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), apiError(1, cwd), gaveUp(cwd)]);
    const r = await ask(cwd, [init(cwd), errorEvent, result({ isError: true })]);
    expect(r.code).toBe(3);
    expect(r.err).toContain("· error_api · 1 turns · 2 s · 1 retry (last 429 1302)");
    expect(r.err).toContain("gave up after 1 retry (429 1302)");
  });

  test("the transcript is read from where Claude Code wrote it: the folder it reports, not a symlinked path to it", async () => {
    fresh();
    const real = join(home, "real");
    mkdirSync(real);
    const asked = join(home, "asked"); // /tmp on macOS is such a link: the folder asked for and the folder run in differ
    symlinkSync(real, asked);
    transcript(real, [prompt(real), ...retried(real), gaveUp(real)]);
    const r = await askJson(asked, [init(real), errorEvent, result({ isError: true })]);
    expect(r.code).toBe(3);
    expect(r.json.ok).toBe(false);
    expect(r.json.subtype).toBe("error_api");
    expect(r.json.retries).toBe(10);
  });

  test("no transcript on this machine (a turn on a peer, another engine): nothing is read, and the verdict is the stream's", async () => {
    const cwd = fresh();
    const r = await askJson(cwd, [init(cwd), { type: "delta", text: "OK" }, result()]);
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.reply).toBe("OK");
    expect("retries" in r.json).toBe(false);
    expect("lastError" in r.json).toBe(false);
  });

  test("exit 1 and exit 2 stay: a turn that failed otherwise, and a usage error", async () => {
    const cwd = fresh();
    transcript(cwd, [prompt(cwd), said(cwd, "still working")]);
    const failed = await askJson(cwd, [init(cwd), result({ subtype: "error_max_turns", isError: true })]);
    expect(failed.code).toBe(1);
    expect(failed.json.ok).toBe(false);
    expect(failed.json.subtype).toBe("error_max_turns");
    const usage = await askJson(cwd, [init(cwd), result()], []);
    expect(usage.code).toBe(2);
    expect(usage.json.ok).toBe(false);
    expect(usage.json.usage).toBe(true);
  });
});
