// How each session lives between messages (Nat 2026-12-07: "rethink about our app should wake and set sleep short
// adhoc or longrun"). One choice per session, the same words everywhere (web, phone, CLI, Discord):
//   adhoc    wakes for each message (`claude -p --resume`) and is asleep again once it has answered: nothing runs
//            between messages
//   short    wakes for each message and stays warm for a few minutes after it (the SDK pool, WARM_MS): follow-ups start
//            in about 2 s instead of 7-12 s, then it sleeps
//   longrun  awake in a herdr pane (`claude --resume`) until someone puts it to sleep. When the pane is gone because
//            herdr, the machine or the container restarted, purrbot wakes it again (Nat found agentbox's agent gone
//            after its container was rebuilt). Optionally it falls asleep by itself after N quiet minutes.
// No entry = the folder's engine, then Settings (claude -p unless changed), as before. Kept in
// ~/.config/purrbot/keep.json, so the choice outlives purrbot, herdr and the machine.
//
// A team can start from its file (Nat 2026-12-07: "what if we start with team charter?"): `sleep:` per member in the team
// file or charter says who is a long run. Those members get an entry here keyed member:<workspace>/<bot>, which keeps
// only how each one is doing; the file stays the truth for who is long run.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataDir } from "../core/datadir";
import { dlog } from "../core/debug";
import { herdrEnv } from "../core/env";
import type { HerdrAgent } from "../herdr/herdr";

export type Sleep = "adhoc" | "short" | "longrun";
export const SLEEPS: Sleep[] = ["adhoc", "short", "longrun"];

// a Sleep written in a team file or charter (sleep: longrun), else undefined
export const sleepOf = (x: unknown): Sleep | undefined => {
  const s = typeof x === "string" ? x.trim().toLowerCase().replace(/[\s_-]+/g, "") : "";
  return s === "adhoc" || s === "short" || s === "longrun" ? s : undefined;
};
// quiet minutes in a team file: 240, "240", "90m", "4h"; anything else is undefined
export function quietOf(x: unknown): number | undefined {
  if (typeof x === "number") return x > 0 ? Math.round(x) : undefined;
  const m = typeof x === "string" ? x.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(h|m|min)?$/) : null;
  const n = m ? Number(m[1]) * (m[2] === "h" ? 60 : 1) : 0;
  return n > 0 ? Math.round(n) : undefined;
}

export type Keep = {
  sleep: Sleep;
  since: string; // when this choice was made
  cwd?: string;
  // long run only
  hsession?: string; // the herdr session it lives in
  pane?: string; // its pane, when last seen
  quietMin?: number; // fall asleep after this many quiet minutes (unset = only when told)
  state?: "awake" | "waking" | "stopped" | "failed" | "slept";
  note?: string; // why, in words the page shows
  at?: string; // when the state last changed
  gen?: string; // the herdr server it was last seen awake under (its socket's inode + ctime)
  tries?: number[]; // wake attempts (ms) in the last 15 minutes
  wakingSince?: number; // ms
  member?: { ws: string; bot: string; name: string }; // a team member (key member:<ws>/<bot>), any session in its folder
};

const keepFile = () => dataDir("keep.json");

export function readKeep(): Record<string, Keep> {
  try {
    return JSON.parse(readFileSync(keepFile(), "utf8")) as Record<string, Keep>;
  } catch {
    return {};
  }
}

function writeKeep(all: Record<string, Keep>) {
  const file = keepFile();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2));
  renameSync(tmp, file); // never half a file, even if purrbot stops mid-write
}

export const keepOf = (id: string | null | undefined): Keep | null => (id ? (readKeep()[id] ?? null) : null);

// set (or with null, forget) one session's choice; returns what is saved now
export function setKeep(id: string, k: Partial<Keep> | null): Keep | null {
  const all = readKeep();
  if (k === null) delete all[id];
  else {
    const prev = all[id];
    all[id] = { ...prev, ...k, since: k.sleep && k.sleep !== prev?.sleep ? new Date().toISOString() : (prev?.since ?? new Date().toISOString()) } as Keep;
    if (all[id].sleep !== "longrun") for (const f of ["hsession", "pane", "quietMin", "gen", "tries", "wakingSince"] as const) delete all[id][f];
  }
  writeKeep(all);
  return all[id] ?? null;
}

// the turn engine a Sleep asks for (undefined: no choice, the folder's / Settings' engine decides)
export const engineOfSleep = (s: Sleep | null | undefined): "cli" | "pool" | undefined => (s === "adhoc" ? "cli" : s === "short" ? "pool" : undefined);
export const engineFor = (id: string | null | undefined) => engineOfSleep(keepOf(id)?.sleep);

export const memberKey = (ws: string, bot: string) => `member:${ws}/${bot}`;
// a team member whose file says sleep: longrun, on this machine
export type TeamMember = { key: string; ws: string; bot: string; name: string; cwd: string; hsession: string; quietMin?: number };

// A herdr server's generation: its socket file is made when the server starts, so a new inode or ctime means it was
// restarted (reboot, container rebuilt, `herdr server` started again). null = that herdr session is not running.
export function herdrGeneration(hs: string): { gen: string; ageMs: number } | null {
  const r = Bun.spawnSync(["herdr", "session", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
  const row = r.stdout
    .toString()
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .find((c) => c[0] === (hs || "default"));
  if (!row || row[1] !== "running" || !row[3] || !existsSync(row[3])) return null;
  const st = statSync(row[3]);
  return { gen: `${st.ino}:${Math.round(st.ctimeMs)}`, ageMs: Date.now() - st.ctimeMs };
}

export type KeeperDeps = {
  agents: () => HerdrAgent[]; // claude agents herdr knows, fresh
  waiting: () => HerdrAgent[]; // claude panes still at a first-run prompt (no session id yet)
  starting: (id: string) => boolean; // a pane purrbot just woke it into is still coming up
  wake: (id: string, hsession: string, pane?: string) => Promise<{ ok: boolean; hsession?: string; pane?: string; error?: string }>;
  sleep: (id: string) => Promise<{ ok: boolean; error?: string }>;
  ensureHerdr: (hs: string) => boolean;
  generation: (hs: string) => { gen: string; ageMs: number } | null;
  quietMs: (id: string, cwd?: string) => number | null; // since its transcript last changed
  // the teams' long-run members on this machine, and waking one the way its team page does (its herdr session, its
  // keys, its newest conversation; `pane` = where it last lived, reused when herdr brought that pane back as a shell)
  members: () => TeamMember[];
  wakeMember: (ws: string, bot: string, pane?: string) => Promise<{ ok: boolean; hsession?: string; pane?: string; error?: string }>;
};

const MIN = 60_000;
const RESTORE_GRACE = 60_000; // a herdr server that just started may be restoring its own panes (resume_agents_on_restore)
const WAKE_TIMEOUT = 3 * MIN; // a pane that has not shown the session by then did not start it
const ver = (k: Keep | undefined) => (k ? `${k.sleep}|${k.since}|${k.at ?? ""}|${k.state ?? ""}` : "");

// One pass over the long runs: keep each one awake, or put it to sleep after its quiet time. Called every 30 s (and
// once soon after purrbot starts). Never two writers: a session another writer holds is refused by wake itself, and a
// member already running in its folder is not started again by the team wake.
export async function keeperTick(d: KeeperDeps) {
  const all = readKeep();
  const before = new Map(Object.entries(all).map(([id, k]) => [id, ver(k)]));
  const now = Date.now();
  const touched = new Set<string>();
  // team members: the file says who is long run (an entry is added, or dropped when it no longer says so); keep.json
  // only keeps how each one is doing
  const members = d.members();
  for (const m of members) {
    const k = all[m.key];
    const member = { ws: m.ws, bot: m.bot, name: m.name };
    if (!k || k.sleep !== "longrun") (all[m.key] = { sleep: "longrun", since: new Date(now).toISOString(), cwd: m.cwd, hsession: m.hsession, quietMin: m.quietMin, member }), touched.add(m.key);
    else if (k.cwd !== m.cwd || k.quietMin !== m.quietMin || k.member?.name !== m.name) Object.assign(k, { cwd: m.cwd, quietMin: m.quietMin, member }), touched.add(m.key);
  }
  for (const [id, k] of Object.entries(all)) if (k.member && !members.some((m) => m.key === id)) delete all[id], touched.add(id);
  const long = Object.entries(all).filter(([, k]) => k.sleep === "longrun");
  const agents = long.length ? d.agents() : [];
  const waiting = long.length ? d.waiting() : [];
  const mark = (id: string, k: Keep, state: Keep["state"], note: string) => {
    if (k.state !== state || k.note !== note) (k.at = new Date().toISOString()), touched.add(id);
    k.state = state;
    k.note = note;
  };
  for (const [id, k] of long) {
    const isMember = Boolean(k.member);
    // a member is awake when any claude runs in its folder; a session only as itself
    const live = isMember ? agents.find((a) => k.cwd && a.cwd === k.cwd) : agents.find((a) => a.sessionId === id);
    if (live) {
      const g = d.generation(live.hsession);
      if (k.pane !== live.pane || k.hsession !== live.hsession || k.gen !== g?.gen) touched.add(id);
      Object.assign(k, { pane: live.pane, hsession: live.hsession, gen: g?.gen, tries: [], wakingSince: undefined });
      mark(id, k, "awake", `awake in herdr ${live.hsession} ${live.pane}`);
      if (k.quietMin && live.status !== "working") {
        const sid = isMember ? live.sessionId : id;
        const q = sid ? d.quietMs(sid, k.cwd ?? live.cwd) : null;
        if (sid && q !== null && q > k.quietMin * MIN) {
          const r = await d.sleep(sid);
          dlog("keep.sleep", sid, { why: "quiet", quietMin: k.quietMin, member: k.member?.name, ok: r.ok, error: r.error });
          if (r.ok && isMember) mark(id, k, "slept", `fell asleep after ${k.quietMin} quiet min: Wake or Start team brings it back`);
          else if (r.ok) (k.sleep = "adhoc"), mark(id, k, "slept", `fell asleep after ${k.quietMin} quiet min: wakes for each message now`);
        }
      }
      continue;
    }
    // a member someone put to sleep (or that fell asleep after its quiet time) stays asleep until someone wakes it
    if (isMember && (k.state === "stopped" || k.state === "slept")) continue;
    const hs = k.hsession || "default";
    if ((!isMember && d.starting(id)) || waiting.some((w) => w.hsession === hs && k.cwd && w.cwd === k.cwd)) {
      // started, not seen with its session yet: give it time, but not forever (a shell left behind, a login screen)
      if (k.wakingSince === undefined) (k.wakingSince = now), touched.add(id);
      if (now - k.wakingSince > WAKE_TIMEOUT) mark(id, k, "failed", `its pane did not show the session within 3 min: look at herdr ${hs}${k.pane ? ` ${k.pane}` : ""}`);
      else mark(id, k, "waking", `waking in herdr ${hs}`);
      continue;
    }
    const g = d.generation(hs);
    if (!g) {
      const up = d.ensureHerdr(hs);
      dlog("keep.herdr", id, { hsession: hs, started: up });
      mark(id, k, up ? "waking" : "failed", up ? `started herdr ${hs}; waking soon` : `herdr ${hs} did not start`);
      continue;
    }
    if (g.ageMs < RESTORE_GRACE) {
      mark(id, k, "waking", `herdr ${hs} just started: letting it restore its panes first`);
      continue;
    }
    // gone while the same herdr server kept running: someone closed its pane or ended claude there. That is a person
    // putting it to sleep (Docker's unless-stopped), so it is not woken again until someone wakes it.
    if (k.state === "awake" && k.gen && k.gen === g.gen) {
      if (!isMember) k.sleep = "adhoc";
      mark(id, k, "stopped", isMember ? `its pane ${k.pane ?? ""} was closed in herdr: asleep until someone wakes it (Wake, or Start team)` : `its pane ${k.pane ?? ""} was closed in herdr: asleep, wakes for each message (Wake keeps it awake again)`);
      dlog("keep.stopped", id, { hsession: hs, pane: k.pane, member: k.member?.name });
      continue;
    }
    if (k.state === "failed" && k.tries && k.tries.length >= 3) continue; // until someone presses Wake again
    k.tries = (k.tries ?? []).filter((t) => now - t < 15 * MIN);
    if (k.tries.length >= 3) {
      mark(id, k, "failed", `3 wakes in 15 min did not hold: ${k.note ?? ""}`.trim());
      continue;
    }
    k.tries.push(now);
    k.wakingSince = now;
    touched.add(id);
    // its old pane again when herdr restored it
    const r = k.member ? await d.wakeMember(k.member.ws, k.member.bot, k.pane) : await d.wake(id, hs, k.pane);
    dlog("keep.wake", isMember ? null : id, { hsession: hs, member: k.member?.name, ...r });
    if (r.ok) {
      k.hsession = r.hsession ?? hs;
      k.pane = r.pane ?? k.pane;
      mark(id, k, "waking", `woken again in herdr ${k.hsession} ${r.pane ?? ""} (${isMember ? "its team file says long run" : "its pane was gone after a restart"})`);
    } else mark(id, k, "waking", `wake failed: ${r.error ?? "?"}`);
  }
  if (!touched.size) return;
  // write back only what this pass changed, and only where nobody changed it meanwhile (a request made during the pass
  // wins): an entry is taken when keep.json still holds the version this pass started from
  const fresh = readKeep();
  for (const id of touched) {
    const was = before.get(id) ?? "";
    if (ver(fresh[id]) !== was) continue;
    if (all[id]) fresh[id] = all[id];
    else delete fresh[id];
  }
  writeKeep(fresh);
}

let running = false;
export function startKeeper(d: KeeperDeps) {
  const pass = async () => {
    if (running) return;
    running = true;
    try {
      await keeperTick(d);
    } catch (e) {
      dlog("keep.error", null, { error: String((e as Error)?.message ?? e) });
    } finally {
      running = false;
    }
  };
  setTimeout(pass, 15_000);
  setInterval(pass, 30_000);
}
