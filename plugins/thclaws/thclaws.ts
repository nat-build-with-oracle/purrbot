// What the thClaws engine knows about the thclaws CLI (thclaws 0.158, probed 2026-12-12):
// - `thclaws -p --prompt-file -` runs one prompt from stdin; the answer streams on stdout;
// - stderr has one line per tool call, `[tool] <Name> <json input>`, and at the end `[session] saved <id>`;
//   `[tokens: <in>in (<cached> cached)/<out>out ...]` counts the tokens; an error is `error: ...`;
// - `--resume <id>` continues a session (its history is kept by thclaws, in <cwd>/.thclaws/);
// - `--allowed-tools A,B` is a real fence: only those tools are offered to the model; `--accept-all` = no asking at all.
//   Under -p nothing can be asked, so the turn's permission mode picks the tools (toolFlags);
// - provider keys come from the environment: ZAI_API_KEY for zai/<model> (Z.ai's coding plan), ANTHROPIC_API_KEY ...
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** the thclaws binary: the plugin's setting, THCLAWS_BIN (tests), or the one on the PATH; null when there is none */
export function thclawsBin(setting?: string, env: Record<string, string | undefined> = process.env): string | null {
  const want = setting?.trim() || env.THCLAWS_BIN;
  if (want) return want.includes("/") ? (existsSync(want) ? want : null) : Bun.which(want);
  return Bun.which("thclaws");
}

// The tools each permission mode gets. thClaws cannot ask before a tool under -p, so "ask" means read only.
export const READ_TOOLS = ["Read", "Ls", "Glob", "Grep", "TodoWrite"];
export const EDIT_TOOLS = [...READ_TOOLS, "Write", "Edit"];
export function toolFlags(mode: string): string[] {
  if (mode === "bypassPermissions") return ["--accept-all"];
  return ["--permission-mode", "auto", "--allowed-tools", (mode === "acceptEdits" ? EDIT_TOOLS : READ_TOOLS).join(",")];
}

// the permission modes, as ACP modes (purrbot's client sets the turn's own with session/set_mode)
export const MODES = [
  { id: "default", name: "Ask: read files only", description: `thClaws cannot ask before a tool, so it gets ${READ_TOOLS.join(", ")}` },
  { id: "acceptEdits", name: "Accept edits: read and edit files", description: `${EDIT_TOOLS.join(", ")}` },
  { id: "bypassPermissions", name: "Skip all: every tool", description: "shell, web and the rest, with no asking" },
  { id: "plan", name: "Plan: read files only", description: `${READ_TOOLS.join(", ")}` },
];

const zaiHost = (base: string | undefined) => {
  try {
    const h = new URL(base ?? "").hostname;
    return h === "z.ai" || h.endsWith(".z.ai");
  } catch {
    return false;
  }
};

/**
 * thclaws's environment from a turn's: purrbot's Z.ai provider arrives as ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN
 * (Claude Code's way); thclaws reads the same key as ZAI_API_KEY. Nothing is written anywhere.
 */
export function childEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") out[k] = v;
  if (zaiHost(env.ANTHROPIC_BASE_URL) && env.ANTHROPIC_AUTH_TOKEN && !env.ZAI_API_KEY) out.ZAI_API_KEY = env.ANTHROPIC_AUTH_TOKEN;
  return out;
}

/** the model when the turn names none: the plugin's setting, else zai/<model> for a Z.ai provider, else thclaws's own */
export function defaultModel(env: Record<string, string | undefined>, setting?: string): string | undefined {
  if (setting?.trim()) return setting.trim();
  if (zaiHost(env.ANTHROPIC_BASE_URL) || env.ZAI_API_KEY) return `zai/${env.ANTHROPIC_MODEL || "glm-5.4"}`;
  return undefined;
}

/** the command line of one prompt (the prompt itself goes on stdin) */
export function promptArgs(o: { model?: string; resume?: string | null; mode: string }): string[] {
  return ["-p", "--prompt-file", "-", ...(o.model ? ["-m", o.model] : []), ...(o.resume ? ["--resume", o.resume] : []), ...toolFlags(o.mode)];
}

// ACP's tool kinds, from thclaws's tool names (purrbot names the approval card and the tool row by it)
const KIND: Record<string, string> = { Read: "read", Ls: "read", PdfRead: "read", DocxRead: "read", XlsxRead: "read", PptxRead: "read", Glob: "search", Grep: "search", WebSearch: "search", KmsSearch: "search", Write: "edit", Edit: "edit", Bash: "execute", WebFetch: "fetch", TodoWrite: "think" };
export const kindOf = (tool: string) => KIND[tool] ?? "other";

export type Stderr = { tool: { name: string; input: unknown } } | { session: string } | { tokens: { input: number; cached: number; output: number } } | { other: string };
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
export const plain = (s: string) => s.replace(ANSI, "");

/** one stderr line of thclaws -p, read */
export function readStderr(line: string): Stderr | null {
  const l = plain(line).trim();
  if (!l) return null;
  const tool = /^\[tool\] (\S+)(?: (.*))?$/.exec(l);
  if (tool) {
    let input: unknown = {};
    try {
      input = tool[2] ? JSON.parse(tool[2]) : {};
    } catch {
      input = { raw: tool[2] };
    }
    return { tool: { name: tool[1], input } };
  }
  const saved = /^\[session\] saved (\S+)$/.exec(l);
  if (saved) return { session: saved[1] };
  const tokens = /^\[tokens: (\d+)in(?: \((\d+) cached\))?\/(\d+)out/.exec(l);
  if (tokens) return { tokens: { input: Number(tokens[1]), cached: Number(tokens[2] ?? 0), output: Number(tokens[3]) } };
  if (l.startsWith("[run]")) return null;
  return { other: l };
}

/** the models for the picker: thclaws's own catalogue, Z.ai's first (purrbot's Z.ai provider is the usual way in) */
export function models(env: Record<string, string | undefined> = process.env): { value: string; displayName: string; description?: string }[] {
  const file = join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "thclaws", "model_catalogue.json");
  let cat: { providers?: Record<string, { models?: Record<string, { context?: number }> }> } = {};
  try {
    cat = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const zai = cat.providers?.zai?.models ?? {};
  return Object.entries(zai)
    .sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
    .map(([id, m]) => ({ value: id, displayName: id.replace(/^zai\//, "GLM ").replace(/^GLM glm-/, "GLM-"), ...(m.context ? { description: `Z.ai, ${Math.round(m.context / 1000)}k context` } : {}) }));
}
