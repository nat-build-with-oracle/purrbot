// The facts a session's status line holds, read out of its text so the chat page can show them as one row (Nat
// 2026-12-07: "bring status line in"). A session held by a herdr pane has that pane's bottom lines: the Claude Code
// statusline the machine runs (~/.claude/settings.json statusLine) plus Claude Code's own footer. Statuslines differ
// from machine to machine, so every fact is optional and the full lines stay one click away; nothing here is invented.
import { t } from "../lib/i18n";

export type StatusFacts = {
  model?: string; // "Opus 5.5"
  effort?: string; // "max"
  ctxPct?: number; // context used, 0-100
  ctxText?: string; // "255k of 1000k"
  limitPct?: number; // the plan's usage, 0-100
  limitReset?: string; // "4d11h"
  branch?: string; // "ux/polish"
  mode?: string; // "bypass permissions"
};

const MODEL = /\b(Opus|Sonnet|Haiku|Fable)\s?(\d+(?:\.\d+)?)\b/i;

export function paneFacts(lines: string[]): StatusFacts {
  const text = lines.map((l) => l.replace(/\\~/g, "~")).join("\n");
  const f: StatusFacts = {};
  const m = text.match(MODEL);
  if (m) f.model = `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}`;
  const e = text.match(/🧠\s*(low|medium|high|xhigh|max)\b/i) ?? text.match(/\beffort[:\s]+(low|medium|high|xhigh|max)\b/i);
  if (e) f.effort = e[1].toLowerCase();
  const c = text.match(/\bctx\s+(\d{1,3})%(?:\s+(\d+(?:\.\d+)?[kM])\/(\d+(?:\.\d+)?[kM]))?/i);
  if (c) {
    f.ctxPct = Math.min(100, Number(c[1]));
    if (c[2]) f.ctxText = t("@used of @total", { "@used": c[2], "@total": c[3] });
  } else {
    // Claude Code's own warning when no statusline says it: "Context left until auto-compact: 12%"
    const left = text.match(/Context left until auto-compact:\s*(\d{1,3})%/i);
    if (left) f.ctxPct = 100 - Math.min(100, Number(left[1]));
  }
  // after the context on the same line: a percentage and the time to its reset ("🟢 30% 4d11h 0.8x")
  const u = text.match(/\bctx\b[^\n]*?·[^\n\d]*(\d{1,3})%\s+((?:\d+d)?(?:\d+h)?(?:\d+m)?)\b/i);
  if (u && u[2]) {
    f.limitPct = Math.min(100, Number(u[1]));
    f.limitReset = u[2];
  }
  const b = text.match(/(?:^|\s)([A-Za-z0-9][\w./-]*)@[0-9a-f]{7,40}\b/m);
  if (b) f.branch = b[1];
  const mode = text.match(/\b(bypass permissions|accept edits|auto-accept edits|plan mode)\s+on\b/i);
  if (mode) f.mode = mode[1].toLowerCase();
  return f;
}

// the line in the transcript's model id form ("claude-opus-5-5") read as a name ("Opus 5.5")
export function modelName(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  const m = id.match(/(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i);
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}${m[3] && m[3].length < 3 ? `.${m[3]}` : ""}`;
}

// herdr's word for the pane, as the page's state (lib.ts TONE / DOT)
export const paneTone = (status: string): "need" | "work" | "idle" =>
  status === "blocked" ? "need" : status === "working" ? "work" : "idle";
