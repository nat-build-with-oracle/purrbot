// Output helpers for the purrbot CLI: colour only for a terminal, display width that knows Thai marks and wide
// characters, aligned tables, sizes and ages. Pure functions; bin/cli/cli.test.ts covers them.

// Colour and symbols only when the stream is a TTY and NO_COLOR is unset (https://no-color.org: present and not
// empty), or when --no-color was not given. FORCE_COLOR (not "0") turns it on for a pipe, TERM=dumb turns it off.
export function colorEnabled(isTTY: boolean | undefined, env: Record<string, string | undefined>, noColorFlag = false): boolean {
  if (noColorFlag || (env.NO_COLOR !== undefined && env.NO_COLOR !== "")) return false;
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== "" && env.FORCE_COLOR !== "0") return true;
  return Boolean(isTTY) && env.TERM !== "dumb";
}

export type Paint = {
  on: boolean;
  bold: (s: string) => string;
  dim: (s: string) => string;
  italic: (s: string) => string;
  red: (s: string) => string;
  green: (s: string) => string;
  yellow: (s: string) => string;
  cyan: (s: string) => string;
  magenta: (s: string) => string;
  amber: (s: string) => string;
  // status marks: symbols on a terminal, words in a pipe or a log (grep-able, no font needed)
  ok: string;
  warn: string;
  fail: string;
  info: string;
};

export function paint(on: boolean): Paint {
  const c = (code: string) => (s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
  const p = { bold: c("1"), dim: c("2"), italic: c("2;3"), red: c("31"), green: c("32"), yellow: c("33"), cyan: c("36"), magenta: c("35"), amber: c("38;5;214") };
  return {
    on,
    ...p,
    ok: on ? p.green("✓") : "ok",
    warn: on ? p.yellow("!") : "warn",
    fail: on ? p.red("✗") : "FAIL",
    info: on ? p.dim("·") : "info",
  };
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s: string) => s.replace(ANSI, "");

// Thai vowels and tone marks above/below a consonant, combining accents, zero-width spaces and the emoji variation
// selector take no column; CJK, Hangul, full-width forms and astral characters (most emoji) take two
const ZERO = /[̀-ͯัิ-ฺ็-๎​-‏️]/;
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\ud800-\udbff][\udc00-\udfff]/;
export const charWidth = (ch: string) => (ZERO.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1);

// columns a string takes on a terminal (colour codes do not count)
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of stripAnsi(s)) w += charWidth(ch);
  return w;
}

// exactly n columns: cut what does not fit, pad the rest with spaces (plain text, no colour codes)
export function fit(t: string, n: number): string {
  let o = "";
  let w = 0;
  for (const ch of t) {
    const c = charWidth(ch);
    if (w + c > n) break;
    o += ch;
    w += c;
  }
  return o + " ".repeat(Math.max(0, n - w));
}

// at most n columns; a cut ends in "…" (plain text)
export function ellipsize(t: string, n: number): string {
  if (n <= 0) return "";
  if (displayWidth(t) <= n) return t;
  return fit(t, n - 1).trimEnd() + "…";
}

export const padEnd = (s: string, n: number) => s + " ".repeat(Math.max(0, n - displayWidth(s)));
export const padStart = (s: string, n: number) => " ".repeat(Math.max(0, n - displayWidth(s))) + s;

export type TableOpts = {
  align?: ("left" | "right")[]; // per column, default left
  gap?: number; // spaces between columns, default 2
  maxWidth?: number; // a terminal's width: the flex column is cut to fit (leave unset for a pipe: whole values)
  flex?: number; // the column that gives way, default the last
  head?: string[]; // a header row (printed as given: dim it before passing)
};

// aligned columns, one string per row. The last column is never padded (no trailing spaces).
export function table(rows: string[][], opts: TableOpts = {}): string[] {
  const all = opts.head ? [opts.head, ...rows] : rows;
  if (!all.length) return [];
  const n = Math.max(...all.map((r) => r.length));
  const gap = opts.gap ?? 2;
  const widths = Array.from({ length: n }, (_, i) => Math.max(0, ...all.map((r) => displayWidth(r[i] ?? ""))));
  const flex = opts.flex ?? n - 1;
  if (opts.maxWidth) {
    const total = widths.reduce((a, b) => a + b, 0) + gap * (n - 1);
    if (total > opts.maxWidth) widths[flex] = Math.max(8, widths[flex] - (total - opts.maxWidth));
  }
  return all.map((r) =>
    Array.from({ length: n }, (_, i) => {
      let cell = r[i] ?? "";
      if (opts.maxWidth && i === flex && displayWidth(cell) > widths[i]) cell = ellipsize(stripAnsi(cell), widths[i]);
      if (i === n - 1) return cell;
      return opts.align?.[i] === "right" ? padStart(cell, widths[i]) : padEnd(cell, widths[i]);
    })
      .join(" ".repeat(gap))
      .trimEnd(),
  );
}

export function humanBytes(b: number): string {
  if (b >= 2 ** 30) return `${(b / 2 ** 30).toFixed(1)} GB`;
  if (b >= 2 ** 20) return `${(b / 2 ** 20).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

// how long ago, short: 42s, 7m, 3h, 2d
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s`;
  if (s < 90 * 60) return `${Math.round(s / 60)}m`;
  if (s < 36 * 3600) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

// the closest name, for "did you mean": the one name that starts with the word (3+ letters: sess -> sessions), else
// edit distance at most 2 (1 for a word of 3 letters or less; a swap of two letters counts 1)
export function closest(word: string, names: string[]): string | null {
  if (word.length >= 3) {
    const starts = names.filter((n) => n.toLowerCase().startsWith(word.toLowerCase()));
    if (starts.length === 1) return starts[0];
  }
  const limit = word.length <= 3 ? 1 : 2;
  const d = (a: string, b: string) => {
    const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        // two letters swapped is one slip, not two (--dyr is --dry)
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) m[i][j] = Math.min(m[i][j], m[i - 2][j - 2] + 1);
      }
    return m[a.length][b.length];
  };
  let best: { name: string; dist: number } | null = null;
  for (const n of names) {
    const dist = d(word.toLowerCase(), n.toLowerCase());
    if (dist <= limit && (!best || dist < best.dist)) best = { name: n, dist };
  }
  return best?.name ?? null;
}
