// Claude turns ask for summarized thinking: Claude Code's default display sends thinking blocks with no text, so the
// thinking rows in purrbot and Oracle Chat opened blank (Nat 2026-12-13).
import { expect, test } from "bun:test";
import { cliArgs } from "../../../server/engines/cli-claude";
import { parseArgs, withThinkingSummary } from "../../../server/engines/cli";

test("summarized unless the typed arguments choose a display", () => {
  expect(withThinkingSummary({})).toEqual({ "thinking-display": "summarized" });
  expect(withThinkingSummary({ tools: "Read" })).toEqual({ "thinking-display": "summarized", tools: "Read" });
  expect(withThinkingSummary(parseArgs("--thinking-display omitted").extraArgs)).toEqual({ "thinking-display": "omitted" });
});

test("it reaches the claude command line of the cli engine", () => {
  const a = cliArgs({ permissionMode: "bypassPermissions", extraArgs: withThinkingSummary({}), env: {} } as never);
  expect(a.join(" ")).toContain("--thinking-display summarized");
});
