// One bot, many people, one memory (Nat 2026-12-11). Each person has their own sessions with a team bot and sees only
// those, but the bot is one being: it knows who it is talking with, and remembers what it talked about with everyone.
//
//   - every turn tells the bot who speaks (speakerLine), next to its soul in the appended system prompt
//   - after a turn, one line goes into the bot's memory: who, when, which session, what was asked, what it answered
//     (<data dir>/memory/<workspace>--<bot>.jsonl; never into the bot's repo unless the bot writes there itself)
//   - every turn gets "what you remember" (memoryPrompt): the newest lines across everyone, plus the newest about
//     the person speaking now
// Admins read and clear it (GET / DELETE /api/bot-memory). People still cannot open each other's chats (roles.ts).
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dataDir } from "../core/datadir";

export type MemoryLine = { at: number; login: string; name: string; role: string; session: string; asked: string; answered: string };
const SAFE = /^[\w.-]{1,80}$/;
export const memoryFile = (ws: string, bot: string) => (SAFE.test(ws) && SAFE.test(bot) ? dataDir("memory", `${ws}--${bot}.jsonl`) : null);
const gist = (s: string, n: number) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

export function remember(ws: string, bot: string, l: Omit<MemoryLine, "at" | "asked" | "answered"> & { asked: string; answered: string }) {
  const f = memoryFile(ws, bot);
  if (!f || !l.session) return;
  try {
    mkdirSync(dataDir("memory"), { recursive: true });
    const line: MemoryLine = { ...l, at: Date.now(), asked: gist(l.asked, 240), answered: gist(l.answered, 240) };
    appendFileSync(f, JSON.stringify(line) + "\n", { mode: 0o600 });
  } catch {}
}

export function readMemory(ws: string, bot: string, limit = 500): MemoryLine[] {
  const f = memoryFile(ws, bot);
  if (!f || !existsSync(f)) return [];
  const size = statSync(f).size;
  const text = readFileSync(f, "utf8").slice(size > 2_000_000 ? -2_000_000 : 0);
  const out: MemoryLine[] = [];
  for (const l of text.split("\n"))
    try {
      if (l) out.push(JSON.parse(l));
    } catch {}
  return out.slice(-limit);
}
export function clearMemory(ws: string, bot: string) {
  const f = memoryFile(ws, bot);
  if (f && existsSync(f)) rmSync(f);
}

export const speakerLine = (name: string, role: string) =>
  `You are talking with ${name} (${role}). Other people also talk with you, each in their own chats; you remember those talks (below), but each person sees only their own chats.`;

const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
// the newest `recent` lines across everyone, plus the newest `mine` about this person, oldest first
export function memoryPrompt(ws: string, bot: string, login: string, recent = 20, mine = 20): string {
  const all = readMemory(ws, bot);
  if (!all.length) return "";
  const pick = new Set([...all.slice(-recent), ...all.filter((l) => l.login === login).slice(-mine)]);
  const lines = all.filter((l) => pick.has(l)).map((l) => `- ${when(l.at)} UTC, ${l.name} (${l.login}): asked "${l.asked}" / you answered "${l.answered}"`);
  return `What you remember from your talks with people (newest last; use it as a person would, and do not hand one person's private words to another unless it is clearly fine):\n${lines.join("\n")}`;
}
