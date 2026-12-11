import { describe, expect, test } from "bun:test";
import { modelName, paneFacts, paneTone } from "../../../web/src/chat/statusFacts";

// a herdr pane's bottom lines on m5, 2026-12-07 (Nat's statusline, then Claude Code's footer)
const m5 = [
  "  📁 nat-build-with-oracle/purrbot/wt/ux-polish-purrbot-7dec-mon2026 🔐t3 · 19:47  ux/polish@1912960 🌳",
  "  🖥 m5/beta · herdr:laris-co wQR:p1 · 🔮v26.12.1",
  "  📡 0b380ec3 → 72241697 ⛓9 (counted) • Opus 5.5 🧠max • @1912960",
  "  🟡 ctx 62% 250k/1000k  ·  🟢 30% 4d11h 0.8x",
  "  ── wt ── ux/polish",
  "  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc to interrupt · 1 feedback draft",
];

describe("status line facts", () => {
  test("reads model, effort, context, plan usage, branch and mode from a pane", () => {
    expect(paneFacts(m5)).toEqual({
      model: "Opus 5.5",
      effort: "max",
      ctxPct: 62,
      ctxText: "250k of 1000k",
      limitPct: 30,
      limitReset: "4d11h",
      branch: "ux/polish",
      mode: "bypass permissions",
    });
  });

  test("a plain Claude Code footer gives what it has, and nothing made up", () => {
    expect(paneFacts(["? for shortcuts", "Context left until auto-compact: 12%"])).toEqual({ ctxPct: 88 });
    expect(paneFacts(["  > ", "  ⏵⏵ accept edits on (shift+tab to cycle)"])).toEqual({ mode: "accept edits" });
    expect(paneFacts([])).toEqual({});
  });

  test("model ids read as names; herdr states as page states", () => {
    expect(modelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelName("claude-sonnet-5-5-20261001")).toBe("Sonnet 5.5");
    expect(modelName("claude-fable-5-2")).toBe("Fable 5.2");
    expect(modelName("gpt-x")).toBe("gpt-x");
    expect(modelName(null)).toBeUndefined();
    expect([paneTone("blocked"), paneTone("working"), paneTone("idle"), paneTone("done")]).toEqual(["need", "work", "idle", "idle"]);
  });
});
