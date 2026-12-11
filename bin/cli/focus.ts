// purrbot focus (Nat 2026-12-11: "focus mode: put all to sleep and bring back any time"). The plan is pure: which herdr
// agents go to sleep, under which herdr-sleep label, and whether their space can close. herdr-sleep does the work: it
// asks each agent for a 4-line bookmark, writes a card (cwd, session id, exact argv incl. --channels, git state), ends
// the agent, and later wakes it with the same command in the same folder and herdr session.
import type { Space } from "../../sdk";

export type FocusItem = { hsession: string; pane: string; space: string; label: string; closeSpace: boolean; discord: boolean; rssMb: number };
export type FocusSkip = { hsession: string; pane: string; space: string; why: string };
export type FocusPlan = { sleep: FocusItem[]; skip: FocusSkip[] };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "agent";

/** me: this pane (never put to sleep). keep: space labels, pane ids or herdr sessions that stay awake. Pure. */
export function planFocus(spaces: Space[], me: { hsession?: string; pane?: string }, keep: string[] = []): FocusPlan {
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
