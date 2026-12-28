// Answering a menu: what is sent is what was chosen, and when that cannot be seen on the screen, nothing is sent.
import { describe, expect, test } from "bun:test";
import { answerAsk, AskRefused, picksOf, type AskAnswer } from "../../../server/herdr/ask-answer";
import { parseAsk } from "../../../server/herdr/ask-menu";
import { FakeAsk, type FakeQuestion } from "../../fixtures/fake-ask";

const FRUIT: FakeQuestion = { text: "Which fruits do you like?", options: ["Apple", "Mango", "Durian"], several: true };
const COLOUR: FakeQuestion = { text: "Which colour do you like?", options: ["Red", "Green", "Blue"] };

const answer = async (pane: FakeAsk, a: AskAnswer, pause = 1) => answerAsk(pane, parseAsk(await pane.screen())!, a, pause);
/** the refusal of an answer that must not go through */
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AskRefused ? { status: e.status, message: e.message } : e));

describe("several answers", () => {
  test("ticks what was chosen, and sends it", async () => {
    const pane = new FakeAsk([FRUIT]);
    expect(await answer(pane, { several: [3, 1] })).toEqual([1, 3]);
    expect(pane.answers).toEqual(["Apple, Durian"]);
  });

  test("what was ticked before and is not wanted goes, wherever the cursor stood", async () => {
    for (const cursor of [1, 3, 4, 5]) {
      const pane = new FakeAsk([{ ...FRUIT, ticked: [1, 2], cursor }]);
      await answer(pane, { several: [2, 3] });
      expect(pane.answers).toEqual(["Mango, Durian"]);
    }
  });

  test("words of one's own go into their line, instead of the ones that stood there", async () => {
    const fresh = new FakeAsk([FRUIT]);
    await answer(fresh, { several: [1, 4], text: " Rambutan\nand more " });
    expect(fresh.answers).toEqual(["Apple, Rambutan\nand more"]);
    const typed = new FakeAsk([{ ...FRUIT, own: "an old\nline or two", cursor: 5 }]);
    await answer(typed, { several: [4], text: "Rambutan" });
    expect(typed.answers).toEqual(["Rambutan"]);
  });

  test("words that stand there already: kept when their box is wanted, taken out when it is not", async () => {
    const kept = new FakeAsk([{ ...FRUIT, own: "Rambutan" }]);
    await answer(kept, { several: [2, 4] });
    expect(kept.answers).toEqual(["Mango, Rambutan"]);
    const out = new FakeAsk([{ ...FRUIT, own: "Rambutan" }]);
    await answer(out, { several: [2] });
    expect(out.answers).toEqual(["Mango"]);
  });

  test("one choice alone, from a client that knows no boxes", async () => {
    const pane = new FakeAsk([{ ...FRUIT, ticked: [1] }]);
    expect(await answer(pane, { choose: 2 })).toEqual([2]);
    expect(pane.answers).toEqual(["Mango"]);
  });

  test("only the question that was shown is answered; the next one waits for its own", async () => {
    const pane = new FakeAsk([FRUIT, COLOUR]);
    await answer(pane, { several: [1] });
    expect(pane.answers).toEqual(["Apple"]);
    expect(parseAsk(await pane.screen())!.question.at(-1)).toBe("Which colour do you like?");
  });
});

describe("one answer", () => {
  test("a choice, up or down from the cursor", async () => {
    for (const cursor of [1, 2, 3]) {
      const pane = new FakeAsk([{ ...COLOUR, cursor }]);
      expect(await answer(pane, { choose: 2 })).toEqual([2]);
      expect(pane.answers).toEqual(["Green"]);
    }
  });

  test("words of one's own", async () => {
    const pane = new FakeAsk([COLOUR]);
    await answer(pane, { choose: 4, text: "teal" });
    expect(pane.answers).toEqual(["teal"]);
  });
});

describe("nothing is sent", () => {
  test("when the answer does not fit the menu (400)", async () => {
    const boxes = parseAsk(await new FakeAsk([FRUIT]).screen())!;
    const one = parseAsk(await new FakeAsk([COLOUR]).screen())!;
    const why = (menu: typeof boxes, a: AskAnswer) => {
      try {
        return picksOf(menu, a);
      } catch (e) {
        return (e as AskRefused).status === 400 && (e as AskRefused).message;
      }
    };
    expect(why(boxes, {})).toBe("no choice (none) on this menu");
    expect(why(boxes, { several: [1, 9] })).toBe("no choice 9 on this menu");
    expect(why(boxes, { several: [5] })).toBe("no choice 5 on this menu"); // Submit is no choice
    expect(why(boxes, { choose: 1, several: [1] })).toBe("send choose or several, not both");
    expect(why(boxes, { several: [1, 4] })).toBe("choice 4 takes words: send them as text");
    expect(why(boxes, { several: [1], text: "Rambutan" })).toBe("the words are for choice 4, which was not chosen");
    expect(why(one, { several: [1] })).toBe("this menu takes one answer: send choose");
    expect(why(one, { choose: 1, text: "teal" })).toBe("the words are for choice 4, which was not chosen");
    expect(why(one, { choose: 4 })).toBe("choice 4 takes words: send them as text");
    expect(why({ ...one, options: one.options.slice(0, 2) }, { choose: 1, text: "teal" })).toBe("no choice on this menu takes words");
  });

  test("when another question comes up on the way (409)", async () => {
    for (const a of [{ several: [1, 3] }, { several: [2, 4], text: "Rambutan" }] satisfies AskAnswer[]) {
      const pane = new FakeAsk([FRUIT, COLOUR]);
      pane.onKey = (k) => (k === "Space" && pane.open(1), k !== "Space");
      expect(await refusal(answer(pane, a))).toEqual({ status: 409, message: "the pane asks something else by now: nothing was sent" });
      expect(pane.answers).toEqual([]);
      expect(pane.keys).not.toContain("Enter");
    }
  });

  test("when somebody at the terminal ticks another box meanwhile (409)", async () => {
    const pane = new FakeAsk([FRUIT]);
    let ticked = false;
    pane.onKey = (k) => (k === "Down" && !ticked && (pane.toggle(2), (ticked = true)), true);
    expect(await refusal(answer(pane, { several: [1] }))).toEqual({ status: 409, message: "the pane does not show the answer: nothing was sent" });
    expect(pane.answers).toEqual([]);
  });

  test("whichever key is lost (409): never a neighbour of what was chosen, and never said to be sent", async () => {
    const cases: [FakeQuestion, AskAnswer, string][] = [
      [{ ...FRUIT, ticked: [2] }, { several: [1, 3] }, "Apple, Durian"],
      [{ ...FRUIT, own: "old", cursor: 5 }, { several: [2, 4], text: "Rambutan" }, "Mango, Rambutan"],
      [COLOUR, { choose: 3 }, "Blue"],
      [COLOUR, { choose: 4, text: "teal" }, "teal"],
    ];
    for (const [q, a, right] of cases) {
      const whole = new FakeAsk([q]);
      await answer(whole, a);
      expect(whole.answers).toEqual([right]);
      const pressed = whole.keys.filter((k) => !k.startsWith('"')).length;
      for (let lost = 0; lost < pressed; lost++) {
        const pane = new FakeAsk([q]);
        let i = 0;
        pane.onKey = () => i++ !== lost;
        const no = await refusal(answer(pane, a));
        // a key more than needed may be lost (the line for words of one's own is emptied with some to spare)
        expect({ lost, sent: pane.answers }).toEqual({ lost, sent: no ? [] : [right] });
        if (no) expect(no).toMatchObject({ status: 409 });
      }
    }
  });

  test("when the words push the menu off a small pane (409); they are taken out again", async () => {
    const pane = new FakeAsk([FRUIT]);
    const draw = pane.screen.bind(pane);
    pane.screen = async () => ((await draw()).includes("much too long") ? "  ❯ 4. [✔] ... much too long\n       Submit\n" : draw());
    expect(await refusal(answer(pane, { several: [4], text: "much too long" }))).toEqual({ status: 409, message: "the pane does not show the answer: nothing was sent" });
    expect(pane.answers).toEqual([]);
    expect(parseAsk(await pane.screen())!.options[3]).toMatchObject({ label: "Type something else", on: false });
  });
});

test("a prompt that counts down hears Enter only a moment after the key before it", async () => {
  const pane = new FakeAsk([COLOUR]);
  pane.deaf = 20; // 100 ms and more on the real one, where the pause is 100
  expect(await answer(pane, { choose: 2 }, 10)).toEqual([2]);
  expect(pane.answers).toEqual(["Green"]);
});

test("a pane that draws late gets its time", async () => {
  const pane = new FakeAsk([FRUIT]);
  pane.lag = 3;
  await answer(pane, { several: [1, 2, 4], text: "Rambutan" });
  expect(pane.answers).toEqual(["Apple, Mango, Rambutan"]);
});
