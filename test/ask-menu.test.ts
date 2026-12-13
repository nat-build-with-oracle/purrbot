import { expect, test } from "bun:test";
import { keysFor, parseAsk } from "../server/herdr/ask-menu";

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
  expect(m.cursor).toBe(1);
  expect(keysFor(m, 2)).toEqual(["Down", "Enter"]);
  expect(keysFor(m, 1)).toEqual(["Enter"]);
});

test("a permission prompt, cursor elsewhere; a screen with no menu is null", () => {
  const m = parseAsk(` Bash command\n   rm -r build\n Do you want to proceed?\n   1. Yes\n ❯ 2. Yes, and don't ask again for rm commands\n   3. No, and tell Claude what to do differently (esc)\n`)!;
  expect(m.question).toEqual(["Bash command", "rm -r build", "Do you want to proceed?"]);
  expect(m.options.map((o) => o.n)).toEqual([1, 2, 3]);
  expect(m.cursor).toBe(2);
  expect(keysFor(m, 1)).toEqual(["Up", "Enter"]);
  expect(parseAsk("● 1. a numbered answer\n  just text")).toBeNull();
  expect(parseAsk("> type here\n")).toBeNull();
});
