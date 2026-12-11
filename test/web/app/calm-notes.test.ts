// Calm notifications: only a permission ask toasts, and not for the chat on screen (lib/calm.ts, Nat 2026-12-11)
import { expect, test } from "bun:test";

const g = globalThis as unknown as { location: { hash: string }; document: { visibilityState: string } };
g.location = { hash: "" };
g.document = { visibilityState: "visible" };
const { onScreen } = await import("../../../web/src/lib/calm");

test("only the chat on screen, in a visible tab, counts as on screen", () => {
  g.location.hash = "#/s/aaa";
  expect(onScreen("aaa")).toBe(true);
  expect(onScreen("bbb")).toBe(false);
  g.document.visibilityState = "hidden";
  expect(onScreen("aaa")).toBe(false);
});
