// A Claude Code question in a pane, as far as answering it goes: it draws what the real one draws (fixtures/ask-menu) and
// does with a key what the real one was seen to do (Claude Code 2.1.358, 29 Dec 2026). Not a test file itself.
import type { AskPane } from "../../server/herdr/ask-answer";

export interface FakeQuestion {
  text: string;
  options: string[];
  several?: boolean;
  /** ticked before anybody answers here */
  ticked?: number[];
  /** typed before into the line for words of one's own */
  own?: string;
  cursor?: number;
}

export class FakeAsk implements AskPane {
  /** what Claude Code got: one entry per question */
  readonly answers: string[] = [];
  /** every key and every text, in order */
  readonly keys: string[] = [];
  /** the screen lags this many looks behind */
  lag = 0;
  /** a prompt that counts down does not hear an Enter this many ms after another key */
  deaf = 0;
  /** called before each key; false: the key is lost */
  onKey: (key: string) => boolean = () => true;
  private at = 0;
  private cursor = 1;
  private on = new Set<number>();
  private own = "";
  private drawn: string[] = [];
  private pressed = 0;

  constructor(private readonly questions: FakeQuestion[]) {
    this.open(0);
  }

  /** the pane shows question i now (somebody at the terminal can do that, too) */
  open(i: number) {
    this.at = i;
    const q = this.questions[i];
    this.cursor = q?.cursor ?? 1;
    this.on = new Set(q?.ticked);
    this.own = q?.own ?? "";
  }

  /** a box, by somebody at the terminal or by a key */
  toggle(n: number) {
    if (!this.on.delete(n)) this.on.add(n);
  }

  private draw(): string {
    const q = this.questions[this.at];
    const rule = "─".repeat(80);
    if (!q) return `⏺ thank you\n${rule}\n❯\n${rule}\n  ? for shortcuts`;
    const mark = (n: number) => (this.cursor === n ? "❯ " : "  ");
    const last = q.options.length + 1;
    const own = this.own || "Type something else";
    const box = (on: boolean) => (q.several ? `[${on ? "✔" : " "}] ` : "");
    const rows = q.options.flatMap((o, i) => [`  ${mark(i + 1)}${i + 1}. ${box(this.on.has(i + 1))}${o}`, `       ${q.several ? "    " : ""}about ${o}`]);
    rows.push(`  ${mark(last)}${last}. ${box(Boolean(this.own))}${own.replaceAll("\n", `\n       ${q.several ? "    " : ""}`)}`);
    if (q.several) rows.push(`  ${mark(last + 1)}   Submit`);
    const keys = q.several && this.cursor < last ? "space to toggle" : this.cursor === last ? "enter to submit · ctrl+g to edit in VS Code" : "enter to select";
    return `❯ ask me\n${rule}\n  Ask · Test\n\n  ${q.text}\n${rows.join("\n")}\n\n  ↑/↓ to navigate · ${keys} · esc to cancel`;
  }

  async screen(): Promise<string> {
    this.drawn.push(this.draw());
    return this.drawn[Math.max(0, this.drawn.length - 1 - this.lag)]!;
  }

  async press(keys: string[]): Promise<void> {
    for (const k of keys) {
      this.keys.push(k);
      if (k === "Enter" && performance.now() - this.pressed < this.deaf) continue;
      this.pressed = performance.now();
      if (this.onKey(k)) this.key(k);
    }
  }

  async type(words: string): Promise<void> {
    this.keys.push(`"${words}"`);
    const q = this.questions[this.at];
    if (q && this.cursor === q.options.length + 1) this.own += words;
  }

  private key(k: string) {
    const q = this.questions[this.at];
    if (!q) return;
    const last = q.options.length + 1;
    const end = q.several ? last + 1 : last;
    const box = q.several && this.cursor < last;
    if (k === "Down") this.cursor = Math.min(end, this.cursor + 1);
    else if (k === "Up") this.cursor = this.cursor === 1 ? last : this.cursor - 1;
    else if (k === "esc") this.done("declined");
    else if (k === "ctrl+u" && this.cursor === last) this.own = this.own.includes("\n") ? this.own.slice(0, this.own.lastIndexOf("\n")) : "";
    else if (k === "Space" && this.cursor === last) this.own += " ";
    else if ((k === "Space" || k === "Enter") && box) this.toggle(this.cursor);
    else if (k === "Enter" && !q.several && (this.cursor < last || this.own)) this.done(this.cursor < last ? q.options[this.cursor - 1]! : this.own);
    else if (k === "Enter" && q.several && this.cursor === last && this.own) this.cursor = end;
    else if (k === "Enter" && q.several && this.cursor === end)
      this.done([...[...this.on].sort().map((n) => q.options[n - 1]!), ...(this.own ? [this.own] : [])].join(", "));
  }

  private done(answer: string) {
    this.answers.push(answer);
    this.open(this.at + 1);
  }
}
