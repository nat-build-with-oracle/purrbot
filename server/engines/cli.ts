// Extra Claude Code arguments typed by the user (Heeler's "Arguments" field: quotes and backslash escapes).
// The same arguments go to `claude` in the Terminal view and, as extraArgs, to query() in the Chat view.

const MANAGED = new Set([
  "--resume", "-r", "--continue", "-c", "--print", "-p", "--output-format", "--input-format",
  "--session-id", "--fork-session", "--include-partial-messages", "--verbose",
]);

export function splitArgs(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  let any = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < text.length) cur += text[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      any = true;
    } else if (c === "\\" && i + 1 < text.length) {
      cur += text[++i];
      any = true;
    } else if (/\s/.test(c)) {
      if (cur || any) out.push(cur);
      cur = "";
      any = false;
    } else cur += c;
  }
  if (quote) throw new Error("unclosed quote in arguments");
  if (cur || any) out.push(cur);
  return out;
}

export type ParsedArgs = { argv: string[]; model?: string; extraArgs: Record<string, string | null> };

// argv for the CLI; model and extraArgs for query(). Flags purrbot manages itself are refused.
export function parseArgs(text: string | null | undefined): ParsedArgs {
  const tokens = splitArgs((text ?? "").slice(0, 2000));
  const parsed: ParsedArgs = { argv: [], extraArgs: {} };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t.startsWith("-")) throw new Error(`unexpected argument "${t}" (flags only, e.g. --model sonnet)`);
    const [flag, inline] = t.includes("=") ? [t.slice(0, t.indexOf("=")), t.slice(t.indexOf("=") + 1)] : [t, undefined];
    if (MANAGED.has(flag)) throw new Error(`${flag} is managed by purrbot`);
    const next = tokens[i + 1];
    const value = inline ?? (next !== undefined && !next.startsWith("-") ? (i++, next) : null);
    parsed.argv.push(flag, ...(value === null ? [] : [value]));
    if (flag === "--model" && value) parsed.model = value;
    else parsed.extraArgs[flag.replace(/^--?/, "")] = value;
  }
  return parsed;
}

/** ask Claude Code for summarized thinking (--thinking-display summarized) unless the arguments already choose a display.
 *  Its default display leaves each thinking block's text empty (2026-12-13: 31,032 of 33,619 recent blocks on m5). */
export function withThinkingSummary(extra: Record<string, string | null>): Record<string, string | null> {
  return "thinking-display" in extra ? extra : { "thinking-display": "summarized", ...extra };
}
