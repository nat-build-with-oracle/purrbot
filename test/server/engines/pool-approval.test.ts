// approvalHook: canUseTool goes to the SDK only in a permission mode that calls it. In bypassPermissions the SDK
// auto-approves every tool first and warns on every query that still carries the callback (CLAUDE_SDK_CAN_USE_TOOL_SHADOWED).
import { expect, test } from "bun:test";
import { approvalHook } from "../../../server/engines/pool";

test("bypassPermissions: no canUseTool, so no shadowed-callback warning", () => {
  const cb = () => Promise.resolve({ behavior: "allow" as const });
  expect(approvalHook("bypassPermissions", cb)).toEqual({});
  expect("canUseTool" in approvalHook("bypassPermissions", cb)).toBe(false);
});

test("every other mode keeps the callback: approval cards and the approval wait (#80) need it", () => {
  const cb = () => Promise.resolve({ behavior: "allow" as const });
  for (const mode of ["default", "acceptEdits", "plan", undefined]) expect(approvalHook(mode, cb).canUseTool).toBe(cb);
});
