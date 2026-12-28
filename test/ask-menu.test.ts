// The menu a pane waits at, read off its screen. The files in fixtures/ask-menu are screens of a real Claude Code 2.1.358
// (29 Dec 2026), asked by a stand-in model; "narrow" ones are 58 columns wide.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { askAt, parseAsk, sameAsk, wayTo } from "../server/herdr/ask-menu";

const screen = (name: string) => readFileSync(join(import.meta.dir, "fixtures/ask-menu", `${name}.txt`), "utf8");
const FRUIT = [
  { n: 1, label: "Apple", sub: "crisp", on: true },
  { n: 2, label: "Mango", sub: "sweet", on: false },
  { n: 3, label: "Durian", sub: "strong", on: true },
];

const MODEL_SWITCH = `● Bash(sleep 20; echo done)
  ⎿  Waiting…
────────────────────────────────────────────────────────────────────────
  Ask · Model switch

  │ Opus 5.5's safeguards flagged this session. You may be seeing this for the first time.
  │ Switch to Opus 4.8 and keep going whenever this happens? You can change this later in /config.
  ❯ 1. Switch automatically
       Continue on Opus 4.8 now, and switch without asking from now on
    2. Stay on Opus 5.5
       Stop here without switching, and ask me each time a message is flagged
    3. Type something else

  ↑/↓ to navigate · enter to select · esc to cancel`;

test("the model-switch menu: question, three choices with their grey lines, the cursor on 1", () => {
  const m = parseAsk(MODEL_SWITCH)!;
  expect(m.question[0]).toBe("Ask · Model switch");
  expect(m.question.at(-1)).toContain("Switch to Opus 4.8");
  expect(m.options).toEqual([
    { n: 1, label: "Switch automatically", sub: "Continue on Opus 4.8 now, and switch without asking from now on" },
    { n: 2, label: "Stay on Opus 5.5", sub: "Stop here without switching, and ask me each time a message is flagged" },
    { n: 3, label: "Type something else", text: true },
  ]);
  expect(m).toMatchObject({ cursor: 1 });
  expect(m).not.toHaveProperty("sends");
  expect(m).not.toHaveProperty("left");
  expect(wayTo(m.cursor, 2)).toEqual(["Down"]);
  expect(wayTo(3, 1)).toEqual(["Up", "Up"]);
  expect(wayTo(1, 1)).toEqual([]);
});

test("a permission prompt, cursor elsewhere; a screen with no menu is null", () => {
  const m = parseAsk(` Bash command\n   rm -r build\n Do you want to proceed?\n   1. Yes\n ❯ 2. Yes, and don't ask again for rm commands\n   3. No, and tell Claude what to do differently (esc)\n`)!;
  expect(m.question).toEqual(["Bash command", "rm -r build", "Do you want to proceed?"]);
  expect(m.options.map((o) => o.n)).toEqual([1, 2, 3]);
  expect(m.cursor).toBe(2);
  expect(parseAsk("● 1. a numbered answer\n  just text")).toBeNull();
  expect(parseAsk("> type here\n")).toBeNull();
  // no cursor: nobody can say which way to go
  expect(parseAsk("  1. one\n  2. two\n")).toBeNull();
  // answered, and the prompt is back; choices without numbers are not read
  expect(parseAsk(screen("answered"))).toBeNull();
  expect(parseAsk(screen("trust"))).toBeNull();
});

describe("a question with several answers", () => {
  test("every box says whether it is ticked, and none has its tick in the label; Submit is no choice", () => {
    expect(parseAsk(screen("boxes"))).toEqual({
      question: ["Ask · Fruits", "Which fruits do you like?"],
      options: [...FRUIT, { n: 4, label: "Type something else", text: true, on: false }],
      cursor: 3,
      sends: true,
    });
  });

  test("words of one's own: they are the label of the last box, over several lines in a narrow pane", () => {
    const typed = parseAsk(screen("boxes-own-words"))!;
    expect(typed.options).toEqual([...FRUIT, { n: 4, label: "Rambutan ครับ", text: true, on: true }]);
    expect(typed.cursor).toBe(4);
    const narrow = parseAsk(screen("boxes-narrow"))!;
    expect(narrow.options[3]).toEqual({ n: 4, label: "words of my own that are much longer than this narrow pane is wide, so that they break", text: true, on: true });
    expect(narrow.options[1]).toEqual({ n: 2, label: "1. a label that begins with a number", sub: "[x] a description that looks like a box", on: false });
    // a box that is called Submit is a box
    expect(narrow.options[2]).toEqual({ n: 3, label: "Submit", sub: "a choice that is called Submit", on: false });
    expect(narrow.sends).toBe(true);
  });

  test("the cursor on Submit is one line further than the last box", () => {
    const m = parseAsk(screen("boxes-on-submit"))!;
    expect(m.cursor).toBe(5);
    expect(m.options).toHaveLength(4);
    expect(wayTo(m.cursor, 1)).toEqual(["Up", "Up", "Up", "Up"]);
  });

  test("numbers and keys in the words of the question are words", () => {
    const m = parseAsk(screen("boxes-odd-words"))!;
    expect(m.question).toEqual(["Ask · Plans", "Two plans:", "1. the short one", "2. the long one"]);
    expect(m.options).toEqual([
      { n: 1, label: "1. short", sub: "2. a line that looks like a choice", on: false },
      { n: 2, label: "2. long", sub: "esc to cancel, they say", on: false },
      { n: 3, label: "None", on: false },
      { n: 4, label: "Type something else", text: true, on: false },
    ]);
    const one = parseAsk(screen("one-answer-odd-words"))!;
    expect(one.question.at(-1)).toBe("Which do you want to confirm?");
    expect(one.options.map((o) => o.label)).toEqual(["1. short", "2. long", "None", "Type something else"]);
    expect(one).not.toHaveProperty("sends");
    expect(parseAsk(screen("one-answer-number-question"))).toMatchObject({ question: ["Ask · Which", "1. or 2.?"], options: [{ label: "One" }, { label: "Two" }, { text: true }] });
  });

  test("one of several questions: Next sends it, and a tick behind its name does not make it another question", () => {
    const text = screen("one-of-several-questions");
    const m = parseAsk(text)!;
    expect(m.question).toEqual(["Ask  Fruits   Colour   Submit", "Which fruits do you like?"]);
    expect(m.sends).toBe(true);
    const before = parseAsk(text.replace("Fruits ✔", "Fruits").replace("[✔]", "[ ]"))!;
    expect(before.options[0]!.on).toBe(false);
    expect(before.question).toEqual(m.question);
    expect(sameAsk(before, m)).toBe(true);
    // the page before all of it is sent is a plain menu
    expect(parseAsk(screen("review"))).toEqual({ question: ["Ask  Fruits   Colour   Submit", "Fruits:  Apple", "Colour:  Green"], options: [{ n: 1, label: "Submit answers" }, { n: 2, label: "Cancel" }], cursor: 1 });
    expect(parseAsk(screen("review-nothing"))!.question).toEqual(["Ask · Fruits", "Fruits:  Not answered"]);
  });

  test("a label with something like a box in a question with one answer stays as it is", () => {
    const m = parseAsk("────────────────────────\n  Which is done?\n  ❯ 1. [x] this\n       the first\n    2. [ ] that\n       the second\n    3. Type something else\n\n  ↑/↓ to navigate · enter to select · esc to cancel")!;
    expect(m.options).toEqual([{ n: 1, label: "[x] this", sub: "the first" }, { n: 2, label: "[ ] that", sub: "the second" }, { n: 3, label: "Type something else", text: true }]);
    expect(m).not.toHaveProperty("sends");
  });
});

describe("a prompt that counts down", () => {
  test("the clock is told apart, so it stays the same question every second and on every width", () => {
    const wide = parseAsk(screen("countdown"))!;
    expect(wide.left).toBe(119);
    expect(wide.question.join("\n")).not.toContain("⚠");
    expect(wide.question.at(-1)).toBe("Do you want to proceed?");
    const later = parseAsk(screen("countdown").replace(" 1:59,", " 0:07,"))!;
    expect(later.left).toBe(7);
    expect(later.question).toEqual(wide.question);
    const narrow = parseAsk(screen("countdown-narrow"))!;
    expect(narrow.left).toBe(119);
    expect(sameAsk(wide, narrow)).toBe(true);
  });

  test("a clock in words we do not know loses its time only; a command's own text is not touched", () => {
    const say = (above: string) => parseAsk(`────────────────────────\n${above}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel`)!;
    expect(say(" ⚠ This closes by itself in 1:52").question).toEqual(["⚠ This closes by itself in …", "Do you want to proceed?"]);
    expect(say(" │ echo '⚠ Claude Code will automatically block this request in 1:52'")).toMatchObject({ question: ["echo '⚠ Claude Code will automatically block this request in 1:52'", "Do you want to proceed?"] });
    expect(say(" ⚠ This closes by itself in 1:52")).not.toHaveProperty("left");
  });
});

test("a numbered list in a command is no choice", () => {
  const m = parseAsk(screen("permission"))!;
  expect(m.question).toEqual(["Bash command", "Write a numbered list", "cat > list.txt <<'EOF'", "1. one", "2. two", "EOF", "Do you want to proceed?"]);
  expect(m.options.map((o) => o.label)).toEqual(["Yes", "Yes, and always allow access to /private/tmp/purr-ask/home from this project", "Yes, and switch to auto mode · auto mode handles these prompts for you", "No"]);
});

test("whatever herdr calls the pane: its keys must stand under a menu, unless herdr says blocked", () => {
  for (const name of ["boxes", "boxes-own-words", "boxes-on-submit", "boxes-narrow", "one-answer-own-line", "one-of-several-questions", "review", "countdown-narrow", "permission"])
    for (const status of ["done", "idle", "unknown", "blocked"]) expect(askAt(status, screen(name))).toEqual(parseAsk(screen(name)));
  const list = "  ❯ 1. one\n    2. two\n";
  expect(askAt("blocked", list)).not.toBeNull();
  expect(askAt("idle", list)).toBeNull();
});
