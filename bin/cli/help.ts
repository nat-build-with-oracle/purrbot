// purrbot's help, drawn from the command list (commands.ts): a grouped overview, one command's page, or JSON.
import type { Flag, FlagSpec } from "./args";
import { COMMANDS, GLOBAL, GROUPS, type Command } from "./commands";
import { displayWidth, padEnd, type Paint } from "./format";
import type { OutsideCommand } from "./outside";

export type HelpCtx = {
  version: string;
  url: string; // the server the CLI talks to
  urlFromEnv: boolean; // PURRBOT_URL set
  workspace: string; // --ws in effect
  width: number; // columns to wrap at
  outside?: OutsideCommand[]; // purrbot-<name> programs on PATH, run as `purrbot <name>` (bin/cli/outside.ts)
};

// words into lines of at most `width` columns, each line after the first indented
export function wrap(text: string, width: number, indent = ""): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && displayWidth(indent) + displayWidth(next) > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out.map((l, i) => (i === 0 ? l : indent + l));
}

const flagLabel = (name: string, x: Flag) => `--${name}${x.arg ? ` ${x.arg}` : ""}${x.values?.length ? ` [${x.values.join("|")}]` : ""}`;

// the flag rows of a help page: label column, then what it does (a long label gets its own line)
function flagRows(spec: FlagSpec, p: Paint, width: number): string[] {
  const rows = Object.entries(spec).filter(([, x]) => !x.hidden);
  if (!rows.length) return [];
  const labels = rows.map(([k, x]) => flagLabel(k, x));
  const col = Math.min(26, Math.max(...labels.map((l) => l.length)));
  const out: string[] = [];
  rows.forEach(([, x], i) => {
    const label = labels[i];
    const pad = " ".repeat(2 + col + 2);
    if (label.length > col) {
      out.push(`  ${p.cyan(label)}`);
      out.push(...wrap(x.help, width, pad).map((l, j) => (j === 0 ? pad + l : l)));
    } else {
      const [first, ...rest] = wrap(x.help, width, pad);
      out.push(`  ${p.cyan(padEnd(label, col))}  ${first ?? ""}`, ...rest);
    }
  });
  return out;
}

// The name this CLI answers to in usage lines and hints. `maw purr` runs this same CLI and sets PURRBOT_CLI_NAME
// (maw/purr.ts), so its help says `maw purr ask ...`; the server keeps its own name ("the purrbot server") everywhere.
export const PROG = process.env.PURRBOT_CLI_NAME?.trim() || "purrbot";
// "purrbot <command>" inside a line, said the way this CLI was run: "purrbot ws use <id>" -> "maw purr ws use <id>"
const COMMAND_AT = new RegExp(`\\bpurrbot (?=(?:${COMMANDS.flatMap((c) => [c.name, ...(c.aliases ?? [])]).join("|")})\\b)`, "g");
export const named = (s: string): string => (PROG === "purrbot" ? s : s.replace(COMMAND_AT, `${PROG} `));

export const usageLines = (c: Command): string[] => c.usage.map((u) => `${PROG} ${u}`);

// one line per command, in groups, then examples and where the CLI points
export function renderOverview(p: Paint, ctx: HelpCtx): string {
  const shown = COMMANDS.filter((c) => !c.hidden);
  const col = Math.max(...shown.map((c) => c.name.length));
  const lines: string[] = [];
  lines.push(`${p.bold(PROG)} ${ctx.version}  ${p.dim("·")}  drive the purrbot server from a terminal, or from another agent`);
  for (const g of GROUPS) {
    const cs = shown.filter((c) => c.group === g);
    if (!cs.length) continue;
    lines.push("", p.bold(g));
    for (const c of cs) {
      const extra = c.aliases?.length ? p.dim(` (also: ${c.aliases.join(", ")})`) : "";
      const pad = " ".repeat(2 + col + 2);
      const [first, ...rest] = wrap(c.summary, ctx.width, pad);
      lines.push(`  ${p.cyan(padEnd(c.name, col))}  ${first}${rest.length ? "" : extra}`, ...rest.map((r, i) => (i === rest.length - 1 ? r + extra : r)));
    }
  }
  if (ctx.outside?.length) {
    lines.push("", p.bold("From PATH"));
    for (const o of ctx.outside) lines.push(`  ${p.cyan(padEnd(o.name, col))}  ${p.dim(`runs ${o.path}`)}`);
  }
  const ex: [string, string][] = [
    ["purrbot doctor", "is everything wired up?"],
    ['purrbot talk neo "what are you on?" --wait', "message the open agent, print its answer"],
    ['purrbot ask ./my-repo "summarise the README" --json', "one turn, one JSON object"],
    ["purrbot chat mycelium", "a terminal chat"],
    ["purrbot active --watch --cols 3", "a live board of every session"],
    ["purrbot ws use demo-team && purrbot tasks", "a team's task board"],
  ].map(([c, why]): [string, string] => [named(c), why]);
  const ecol = Math.max(...ex.map(([c]) => c.length));
  lines.push("", p.bold("Examples"));
  for (const [c, why] of ex) lines.push(`  ${padEnd(c, ecol)}  ${p.dim(why)}`);
  lines.push(
    "",
    `${p.dim("server")}     ${ctx.url} ${p.dim(ctx.urlFromEnv ? "(PURRBOT_URL)" : "(the default; PURRBOT_URL changes it)")}`,
    `${p.dim("workspace")}  ${ctx.workspace} ${p.dim(`(--ws <id>, or ${PROG} ws use <id>)`)}`,
    `${p.dim("more")}       ${PROG} help <command> ${p.dim("for its flags and examples · --json for scripts")}`,
    `${p.dim("exits")}      ${p.dim("0 ok · 1 error · 2 usage · 3 a turn gave up on an API error (ask)")}`,
  );
  return lines.join("\n");
}

// one command: what it does, usage, notes, flags, examples, the global flags
export function renderCommand(c: Command, p: Paint, ctx: HelpCtx): string {
  const lines: string[] = [];
  lines.push(`${p.bold(`${PROG} ${c.name}`)} ${p.dim("—")} ${c.summary}`);
  if (c.aliasOf) lines.push(p.dim(`maw's verb: runs ${PROG} ${c.aliasOf}`));
  lines.push("", p.bold("Usage"), ...usageLines(c).map((u) => `  ${u}`));
  // each note its own paragraph
  for (const n of c.notes ?? []) lines.push("", ...wrap(named(n), ctx.width, "  ").map((l, i) => (i === 0 ? `  ${l}` : l)));
  const fl = flagRows(c.flags ?? {}, p, ctx.width);
  if (fl.length) lines.push("", p.bold("Flags"), ...fl);
  if (c.examples?.length) lines.push("", p.bold("Examples"), ...c.examples.map((e) => `  ${named(e)}`));
  const global = Object.entries(GLOBAL)
    .filter(([k]) => !(c.flags ?? {})[k])
    .map(([k, x]) => (k === "help" ? "-h, --help" : k === "version" ? "-v, --version" : flagLabel(k, x)));
  lines.push("", p.dim(`Global: ${global.join("  ")}`));
  return lines.join("\n");
}

const flagJson = (spec: FlagSpec) =>
  Object.entries(spec)
    .filter(([, x]) => !x.hidden)
    .map(([k, x]) => ({ flag: `--${k}`, kind: x.kind, ...(x.arg ? { arg: x.arg } : {}), ...(x.values ? { values: x.values } : {}), help: x.help }));

export function commandJson(c: Command) {
  return {
    name: c.name,
    group: c.group,
    summary: c.summary,
    usage: usageLines(c),
    ...(c.aliases ? { aliases: c.aliases } : {}),
    ...(c.aliasOf ? { aliasOf: `${PROG} ${c.aliasOf}` } : {}),
    flags: flagJson(c.flags ?? {}),
    notes: (c.notes ?? []).map(named),
    examples: (c.examples ?? []).map(named),
  };
}

export function helpJson(ctx: HelpCtx) {
  return {
    version: ctx.version,
    server: ctx.url,
    workspace: ctx.workspace,
    exitCodes: { 0: "ok", 1: "runtime error", 2: "usage error", 3: "API give-up: a turn (ask) ended on an API error; the reply is Claude Code's error line, not an answer" },
    globalFlags: flagJson(GLOBAL),
    groups: GROUPS,
    commands: COMMANDS.map(commandJson),
    outside: ctx.outside ?? [],
  };
}
