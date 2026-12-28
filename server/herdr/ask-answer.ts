// Answers the menu a pane waits at (ask-menu.ts reads it). Every step is seen on the screen before the next one, and
// the key that decides is pressed only when the pane shows what the person chose: nobody says what they did not choose.
// What the keys do was tried on a real Claude Code 2.1.358: Space ticks a box, and in the line for words of one's own it
// is a space; that box is ticked while words are in it; ctrl+u takes out one line of them as they are wrapped, not all;
// a prompt that counts down does not hear an Enter that comes 100 ms after another key (200 ms is enough).
import { parseAsk, sameAsk, wayTo, type AskMenu } from "./ask-menu";

/** a pane, as far as an answer needs it */
export interface AskPane {
  /** its visible text, ANSI codes removed */
  screen(): Promise<string>;
  press(keys: string[]): Promise<void>;
  type(words: string): Promise<void>;
}
/** what a person chose */
export interface AskAnswer {
  /** one choice. On a question with several answers: this one alone */
  choose?: number;
  /** a question with several answers: all that shall be ticked when it is sent, and no others */
  several?: number[];
  /** words for the choice that takes them */
  text?: string;
}

/** nothing was sent: the answer does not fit the menu (400), or the pane does not show that menu any more (409) */
export class AskRefused extends Error {
  constructor(
    readonly status: 400 | 409,
    message: string,
  ) {
    super(message);
  }
}

/** a pane gets this many looks to draw what a key did */
const LOOKS = 12;
/** so many pauses lie between the last other key and Enter */
const REST = 3;

/** the numbers to pick on this menu, in its order; throws when the answer does not fit it */
export function picksOf(menu: AskMenu, a: AskAnswer): number[] {
  const refuse = (why: string): never => {
    throw new AskRefused(400, why);
  };
  if (a.choose !== undefined && a.several) refuse("send choose or several, not both");
  if (a.several && !menu.sends) refuse("this menu takes one answer: send choose");
  const asked = a.several ?? (a.choose === undefined ? [] : [a.choose]);
  if (!asked.length) refuse("no choice (none) on this menu");
  for (const n of asked) if (!menu.options.some((o) => o.n === n)) refuse(`no choice ${n} on this menu`);
  const own = menu.options.find((o) => o.text);
  const words = Boolean(a.text?.trim());
  if (words && !(own && asked.includes(own.n))) refuse(own ? `the words are for choice ${own.n}, which was not chosen` : "no choice on this menu takes words");
  if (own && asked.includes(own.n) && !words && !own.on) refuse(`choice ${own.n} takes words: send them as text`);
  return menu.options.filter((o) => asked.includes(o.n)).map((o) => o.n);
}

/** the keys that empty the line for words of one's own, wherever the cursor is in them */
function wipe(words: string): string[] {
  const lines = 2 + Math.ceil(words.length / 20) + words.split("\n").length;
  return [...Array(lines).fill("ctrl+k"), ...Array(lines).fill("ctrl+u")];
}

/**
 * Presses the answer into the pane and returns the numbers that were picked. `menu` is what the pane showed a moment ago,
 * `pause` the ms between two looks at it.
 */
export async function answerAsk(pane: AskPane, menu: AskMenu, a: AskAnswer, pause = 100): Promise<number[]> {
  const picks = picksOf(menu, a);
  const words = a.text?.trim();

  /** the menu as it stands, once it is as it should be */
  const seen = async (fits: (m: AskMenu) => boolean): Promise<AskMenu> => {
    for (let i = 0; i < LOOKS; i++) {
      if (i) await Bun.sleep(pause);
      const now = parseAsk(await pane.screen());
      if (now && !sameAsk(menu, now)) throw new AskRefused(409, "the pane asks something else by now: nothing was sent");
      if (now && fits(now)) return now;
    }
    throw new AskRefused(409, "the pane does not show the answer: nothing was sent");
  };
  /** the cursor on line n; the line that sends is one after the last choice */
  const go = async (from: AskMenu, n: number): Promise<AskMenu> => {
    if (from.cursor !== n) await pane.press(wayTo(from.cursor, n));
    return seen((m) => m.cursor === n);
  };
  /** the words into the line the cursor is on. Out again when they do not show: in a small pane they can push the menu off it */
  const say = async (fits: (m: AskMenu) => boolean): Promise<AskMenu> => {
    await pane.type(words!);
    try {
      return await seen(fits);
    } catch (e) {
      await pane.press(wipe(words!));
      throw e;
    }
  };

  const chosen = menu.sends ? await tick() : await pick();
  if (words || menu.cursor !== (menu.sends ? menu.options.length + 1 : picks[0])) await Bun.sleep(REST * pause);
  await seen(chosen);
  await pane.press(["Enter"]);
  // it is sent when the pane does not ask it any more; so nobody who looks next sees a question that has its answer
  for (let i = 0; i < LOOKS; i++) {
    await Bun.sleep(pause);
    const now = parseAsk(await pane.screen());
    if (!now || !sameAsk(menu, now)) return picks;
  }
  throw new AskRefused(409, "the pane still asks the same");

  /** the cursor on the choice, with its words; returns how that looks */
  async function pick(): Promise<(m: AskMenu) => boolean> {
    const n = picks[0]!;
    const said = (m: AskMenu) => !words || m.options[n - 1]!.label !== menu.options[n - 1]!.label;
    await go(menu, n);
    if (words) await say(said);
    return (m) => m.cursor === n && said(m);
  }

  /** the boxes as the person wants them, and the cursor on the line that sends them; returns how that looks */
  async function tick(): Promise<(m: AskMenu) => boolean> {
    const last = menu.options.length; // the line for words of one's own
    const isOn = (m: AskMenu) => Boolean(m.options[last - 1]!.on);
    const right = (m: AskMenu) => m.options.every((o) => o.n === last || o.on === picks.includes(o.n));
    let at = menu;
    const keys: string[] = [];
    let cursor = menu.cursor;
    for (const o of menu.options.slice(0, -1)) {
      if (o.on === picks.includes(o.n)) continue;
      keys.push(...wayTo(cursor, o.n), "Space");
      cursor = o.n;
    }
    if (keys.length) {
      await pane.press(keys);
      at = await seen((m) => m.cursor === cursor && right(m));
    }
    if (words || (isOn(at) && !picks.includes(last))) {
      at = await go(at, last);
      if (isOn(at)) {
        await pane.press(wipe(at.options[last - 1]!.label));
        at = await seen((m) => !isOn(m));
      }
      if (words) at = await say(isOn);
    }
    await go(at, last + 1);
    return (m) => m.cursor === last + 1 && right(m) && isOn(m) === picks.includes(last);
  }
}
