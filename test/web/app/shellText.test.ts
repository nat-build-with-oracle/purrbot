// The app shell, the sidebar and the chat show their words through t() only (i18n.ts), like the menu does (nav.test.ts).
// These read the files of that piece as text, so the common slips fail here: a word typed straight into the markup, a
// title or aria-label attribute written as a literal, a menu item or a picker option, an alert() with its own sentence.
// Not looked at: values that are not words (ids, routes, storage keys, class names), template literals, and the text a
// turn sends to the engine.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..", "..", "web", "src");
const sources = (dir: string) => readdirSync(join(root, dir)).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts")).map((f) => `${dir}/${f}`);
const FILES = [
  ...sources("app"),
  ...sources("sidebar"),
  ...sources("chat"),
  "App.tsx",
  "components/Header.tsx",
  "components/Home.tsx",
  "components/SiteSidebar.tsx",
  "components/CommandPalette.tsx",
  "components/Notifications.tsx",
  "components/SendBar.tsx",
  "components/Chat.tsx",
  "components/ContextMenu.tsx",
  "components/Lightbox.tsx",
];
const read = (f: string) => readFileSync(join(root, f), "utf8");

const WORD = /[A-Za-z]{2,}/;
// shown as they are, on purpose: the wordmark's two halves, a key cap, a unit, a path that is only an example
const AS_IS = new Set(["purr", "bot", "esc", "ms", "~/path/to/project"]);

// each rule: what it caught, its pattern, the text to judge
const RULES: [string, RegExp, (m: RegExpExecArray) => string][] = [
  // a label on its own line, between two tags
  ["text in the markup", /\n[ \t]+([^\n<>{}]*?[A-Za-z]{2,}[^\n<>{}]*?)[ \t]*\n[ \t]*<\/[A-Za-z]/g, (m) => m[1].trim()],
  // text right before a closing tag, as in <kbd>esc</kbd>
  ["text in the markup", /([A-Za-z]{2,}[^\n<>{}]*?)<\/[A-Za-z]/g, (m) => m[1].trim()],
  // an attribute a person reads, written as a literal: title="…", aria-label="…", placeholder="…"
  ["a literal attribute", /\b(aria-label|title|placeholder|ariaLabel|confirm|label|disabledReason)="([^"]*)"/g, (m) => m[2]],
  // a menu item or a picker option: label: "…", note: "…"
  ["a literal property", /\b(label|note|hint|sub|group|confirm|text):\s*"([^"]*)"/g, (m) => m[2]],
  // alert("…") and confirm("…") with a sentence of their own
  ["a literal dialog", /\b(alert|confirm)\(\s*(["'`])/g, () => "alert or confirm, given a literal"],
];

describe("the shell, the sidebar and the chat show their words through t()", () => {
  test("no word of theirs is typed outside t()", () => {
    const misses: string[] = [];
    for (const f of FILES) {
      const code = read(f);
      for (const [what, re, caught] of RULES)
        for (const m of code.matchAll(re)) {
          const text = caught(m);
          if (WORD.test(text) && !AS_IS.has(text)) misses.push(`${f}: ${what}: ${JSON.stringify(text)}`);
        }
    }
    expect(misses).toEqual([]);
  });

  // so the test above cannot pass because it read nothing
  test("every file of the piece is read", () => {
    expect(FILES.length).toBeGreaterThan(40);
    for (const f of ["app/AppRoutes.tsx", "chat/ComposerClassic.tsx", "sidebar/History.tsx", "components/SiteSidebar.tsx", "components/SendBar.tsx"]) expect(FILES).toContain(f);
  });
});
