// The checks behind Oracle Chat's health card (Paper S41): each one from the line it was decided on
import { describe, expect, test } from "bun:test";
import { checkHealth, readTail, screenTail, windowOf, worstOf } from "../server/sessions/health";

const answer = (at: string, model = "claude-opus-5-5", u = { input_tokens: 12, cache_read_input_tokens: 301_880, cache_creation_input_tokens: 2_506 }) =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { model, usage: u, content: [{ type: "text", text: "ok" }] } });
const apiError = (at: string, error: string, text: string) =>
  JSON.stringify({ type: "assistant", timestamp: at, isApiErrorMessage: true, error, message: { model: "<synthetic>", content: [{ type: "text", text }] } });
const user = (at: string) => JSON.stringify({ type: "user", timestamp: at, message: { content: "??" } });
const base = { mtimeMs: null, now: Date.parse("2026-12-13T12:00:00Z"), agent: null, screen: null };
const get = (cs: ReturnType<typeof checkHealth>, key: string) => cs.find((c) => c.key === key);

describe("health", () => {
  test("a 5-hour limit after the last answer is bad, with the line and its time as proof", () => {
    const t = [answer("2026-12-13T11:47:31Z"), user("2026-12-13T11:52:00Z"), apiError("2026-12-13T11:52:07Z", "rate_limit", "You've hit your 5-hour limit · resets 7pm (Asia/Bangkok)")].join("\n");
    const cs = checkHealth({ ...base, transcript: t });
    const q = get(cs, "quota")!;
    expect(q.level).toBe("bad");
    expect(q.vars).toEqual({ kind: "5-hour", resets: "7pm (Asia/Bangkok)" });
    expect(q.proof).toBe(`error: rate_limit · "You've hit your 5-hour limit · resets 7pm (Asia/Bangkok)"`);
    expect(q.at).toBe("2026-12-13T11:52:07Z");
    expect(get(cs, "login")!.level).toBe("ok");
    expect(worstOf(cs)).toBe("bad");
  });

  test("an error before a later real answer is over", () => {
    const t = [apiError("2026-12-13T10:00:00Z", "rate_limit", "You've hit your weekly limit · resets 7am (Asia/Bangkok)"), answer("2026-12-13T11:00:00Z")].join("\n");
    expect(get(checkHealth({ ...base, transcript: t }), "quota")!.level).toBe("ok");
  });

  test("not logged in, from the transcript or from the pane's screen", () => {
    const t = apiError("2026-12-13T11:00:00Z", "authentication_failed", "Not logged in · Please run /login");
    expect(get(checkHealth({ ...base, transcript: t }), "login")!.level).toBe("bad");
    const s = checkHealth({ ...base, transcript: null, screen: "⏺ hi\n  ⎿  Not logged in · Please run /login\n" });
    expect(get(s, "login")).toMatchObject({ level: "bad", from: "screen", proof: "⎿  Not logged in · Please run /login" });
  });

  test("a model or request the API refuses is its own check", () => {
    const t = apiError("2026-12-13T11:00:00Z", "model_not_found", "There's an issue with the selected model (claude-sonnet).");
    expect(get(checkHealth({ ...base, transcript: t }), "model")).toMatchObject({ level: "bad", vars: { error: "model_not_found" } });
  });

  test("context: share of the window, proof is the usage sum", () => {
    const c = get(checkHealth({ ...base, transcript: answer("2026-12-13T11:00:00Z") }), "context")!;
    expect(c).toMatchObject({ level: "ok", text: "30% (304k of 1000k)" });
    expect(c.proof).toBe("usage: input 12 + cache read 301880 + cache write 2506 = 304398 / 1000000");
    expect(windowOf("claude-haiku-4-5", 50_000)).toBe(200_000);
  });

  test("a pane at a menu is bad; an idle pane says no menu", () => {
    const menu = "──────────────────────────────\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n Esc to cancel\n";
    const agent = { pane: "wTF:p1", hsession: "laris-co", status: "blocked" };
    expect(get(checkHealth({ ...base, transcript: null, agent, screen: menu }), "menu")).toMatchObject({ level: "bad", proof: "herdr wTF:p1 agent_status: blocked · 2 choices" });
    expect(get(checkHealth({ ...base, transcript: null, agent: { ...agent, status: "idle" }, screen: "❯ \n" }), "menu")!.level).toBe("ok");
  });

  test("working with no new transcript line for 5 min is stalled", () => {
    const agent = { pane: "wTF:p1", hsession: "laris-co", status: "working" };
    const cs = checkHealth({ ...base, transcript: null, agent, screen: "", mtimeMs: base.now - 6 * 60_000 });
    expect(get(cs, "stalled")).toMatchObject({ level: "bad", vars: { min: "6" } });
  });

  test("auto-update failed is a warning; readTail and screenTail", () => {
    const cs = checkHealth({ ...base, transcript: null, screen: "  304398 tokens · current: 2.1.346 · ✘ Auto-update failed · Run claude doctor\n" });
    expect(get(cs, "update")).toMatchObject({ level: "warn", proof: "✘ Auto-update failed · Run claude doctor" });
    expect(readTail("not json\n" + answer("x")).answer?.timestamp).toBe("x");
    expect(screenTail("a\nb\nc\n\n\n", 2)).toEqual(["b", "c"]);
  });
});
