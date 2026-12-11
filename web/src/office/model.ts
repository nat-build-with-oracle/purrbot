// Office 3D's data (Nat 2026-12-07: "go with office 3d … make that super cool"): which sessions get a desk, in which
// room, in which state, and the counts the HUD shows. Pure: no DOM, no three.js. The page passes the app's own grouping
// in (bots.ts botKeyOf: a repo with all its worktrees, an Oracle by name), so `bun test` runs this without a browser.
//
// A session's state, most urgent first:
//   need   asks you: an approval card waits (/api/approvals) or its herdr pane is blocked
//   work   working: a purrbot turn writes it (/api/working) or its herdr pane is working
//   idle   live but idle: open in a herdr pane, doing nothing
//   sleep  asleep: purrbot keeps a Sleep choice for it (/api/keep: ad hoc, short, or a long run that is not awake),
//          so a message wakes it
//   off    not live: a transcript, nothing runs

import { t } from "../lib/i18n";

export type DeskState = "need" | "work" | "idle" | "sleep" | "off";
export type Filter = "all" | "live" | "work" | "need";

export const STATES: DeskState[] = ["need", "work", "idle", "sleep", "off"];
export const RANK: Record<DeskState, number> = { need: 0, work: 1, idle: 2, sleep: 3, off: 4 };
// the words themselves go through t(): the lists are made once, when the page loads, in the language read then
export const STATE_WORD: Record<DeskState, string> = { need: t("needs you"), work: t("working"), idle: t("live, idle"), sleep: t("asleep"), off: t("not live") };
export const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: t("All") },
  { id: "live", label: t("Live") },
  { id: "work", label: t("Working") },
  { id: "need", label: t("Needs you") },
];

export const isLive = (s: DeskState) => s === "need" || s === "work" || s === "idle";
export const passes = (s: DeskState, f: Filter) => f === "all" || (f === "live" ? isLive(s) : s === f);

// what the app hands over (api.ts SessionInfo, HerdrAgent, WsBot; keep.ts Keep), only the fields used here
export type SessionLike = { sessionId: string; cwd?: string | null; lastModified: number; createdAt?: number; customTitle?: string; summary?: string; firstPrompt?: string };
export type AgentLike = { sessionId: string; pane: string; status: string; title?: string; cwd?: string | null };
export type KeepEntry = { sleep?: string; state?: string; cwd?: string };
export type BotLike = { name: string; cwd: string; team?: string; chief?: boolean };
export type RoomKey = { key: string; name: string };

export type OfficeInput = {
  sessions: SessionLike[];
  herdr: AgentLike[];
  working: string[];
  waiting: string[];
  keep?: Record<string, KeepEntry> | null;
  bots?: BotLike[]; // a team workspace's members: a room each, even before their first session
  pinned?: string[]; // room keys pinned in the sidebar: first in line
  now: number;
  keyOf: (cwd: string) => RoomKey;
};

export type Desk = {
  id: string; // the session id
  title: string;
  cwd: string;
  room: string; // its room's key
  state: DeskState;
  cat: number; // which Siamese sits here (cats.ts), stable per session
  at: number; // last activity, ms
  born: number; // when the session started: the seat order inside a room
  pane?: string; // its herdr pane, when live
  keep?: string; // its Sleep choice (adhoc / short / longrun), when purrbot keeps one
  keepState?: string; // a long run's state (awake / waking / stopped / failed / slept)
};

export type Counts = Record<DeskState, number> & { live: number; desks: number };
export type Room = { key: string; name: string; desks: Desk[]; counts: Counts; state: DeskState; at: number; team?: string; chief?: boolean; pinned: boolean };
export type Office = { rooms: Room[]; desks: Desk[]; counts: Counts };

// how many desks: every live or sleeping session, then a few recent ones per quiet room
export const LIMITS = { desks: 140, restPerRoom: 4, restDays: 14 };

// FNV-1a, the same hash cat.tsx uses for a folder's colour
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const CAT_COUNT = 6;
export const catOf = (id: string) => hash(id) % CAT_COUNT;

// a pane's terminal title starts with Claude Code's spinner glyph; the rest is the topic (herdr/model.ts topicOf)
const topic = (text = "") => text.replace(/^[^\p{L}\p{N}]+/u, "").trim();
const titleOf = (s: SessionLike) => s.customTitle || s.summary || s.firstPrompt || t("Untitled session");
// a blocked pane says the most, then a working one, then any other
const paneRank = (status: string) => (status === "blocked" ? 0 : status === "working" ? 1 : 2);
// one pane per session (a session can be open in two): the one that says the most
export function panesBySession(herdr: AgentLike[]): Map<string, AgentLike> {
  const agentOf = new Map<string, AgentLike>();
  for (const a of herdr) {
    if (!a.sessionId) continue;
    const prev = agentOf.get(a.sessionId);
    if (!prev || paneRank(a.status) < paneRank(prev.status)) agentOf.set(a.sessionId, a);
  }
  return agentOf;
}

export function stateOf(id: string, x: { agent?: AgentLike; working: Set<string>; waiting: Set<string>; keep?: KeepEntry | null; memberKeep?: KeepEntry | null }): DeskState {
  if (x.waiting.has(id) || x.agent?.status === "blocked") return "need";
  if (x.working.has(id) || x.agent?.status === "working") return "work";
  if (x.agent) return "idle";
  if (x.keep?.sleep || x.memberKeep?.sleep) return "sleep";
  return "off";
}

export const emptyCounts = (): Counts => ({ need: 0, work: 0, idle: 0, sleep: 0, off: 0, live: 0, desks: 0 });
function count(c: Counts, s: DeskState) {
  c[s]++;
  c.desks++;
  if (isLive(s)) c.live++;
}

export function buildOffice(inp: OfficeInput, limits = LIMITS): Office {
  const working = new Set(inp.working);
  const waiting = new Set(inp.waiting);
  const keep = inp.keep ?? {};
  const agentOf = panesBySession(inp.herdr);
  // a team member's long run is kept by folder (keep.ts member:<ws>/<bot>): it counts for that folder's sessions
  const memberKeep = new Map<string, KeepEntry>();
  for (const [k, v] of Object.entries(keep)) if (k.startsWith("member:") && v?.cwd) memberKeep.set(v.cwd, v);

  // every session the list knows, plus the ones too new for it: live in a pane, writing, or asking
  const byId = new Map<string, SessionLike>();
  for (const s of inp.sessions) byId.set(s.sessionId, s);
  for (const a of agentOf.values()) if (!byId.has(a.sessionId)) byId.set(a.sessionId, { sessionId: a.sessionId, cwd: a.cwd ?? "", lastModified: inp.now, customTitle: topic(a.title) || undefined });
  for (const id of [...waiting, ...working]) if (!byId.has(id)) byId.set(id, { sessionId: id, cwd: "", lastModified: inp.now });

  const rooms = new Map<string, Room>();
  const pinned = new Set(inp.pinned ?? []);
  const members = new Set<string>();
  const roomFor = (k: RoomKey) => {
    let r = rooms.get(k.key);
    if (!r) rooms.set(k.key, (r = { key: k.key, name: k.name, desks: [], counts: emptyCounts(), state: "off", at: 0, pinned: pinned.has(k.key) }));
    return r;
  };
  // a team's members first, by their own names (an empty room still shows who is on the team)
  for (const b of inp.bots ?? []) {
    const r = roomFor(inp.keyOf(b.cwd));
    r.name = b.name;
    r.team = b.team;
    r.chief = b.chief;
    members.add(r.key);
  }

  // the keeper wakes a member's newest conversation: only that session is the long run
  const newest = new Map<string, SessionLike>();
  for (const s of byId.values()) {
    const n = newest.get(s.cwd ?? "");
    if (!n || s.lastModified > n.lastModified) newest.set(s.cwd ?? "", s);
  }

  const all: Desk[] = [];
  for (const s of byId.values()) {
    const agent = agentOf.get(s.sessionId);
    const k = keep[s.sessionId];
    const cwd = s.cwd ?? agent?.cwd ?? "";
    const mk = newest.get(cwd) === s ? memberKeep.get(cwd) : undefined;
    const state = stateOf(s.sessionId, { agent, working, waiting, keep: k, memberKeep: mk });
    all.push({
      id: s.sessionId,
      title: titleOf(s),
      cwd,
      room: inp.keyOf(cwd).key,
      state,
      cat: catOf(s.sessionId),
      at: s.lastModified,
      born: s.createdAt ?? s.lastModified,
      pane: agent?.pane,
      keep: k?.sleep ?? mk?.sleep,
      keepState: k?.state ?? mk?.state,
    });
  }

  // live and sleeping sessions always get a desk; a quiet room shows its newest few, if they are recent
  all.sort((a, b) => RANK[a.state] - RANK[b.state] || b.at - a.at);
  const active = new Map<string, number>(); // live + sleeping desks per room
  for (const d of all) if (d.state !== "off") active.set(d.room, (active.get(d.room) ?? 0) + 1);
  const rest = new Map<string, number>();
  const oldest = inp.now - limits.restDays * 86_400_000;
  const chosen: Desk[] = [];
  for (const d of all) {
    if (chosen.length >= limits.desks) break;
    if (d.state === "off") {
      const used = rest.get(d.room) ?? 0;
      if (d.at < oldest || used >= Math.max(0, limits.restPerRoom - (active.get(d.room) ?? 0))) continue;
      rest.set(d.room, used + 1);
    }
    chosen.push(d);
  }

  const counts = emptyCounts();
  for (const d of chosen) {
    const r = roomFor({ key: d.room, name: inp.keyOf(d.cwd).name });
    r.desks.push(d);
    count(r.counts, d.state);
    count(counts, d.state);
    r.at = Math.max(r.at, d.at);
  }
  for (const r of rooms.values()) {
    // the seat order: oldest session first, so a desk stays put while its session lives
    r.desks.sort((a, b) => a.born - b.born || (a.id < b.id ? -1 : 1));
    r.state = r.desks.reduce<DeskState>((s, d) => (RANK[d.state] < RANK[s] ? d.state : s), "off");
  }
  const list = [...rooms.values()].filter((r) => r.desks.length > 0 || members.has(r.key));
  // first in line: pinned rooms, then the most urgent, then a team's chief, then the most recent
  list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || RANK[a.state] - RANK[b.state] || Number(Boolean(b.chief)) - Number(Boolean(a.chief)) || b.at - a.at || (a.name < b.name ? -1 : 1));
  return { rooms: list, desks: list.flatMap((r) => r.desks), counts };
}

// Rooms in a steady order: the first time a room is seen it takes the next place in line (in the order buildOffice
// ranks them), and keeps it, so the office does not reshuffle every time a session starts or stops working.
// `order` is the caller's memory (a Map kept between renders); `fresh` re-ranks everything (the first seconds, while
// the app's polls come in).
export function steadyOrder<T extends { key: string }>(rooms: T[], order: Map<string, number>, fresh = false): T[] {
  if (fresh) order.clear();
  let next = order.size ? Math.max(...order.values()) + 1 : 0;
  for (const r of rooms) if (!order.has(r.key)) order.set(r.key, next++);
  return [...rooms].sort((a, b) => order.get(a.key)! - order.get(b.key)!);
}
