import { describe, expect, test } from "bun:test";
import { LANG, t, translate } from "../../../web/src/lib/i18n";

describe("t(), Drupal style", () => {
  test("English is the source text itself", () => {
    expect(LANG).toBe("en");
    expect(t("New chat")).toBe("New chat");
  });
  test("@placeholders are filled; unknown ones stay as written", () => {
    expect(t("No session matches “@q”.", { "@q": "cat" })).toBe("No session matches “cat”.");
    expect(t("@n bots", { "@n": 3 })).toBe("3 bots");
    expect(t("Hello @who", {})).toBe("Hello @who");
  });
  test("a missing translation falls back to the source", () => {
    expect(translate("th", "Some text nobody translated")).toBe("Some text nobody translated");
  });
});
