// Why a chat gets no answer (Nat 2026-12-13: "detect การไม่ได้ login ... การมีคำถามค้างไว้, การ block จากหมดชั่วโมง 5
// ชั่วโมง ... มีอะไรที่มันทำให้ค้าง เราจะตรวจได้จาก code เราใช่ไหม", then "ควรส่ง proof มา"). Each check says ok / warn /
// bad and carries its proof: the line it was decided on and where that line was read (the transcript, the pane's
// screen, herdr). Pure: the route reads the files and the pane, this only reads text.
import { askAt } from "../herdr/ask-menu";

export type HealthLevel = "ok" | "warn" | "bad";
export type HealthKey = "quota" | "login" | "model" | "menu" | "context" | "stalled" | "update";

export interface HealthCheck {
  key: HealthKey;
  level: HealthLevel;
  /** what a person reads, in English; `vars` holds its pieces for a client that writes its own words */
  text: string;
  vars?: Record<string, string>;
  /** where the proof was read: "transcript", "screen", "herdr" */
  from: string;
  /** the line the check was decided on, as read (or what was looked for and not found) */
  proof: string;
  /** when that line was written (ISO), when the source has a time */
  at?: string;
}

export interface HealthInput {
  /** the end of the session's transcript (JSONL), or null when there is none */
  transcript: string | null;
  /** when the transcript last changed (ms) */
  mtimeMs: number | null;
  now: number;
  /** the herdr pane that holds the session, if any */
  agent: { pane: string; hsession: string; status: string } | null;
  /** that pane's visible screen, ANSI codes removed */
  screen: string | null;
}

/** a transcript working longer than this without a new line is stalled */
export const STALL_MIN = 5;
/** context share that warns, and that is bad */
const CTX_WARN = 0.7;
const CTX_BAD = 0.9;

type Line = { type?: string; timestamp?: string; isApiErrorMessage?: boolean; error?: string; message?: { model?: string; usage?: Record<string, number>; content?: unknown } };

const textOf = (l: Line): string => {
  const c = l.message?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => (x && typeof x === "object" && "text" in x ? String((x as { text: unknown }).text) : "")).join("");
  return "";
};

/** the context window a model answers in: Claude Code shows 1M for the 5-family and Fable, 200k for older ones */
export function windowOf(model: string | null, used: number): number {
  if (used > 200_000) return 1_000_000;
  return model && /(opus|sonnet)-5|fable|\[1m\]/i.test(model) ? 1_000_000 : 200_000;
}

/** the transcript's last API error after its last real answer, and that answer */
export function readTail(text: string): { error: Line | null; answer: Line | null } {
  let error: Line | null = null;
  for (const raw of text.split("\n").reverse()) {
    if (!raw.includes('"assistant"')) continue;
    let l: Line;
    try {
      l = JSON.parse(raw);
    } catch {
      continue;
    }
    if (l.type !== "assistant") continue;
    if (l.isApiErrorMessage) {
      error ??= l;
      continue;
    }
    if (l.message?.usage && l.message.model !== "<synthetic>") return { error, answer: l };
  }
  return { error, answer: null };
}

const short = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function checkHealth(i: HealthInput): HealthCheck[] {
  const out: HealthCheck[] = [];
  const { error, answer } = i.transcript ? readTail(i.transcript) : { error: null, answer: null };
  const said = error ? textOf(error) : "";
  const errProof = error ? `error: ${error.error ?? "?"} · "${short(said)}"` : "";

  // quota: Claude Code writes "You've hit your 5-hour limit · resets 7pm (Asia/Bangkok)" as a synthetic answer
  const limit = error?.error === "rate_limit" ? said : "";
  if (limit) {
    const m = /hit your (.+?) limit\s*·\s*resets (.+)$/i.exec(limit.trim());
    out.push({ key: "quota", level: "bad", text: m ? `${m[1]} limit reached · resets ${m[2]}` : short(limit), vars: m ? { kind: m[1]!, resets: m[2]! } : {}, from: "transcript", proof: errProof, at: error?.timestamp });
  } else out.push({ key: "quota", level: "ok", text: "no limit hit", from: "transcript", proof: "no rate_limit line after the last answer", at: answer?.timestamp });

  if (error?.error === "authentication_failed") out.push({ key: "login", level: "bad", text: short(said), from: "transcript", proof: errProof, at: error.timestamp });
  else if (i.screen && /Please run \/login|Not logged in/.test(i.screen)) {
    const line = i.screen.split("\n").find((l) => /Please run \/login|Not logged in/.test(l))!.trim();
    out.push({ key: "login", level: "bad", text: "not logged in", from: "screen", proof: line });
  } else out.push({ key: "login", level: "ok", text: "logged in", from: "transcript", proof: answer?.timestamp ? `last answer ok at ${answer.timestamp}` : "no authentication_failed line", at: answer?.timestamp });

  // a model or request the API refuses (model_not_found, "Prompt is too long", an image it could not read)
  if (error && error.error !== "rate_limit" && error.error !== "authentication_failed")
    out.push({ key: "model", level: "bad", text: short(said, 120), vars: { error: error.error ?? "" }, from: "transcript", proof: errProof, at: error.timestamp });

  // a pane stopped at a menu: herdr says blocked, the screen holds numbered choices
  const menu = i.screen && i.agent ? askAt(i.agent.status, i.screen) : null;
  if (i.agent && (i.agent.status === "blocked" || menu)) {
    const q = menu?.question.join(" ") || "a prompt";
    out.push({ key: "menu", level: "bad", text: `waits at: ${short(q, 100)}`, vars: { question: q }, from: "screen", proof: `herdr ${i.agent.pane} agent_status: ${i.agent.status}${menu ? ` · ${menu.options.length} choices` : ""}` });
  } else if (i.agent) out.push({ key: "menu", level: "ok", text: "no menu", from: "herdr", proof: `herdr ${i.agent.pane} agent_status: ${i.agent.status} · no numbered choices on the screen` });

  const u = answer?.message?.usage;
  if (u && typeof u.input_tokens === "number") {
    const used = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    const win = windowOf(answer?.message?.model ?? null, used);
    const share = used / win;
    out.push({
      key: "context",
      level: share >= CTX_BAD ? "bad" : share >= CTX_WARN ? "warn" : "ok",
      text: `${Math.round(share * 100)}% (${Math.round(used / 1000)}k of ${Math.round(win / 1000)}k)`,
      vars: { pct: String(Math.round(share * 100)), used: String(used), window: String(win) },
      from: "transcript",
      proof: `usage: input ${u.input_tokens} + cache read ${u.cache_read_input_tokens ?? 0} + cache write ${u.cache_creation_input_tokens ?? 0} = ${used} / ${win}`,
      at: answer?.timestamp,
    });
  }

  // working, but the transcript has not moved
  const busy = i.agent?.status === "working";
  if (busy && i.mtimeMs !== null) {
    const min = Math.floor((i.now - i.mtimeMs) / 60_000);
    out.push({ key: "stalled", level: min >= STALL_MIN ? "bad" : "ok", text: min >= STALL_MIN ? `working, no new line for ${min} min` : "working", vars: { min: String(min) }, from: "transcript", proof: `last change ${new Date(i.mtimeMs).toISOString()} · herdr says working` });
  }

  if (i.screen && /Auto-update failed/.test(i.screen)) {
    const line = i.screen.split("\n").find((l) => /Auto-update failed/.test(l))!.trim();
    out.push({ key: "update", level: "warn", text: "Claude Code auto-update failed", from: "screen", proof: short(line.replace(/^.*?(✘|Auto-update)/, "$1")) });
  }
  return out;
}

/** the worst level of a set of checks */
export const worstOf = (cs: HealthCheck[]): HealthLevel => (cs.some((c) => c.level === "bad") ? "bad" : cs.some((c) => c.level === "warn") ? "warn" : "ok");

/** a screen's last `n` lines with text, trailing blanks cut */
export function screenTail(screen: string, n: number): string[] {
  const lines = screen.split("\n").map((l) => l.replace(/\s+$/, ""));
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines.slice(-n);
}
