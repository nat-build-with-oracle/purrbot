// purrbot's argument parser: positionals + --flags, read against the command's own flag list (bin/cli/commands.ts).
// Before this a flag took the next word as its value whatever it was: `purrbot ask neo --json "hi"` ate the message,
// and a typo (`--dyr`) was ignored, so a dry run became a real turn. Now:
//   - a yes/no flag never takes a value; a value flag must get one; a number flag must get a number
//   - an unknown flag is an error with a suggestion (exit 2), never ignored
//   - `--` ends the flags: everything after it is a positional (a message that starts with --)
//   - a word with a space in it is a positional even when it starts with -- (a quoted message)
//   - -h is --help, -v is --version
export type FlagKind = "bool" | "value" | "number" | "optional";
export type Flag = {
  kind: FlagKind;
  arg?: string; // the value's placeholder in help, e.g. "<id>"
  help: string;
  values?: string[]; // "optional" flags: the words that may follow it (--debug raw)
  hidden?: boolean; // accepted, not listed in help
};
export type FlagSpec = Record<string, Flag>;
export type Parsed = { cmd: string | undefined; pos: string[]; flags: Record<string, string | true>; errors: string[] };

const SHORT: Record<string, string> = { "-h": "help", "-v": "version" };

// a token that reads as a flag: --name or --name=value with no space in the name, or -h / -v
export function isFlagToken(t: string | undefined): boolean {
  if (t === undefined) return false;
  if (t in SHORT) return true;
  if (!t.startsWith("--") || t === "--") return false;
  const name = t.slice(2).split("=", 1)[0];
  return name.length > 0 && !/\s/.test(name);
}

export function parseArgs(
  argv: string[],
  global: FlagSpec,
  specFor: (cmd: string) => FlagSpec | null,
  // every flag that takes a value in some command: lets a flag written before the command skip its value
  anyValue: (name: string) => boolean = () => false,
  suggest: (word: string, names: string[]) => string | null = () => null,
): Parsed {
  // 1. the command: the first positional, skipping flags (and the value of a flag that takes one)
  let cmd: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--") {
      cmd = argv[i + 1];
      break;
    }
    if (!isFlagToken(t)) {
      cmd = t;
      break;
    }
    if (t in SHORT || t.includes("=")) continue;
    const name = t.slice(2);
    const g = global[name];
    const takes = g ? g.kind === "value" || g.kind === "number" : anyValue(name);
    if (takes && argv[i + 1] !== undefined && !isFlagToken(argv[i + 1])) i++;
  }
  const own = cmd === undefined ? {} : specFor(cmd);
  const spec: FlagSpec = { ...global, ...(own ?? {}) };
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  const errors: string[] = [];
  const where = cmd && own ? ` for ${cmd}` : "";
  // 2. every token, against the global flags + the command's own
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (!isFlagToken(t)) {
      pos.push(t);
      continue;
    }
    if (t in SHORT) {
      flags[SHORT[t]] = true;
      continue;
    }
    const eq = t.indexOf("=");
    const name = eq < 0 ? t.slice(2) : t.slice(2, eq);
    const inline = eq < 0 ? undefined : t.slice(eq + 1);
    const f = spec[name];
    if (!f) {
      // an unknown command reports itself first; its flags are not judged
      if (cmd !== undefined && own === null) continue;
      const near = suggest(name, Object.keys(spec).filter((k) => !spec[k].hidden));
      errors.push(`unknown flag --${name}${where}${near ? ` (did you mean --${near}?)` : ""}`);
      continue;
    }
    if (f.kind === "bool") {
      if (inline !== undefined) errors.push(`--${name} takes no value (got "${inline}")`);
      else flags[name] = true;
      continue;
    }
    if (f.kind === "optional") {
      const next = argv[i + 1];
      if (inline !== undefined) flags[name] = inline;
      else if (next !== undefined && f.values?.includes(next)) flags[name] = argv[++i];
      else flags[name] = true;
      continue;
    }
    // value / number
    let v = inline;
    if (v === undefined && argv[i + 1] !== undefined && !isFlagToken(argv[i + 1])) v = argv[++i];
    if (v === undefined || v === "") {
      errors.push(`--${name} needs a value${f.arg ? ` ${f.arg}` : ""}`);
      continue;
    }
    if (f.kind === "number" && !/^\d+(\.\d+)?$/.test(v)) {
      errors.push(`--${name} wants a number, got "${v}"`);
      continue;
    }
    flags[name] = v;
  }
  return { cmd, pos, flags, errors };
}
