// purrbot focus (Nat 2026-12-11: "focus mode: put all to sleep and bring back any time"). The plan is pure: which herdr
// agents go to sleep, under which herdr-sleep label, and whether their space can close. herdr-sleep does the work: it
// asks each agent for a 4-line bookmark, writes a card (cwd, session id, exact argv incl. --channels, git state), ends
// the agent, and later wakes it with the same command in the same folder and herdr session.
import type { Space } from "../../sdk";

export type FocusItem = { hsession: string; pane: string; space: string; label: string; closeSpace: boolean; discord: boolean; rssMb: number };
export type FocusSkip = { hsession: string; pane: string; space: string; why: string };
export type FocusPlan = { sleep: FocusItem[]; skip: FocusSkip[] };
/** lean = focus that runs by itself: only agents idle for idleMin minutes (ages: "hsession pane" -> minutes since the
 *  transcript was written), and with noDiscord the bots stay online. Focus by hand passes nothing: every idle agent. */
export type FocusOpts = { idleMin?: number; ages?: Map<string, number | null>; noDiscord?: boolean };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "agent";

/** me: this pane (never put to sleep). keep: space labels, pane ids or herdr sessions that stay awake. Pure. */
export function planFocus(spaces: Space[], me: { hsession?: string; pane?: string }, keep: string[] = [], opts: FocusOpts = {}): FocusPlan {
  const sleep: FocusItem[] = [];
  const skip: FocusSkip[] = [];
  const kept = (s: Space, pane: string) => keep.some((k) => k === s.label || k === pane || k === s.hsession || k === s.id);
  for (const s of spaces) {
    const agents = s.panes.filter((p) => p.agent);
    const going: FocusItem[] = [];
    for (const p of agents) {
      const at = { hsession: s.hsession, pane: p.pane, space: s.label };
      if (p.pane === me.pane && s.hsession === me.hsession) { skip.push({ ...at, why: "this pane (me)" }); continue; }
      if (kept(s, p.pane)) { skip.push({ ...at, why: "kept awake (--keep)" }); continue; }
      if (p.agent !== "claude") { skip.push({ ...at, why: `${p.agent}: herdr-sleep wakes claude only` }); continue; }
      if (p.status !== "idle" && p.status !== "done") { skip.push({ ...at, why: `${p.status || "unknown"}: only idle or done agents sleep` }); continue; }
      if (!p.sessionId) { skip.push({ ...at, why: "no session id" }); continue; }
      const discord = p.parts.some((x) => x.what.includes("discord channel"));
      if (discord && opts.noDiscord) { skip.push({ ...at, why: "Discord bot: lean keeps bots online (--with-discord)" }); continue; }
      if (opts.idleMin) {
        const age = opts.ages?.get(`${s.hsession} ${p.pane}`);
        if (age == null || age < opts.idleMin) { skip.push({ ...at, why: `used ${age == null ? "?" : `${Math.round(age)} min`} ago (sleeps after ${opts.idleMin})` }); continue; }
      }
      // named by the agent's own folder when it sits in another repo's space (phonebooth in nonsense-matters' space)
      const own = p.cwd && p.cwd !== s.checkout && !p.cwd.startsWith(`${s.checkout}/`) ? p.cwd.match(/github\.com\/[^/]+\/([^/]+)/)?.[1] : undefined;
      const label = own ? slug(own) : agents.length > 1 ? `${slug(s.label)}-${p.pane.split(":")[1]}` : slug(s.label);
      going.push({ ...at, label, closeSpace: false, discord, rssMb: p.rssMb });
    }
    // the space closes only when nothing else lives in it: every agent goes to sleep and the other panes run nothing
    // but their shell (no part over 10 MB): a dev server, a loop or a live purrbot server keeps the space open
    const rest = s.panes.filter((p) => !going.some((g) => g.pane === p.pane));
    const empty = rest.every((p) => !p.agent && p.parts.length === 0);
    // herdr-sleep closes the space right after the agent it puts to sleep: only the LAST one of a space may close it,
    // or a second agent in that space dies with it, card-less (affa-play in viral wF, 2026-12-11)
    going.forEach((g, i) => sleep.push({ ...g, closeSpace: empty && i === going.length - 1 }));
  }
  // herdr-sleep keeps one card per label per day across every herdr session: make labels unique, 32 characters at most
  const seen = new Set<string>();
  for (const it of sleep) {
    let l = it.label.slice(0, 32);
    if (seen.has(l)) l = `${it.label.slice(0, 31 - it.hsession.length)}-${slug(it.hsession)}`;
    for (let n = 2; seen.has(l); n++) l = `${it.label.slice(0, 29)}-${n}`;
    seen.add(l);
    it.label = l;
  }
  return { sleep, skip };
}

/** one herdr-sleep card, as the log needs it (~/.local/state/herdr-sleep/<day>/<label>.json) */
export type SleepCard = { label: string; day: string; slept: string; woke?: string; hsession: string; cwd: string; session?: string; pane?: string; argv?: string[] };

/** the card's command for waking it in its own pane again: `--continue` becomes `--resume <session>` (the newest
 *  transcript of the folder may be another session by now), anything else stays as it was. Pure. */
export function inPlaceArgv(argv: string[], session?: string): string[] {
  if (!session || argv.includes("--resume")) return argv;
  return argv.flatMap((a) => (a === "--continue" ? ["--resume", session] : [a]));
}
export type SleepLogRow = { cwd: string; label: string; sleeps: number; wakes: number; lastSlept: string; lastWoke?: string; asleep: boolean; hsession: string; day: string };

/** who is put to sleep often and who is woken again, per folder (Nat 2026-12-11: "ใครเปิดเปิด ปิดปิดบ่อยๆ ... ถ้าโดนปิดบ่อย
 *  ไม่ได้มีการใช้งาน ก็ไม่ได้เอามาทำใช่ป่ะ"). Slept often and never woken = not in use. Newest sleep first. Pure. */
// awake: folders an agent runs in right now. An old card with no woke stamp is not proof of sleep: nexus-oracle and
// laris-team were brought back by hand (herdr-bring, a plain claude --resume) and their November cards never knew.
export function sleepLog(cards: SleepCard[], awake: Set<string> = new Set()): SleepLogRow[] {
  const by = new Map<string, SleepCard[]>();
  for (const c of cards) by.set(c.cwd || c.label, [...(by.get(c.cwd || c.label) ?? []), c]);
  const rows = [...by].map(([cwd, cs]) => {
    cs.sort((a, b) => a.slept.localeCompare(b.slept));
    const last = cs[cs.length - 1];
    const woke = cs.map((c) => c.woke).filter(Boolean).sort() as string[];
    return { cwd, label: last.label, sleeps: cs.length, wakes: woke.length, lastSlept: last.slept, lastWoke: woke[woke.length - 1], asleep: !last.woke && !awake.has(cwd), hsession: last.hsession, day: last.day };
  });
  return rows.sort((a, b) => b.lastSlept.localeCompare(a.lastSlept));
}
