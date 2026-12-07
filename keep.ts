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
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { dlog } from "./debug";
import { herdrEnv } from "./env";
import type { HerdrAgent } from "./herdr";

export type Sleep = "adhoc" | "short" | "longrun";
export const SLEEPS: Sleep[] = ["adhoc", "short", "longrun"];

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
};

const FILE = join(homedir(), ".config", "purrbot", "keep.json");

export function readKeep(): Record<string, Keep> {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as Record<string, Keep>;
  } catch {
    return {};
  }
}

function writeKeep(all: Record<string, Keep>) {
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2));
  renameSync(tmp, FILE); // never half a file, even if purrbot stops mid-write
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

// the turn engine a session's choice asks for (undefined: no choice, the folder's / Settings' engine decides)
export const engineFor = (id: string | null | undefined): "cli" | "pool" | undefined => {
  const s = keepOf(id)?.sleep;
  return s === "adhoc" ? "cli" : s === "short" ? "pool" : undefined;
};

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
};

const MIN = 60_000;
const RESTORE_GRACE = 60_000; // a herdr server that just started may be restoring its own panes (resume_agents_on_restore)
const WAKE_TIMEOUT = 3 * MIN; // a pane that has not shown the session by then did not start it

// One pass over the long-run sessions: keep each one awake, or put it to sleep after its quiet time. Called every 30 s
// (and once soon after purrbot starts). Never two writers: a session another writer holds is refused by wake itself.
export async function keeperTick(d: KeeperDeps) {
  const all = readKeep();
  const long = Object.entries(all).filter(([, k]) => k.sleep === "longrun");
  if (!long.length) return;
  const agents = d.agents();
  const waiting = d.waiting();
  const now = Date.now();
  let changed = false;
  const mark = (k: Keep, state: Keep["state"], note: string) => {
    if (k.state !== state || k.note !== note) (k.at = new Date().toISOString()), (changed = true);
    k.state = state;
    k.note = note;
  };
  for (const [id, k] of long) {
    const live = agents.find((a) => a.sessionId === id);
    if (live) {
      const g = d.generation(live.hsession);
      if (k.pane !== live.pane || k.hsession !== live.hsession || k.gen !== g?.gen) changed = true;
      Object.assign(k, { pane: live.pane, hsession: live.hsession, gen: g?.gen, tries: [], wakingSince: undefined });
      mark(k, "awake", `awake in herdr ${live.hsession} ${live.pane}`);
      if (k.quietMin && live.status !== "working") {
        const q = d.quietMs(id, k.cwd ?? live.cwd);
        if (q !== null && q > k.quietMin * MIN) {
          const r = await d.sleep(id);
          dlog("keep.sleep", id, { why: "quiet", quietMin: k.quietMin, ok: r.ok, error: r.error });
          if (r.ok) {
            k.sleep = "adhoc";
            mark(k, "slept", `fell asleep after ${k.quietMin} quiet min: wakes for each message now`);
          }
        }
      }
      continue;
    }
    const hs = k.hsession || "default";
    if (d.starting(id) || waiting.some((w) => w.hsession === hs && k.cwd && w.cwd === k.cwd)) {
      // started, not seen with its session yet: give it time, but not forever (a shell left behind, a login screen)
      k.wakingSince ??= now;
      if (now - k.wakingSince > WAKE_TIMEOUT) mark(k, "failed", `its pane did not show the session within 3 min: look at herdr ${hs}${k.pane ? ` ${k.pane}` : ""}`);
      else mark(k, "waking", `waking in herdr ${hs}`);
      continue;
    }
    const g = d.generation(hs);
    if (!g) {
      const up = d.ensureHerdr(hs);
      dlog("keep.herdr", id, { hsession: hs, started: up });
      mark(k, up ? "waking" : "failed", up ? `started herdr ${hs}; waking soon` : `herdr ${hs} did not start`);
      continue;
    }
    if (g.ageMs < RESTORE_GRACE) {
      mark(k, "waking", `herdr ${hs} just started: letting it restore its panes first`);
      continue;
    }
    // gone while the same herdr server kept running: someone closed its pane or ended claude there. That is a person
    // putting it to sleep (Docker's unless-stopped), so it is not woken again until someone wakes it.
    if (k.state === "awake" && k.gen && k.gen === g.gen) {
      k.sleep = "adhoc";
      mark(k, "stopped", `its pane ${k.pane ?? ""} was closed in herdr: asleep, wakes for each message (Wake keeps it awake again)`);
      dlog("keep.stopped", id, { hsession: hs, pane: k.pane });
      continue;
    }
    if (k.state === "failed" && k.tries && k.tries.length >= 3) continue; // until someone presses Wake again
    k.tries = (k.tries ?? []).filter((t) => now - t < 15 * MIN);
    if (k.tries.length >= 3) {
      mark(k, "failed", `3 wakes in 15 min did not hold: ${k.note ?? ""}`.trim());
      continue;
    }
    k.tries.push(now);
    k.wakingSince = now;
    const r = await d.wake(id, hs, k.pane); // its old pane again when herdr restored it
    dlog("keep.wake", id, { hsession: hs, ...r });
    if (r.ok) {
      k.hsession = r.hsession ?? hs;
      k.pane = r.pane;
      mark(k, "waking", `woken again in herdr ${k.hsession} ${r.pane ?? ""} (its pane was gone after a restart)`);
    } else mark(k, "waking", `wake failed: ${r.error ?? "?"}`);
    changed = true;
  }
  if (!changed) return;
  // write back only the long-run entries this pass looked at; anything changed meanwhile by a request wins
  const fresh = readKeep();
  for (const [id, k] of long) if (fresh[id]?.sleep === "longrun" && fresh[id].since === k.since) fresh[id] = k;
  for (const [id, k] of long) if (k.sleep !== "longrun" && fresh[id]?.since === k.since) fresh[id] = { ...k, sleep: k.sleep } as Keep;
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
