// A herdr pane whose Claude Code stopped at a menu ("Ask · Model switch", a permission prompt, "trust this folder?")
// waits for a key press nobody in a chat can give. This reads that menu off the pane's screen, so a client can show it
// as buttons (Oracle Chat, Paper S35), and turns a choice back into the keys the menu expects.

/** one choice of a pane's menu */
export interface AskOption {
  n: number;
  label: string;
  /** the grey line under it */
  sub?: string;
  /** "Type something else": the choice takes words, typed after it is picked */
  text?: boolean;
}
/** the menu a pane waits at */
export interface AskMenu {
  /** its heading and question, as the pane shows them */
  question: string[];
  options: AskOption[];
  /** the option the cursor (❯) is on now */
  cursor: number;
}

const OPTION = /^\s*(❯|›|>)?\s*(\d+)\.\s+(.+?)\s*$/;
const FOOTER = /(to navigate|enter to select|esc to cancel|to confirm)/i;

/** the screen's last menu, or null when it shows none. `screen` is the pane's visible text, ANSI codes removed. */
export function parseAsk(screen: string): AskMenu | null {
  const lines = screen.split("\n").map((l) => l.replace(/\s+$/, ""));
  // the menu is the block after the last horizontal rule (Claude Code draws one above it)
  const rules = lines.map((l, i) => (/^\s*[─━]{20,}/.test(l) ? i : -1)).filter((i) => i >= 0);
  const block = (rules.length ? lines.slice(rules.at(-1)! + 1) : lines).filter((l) => l.trim());
  const first = block.findIndex((l) => OPTION.test(l));
  if (first < 0) return null;
  const question = block
    .slice(0, first)
    .map((l) => l.replace(/^\s*│\s?/, "").trim())
    .filter((l) => l && !FOOTER.test(l));
  const options: AskOption[] = [];
  let cursor = 1;
  let indent = 0;
  for (const l of block.slice(first)) {
    if (FOOTER.test(l)) break;
    const m = OPTION.exec(l);
    if (m) {
      const n = Number(m[2]);
      // numbers run 1, 2, 3: anything else is a numbered line of the question, not a choice
      if (n !== options.length + 1) break;
      if (m[1]) cursor = n;
      indent = l.indexOf(m[2]!);
      options.push({ n, label: m[3]!, ...(/^type something/i.test(m[3]!) ? { text: true } : {}) });
      continue;
    }
    const last = options.at(-1);
    // a deeper line right under an option is its grey description
    if (last && l.search(/\S/) > indent) last.sub = last.sub ? `${last.sub} ${l.trim()}` : l.trim();
  }
  return options.length >= 2 ? { question, options, cursor } : null;
}

/** the keys that move the cursor from where it is to option `n` and pick it */
export function keysFor(menu: AskMenu, n: number): string[] {
  const d = n - menu.cursor;
  return [...Array(Math.abs(d)).fill(d > 0 ? "Down" : "Up"), "Enter"];
}
