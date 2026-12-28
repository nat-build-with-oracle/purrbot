// A herdr pane whose Claude Code stopped at a menu ("Ask · Model switch", a permission prompt, a question of the model)
// waits for a key press nobody in a chat can give. This reads that menu off the pane's screen, so a client can show it
// as buttons (Oracle Chat, Paper S35), and turns a choice back into the keys the menu expects (ask-answer.ts presses
// them). Wrong here is a wrong key in somebody's terminal, so the rules were read off real screens of Claude Code
// 2.1.358 (test/fixtures/ask-menu), and what does not fit them is no menu.
// oc-next has a Swift copy (native/Sources/OracleCore/Reach/Reading.swift): a rule that changes here changes there.

/** one choice of a pane's menu */
export interface AskOption {
  n: number;
  label: string;
  /** the grey line under it */
  sub?: string;
  /** the choice takes words of one's own: "Type something else", typed after it is picked */
  text?: boolean;
  /** a question with several answers: is its box ticked? All choices of such a question have it, no others do */
  on?: boolean;
}
/** the menu a pane waits at */
export interface AskMenu {
  /** its heading and question, as the pane shows them; the same lines while its clock runs and its boxes are ticked */
  question: string[];
  options: AskOption[];
  /** the option the cursor (❯) is on now; one more than the last: the line that sends the boxes */
  cursor: number;
  /** several answers: a line under the boxes ("Submit", or "Next" when another question follows) sends them */
  sends?: boolean;
  /** seconds until Claude Code answers it with a no by itself */
  left?: number;
}

const OPTION = /^(\s*(?:[❯›>]\s*)?)(\d+)\.\s+(.+)$/;
const BOX = /^\[(.)\]\s+(.+)$/;
/** the first character that is neither a space nor the cursor */
const START = /[^\s❯›>]/;
/** the line under a menu: "↑/↓ to navigate · space to toggle · esc to cancel" (a narrow pane leaves some out) */
const KEYS = /^\s*(?:↑\/↓|←\/→|enter|space|tab|esc|ctrl\+\w) to \w+(?: ·|$)/i;

/** the screen's last menu, or null when it shows none. `screen` is the pane's visible text, ANSI codes removed. */
export function parseAsk(screen: string): AskMenu | null {
  return read(screen)?.menu ?? null;
}

/**
 * The menu a pane waits at, given what herdr calls that pane. herdr (0.9.5) knows a menu by "enter to select": while the
 * cursor is on a box, or on the line for words of one's own, it says "done". Whatever it says that is not "blocked", the
 * keys must stand under the menu, too: then it is no list in somebody's answer.
 */
export function askAt(status: string, screen: string): AskMenu | null {
  const it = read(screen);
  return it && (status === "blocked" || it.keys) ? it.menu : null;
}

function read(screen: string): { menu: AskMenu; keys: boolean } | null {
  const lines = screen.split("\n").map((l) => l.trimEnd());
  // the menu is the block after the last horizontal rule (Claude Code draws one above it)
  const rule = lines.map((l) => /^\s*[─━]{20,}/.test(l)).lastIndexOf(true);
  const block = lines.slice(rule + 1).filter(Boolean);
  // the question may have a line "1. ..." of its own: the choices are the ones that hold the cursor
  for (let first = 0; first < block.length; first++) {
    if (OPTION.exec(block[first]!)?.[2] !== "1") continue;
    const it = choicesAt(block, first);
    if (it) return { menu: { ...questionOf(block.slice(0, first)), ...it.menu }, keys: KEYS.test(block[it.end] ?? "") };
  }
  return null;
}

/** the choices that begin at line `first`, and the line after them; null when there are fewer than two or no cursor */
function choicesAt(block: string[], first: number): { menu: Omit<AskMenu, "question">; end: number } | null {
  const column = OPTION.exec(block[first]!)![1]!.length;
  const rows: { label: string; at: number; box: RegExpExecArray | null; sub: string[] }[] = [];
  let cursor = 0;
  let sends = false;
  let end = first;
  for (; end < block.length; end++) {
    const l = block[end]!;
    const marked = /^\s*[❯›>]/.test(l);
    const m = OPTION.exec(l);
    // every number stands in the same column: a description can begin with "2. ", and stands further in
    if (m && m[1]!.length === column) {
      if (Number(m[2]) !== rows.length + 1) break;
      rows.push({ label: m[3]!, at: l.length - m[3]!.length, box: BOX.exec(m[3]!), sub: [] });
      if (marked) cursor = rows.length;
      continue;
    }
    if (l.search(START) < column) break;
    const last = rows.at(-1)!;
    // the line that sends stands where the boxes begin, under the last one; what belongs to a box stands further in
    if (last.box && l.search(START) === last.at && (block[end + 1] ?? "").search(START) < column) {
      sends = true;
      if (marked) cursor = rows.length + 1;
      end++;
      break;
    }
    last.sub.push(l.trim());
  }
  if (rows.length < 2 || !cursor) return null;
  const boxes = sends && rows.every((r) => r.box);
  const options = rows.map((r, i): AskOption => {
    const label = boxes ? r.box![2]! : r.label;
    const sub = r.sub.join(" ");
    // the last box is always the one for words of one's own, and has no description: once typed, they are its label
    const own = boxes && i === rows.length - 1;
    return {
      n: i + 1,
      label: own && sub ? `${label} ${sub}` : label,
      ...(sub && !own ? { sub } : {}),
      ...(own || /^type something/i.test(label) ? { text: true } : {}),
      ...(boxes ? { on: r.box![1] !== " " } : {}),
    };
  });
  return { menu: { options, cursor, ...(boxes ? { sends } : {}) }, end };
}

/** what stands over the choices, without its frame, its clock and the ticks behind answered questions */
function questionOf(above: string[]): Pick<AskMenu, "question" | "left"> {
  const { lines, left } = withoutClock(above.map((l) => l.trim()));
  const question = lines
    .map((l) => l.replace(/^│\s?/, "").trim())
    // several questions at once: "Ask  Fruits ✔   Colour   Submit"
    .map((l) => (/^Ask {2,}/.test(l) ? l.replace(/ ✔/g, "") : l))
    .filter((l) => l && !/^[─━╌┄┈═▔▁ ]+$/.test(l));
  return { question, ...(left === undefined ? {} : { left }) };
}

/**
 * Some prompts count down: "⚠ Claude Code will automatically block this request in 1:52, to avoid holding up an
 * unattended session". That is another line every second (on several lines in a narrow pane), so with it no answer would
 * ever be for the question that stands there now. Words we do not know stay, without their time. A line behind "│" is
 * a command's or a file's: nothing in it is touched.
 */
function withoutClock(lines: string[]): { lines: string[]; left?: number } {
  const at = lines.map((l) => l.startsWith("⚠")).lastIndexOf(true);
  if (at < 0) return { lines };
  const until = lines.findIndex((l, i) => i > at && l.startsWith("│"));
  const end = until < 0 ? lines.length : until;
  for (let i = at + 1; i <= end; i++) {
    const m = /^⚠ ?Claude Code will automatically \w+ this \w+ in (\d+):(\d\d), to avoid holding up an unattended session\.?$/.exec(lines.slice(at, i).join(" "));
    if (m) return { lines: [...lines.slice(0, at), ...lines.slice(i)], left: Number(m[1]) * 60 + Number(m[2]) };
  }
  return { lines: lines.map((l, i) => (i >= at && i < end ? l.replace(/\b\d+:\d\d\b/g, "…") : l)) };
}

/** the keys that move the cursor from one line of a menu to another */
export function wayTo(from: number, to: number): string[] {
  return Array(Math.abs(to - from)).fill(to > from ? "Down" : "Up");
}

/** does the pane still ask what it asked `before`? Whatever is ticked or typed by now, and wherever its lines break */
export function sameAsk(before: AskMenu, now: AskMenu): boolean {
  const bare = (...s: (string | undefined)[]) => s.join("").replace(/\s/g, "");
  return (
    Boolean(before.sends) === Boolean(now.sends) &&
    bare(...before.question) === bare(...now.question) &&
    before.options.length === now.options.length &&
    before.options.every((o, i) => o.text || bare(o.label, o.sub) === bare(now.options[i]!.label, now.options[i]!.sub))
  );
}
