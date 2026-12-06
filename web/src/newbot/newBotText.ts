// New bot's words and rules: the soul's length limit, the folder id from a name, the "Oracle" name, the starter soul.
export const SOUL_MAX = 2000;
export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

// Every bot is an Oracle: its name ends with "Oracle" (Nat 2026-11-28, same rule as /awaken).
export const oracleName = (n: string) => (n.trim() ? (/\boracle$/i.test(n.trim()) ? n.trim() : `${n.trim()} Oracle`) : "");

export function starterSoul(name: string, title: string) {
  const n = name || "this bot";
  return `You are ${n}${title ? `, ${title}` : ""}. Answer in the language you are asked in, short and concrete. Say first in one line what you will do for long work, then do it. Never invent numbers or sources. Sign every answer "— ${n} (AI)".`;
}

// The form New bot fills in.
export type BotForm = { name: string; id: string; title: string; soul: string; model: string; token: string; cwd: string };
