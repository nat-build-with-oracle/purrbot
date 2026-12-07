// Demo data for Office 3D (#/office?demo=48): a made-up fleet, so the office can be seen full and busy on a computer
// where nothing is live (a test server, screenshots, a first look). The same count gives the same office; every few
// seconds some cats change what they are doing, as real ones would. Nothing here reaches the server.
import type { AgentLike, KeepEntry, SessionLike } from "./model";

const ROOMS = ["purrbot", "neo-oracle", "shop-site", "ledger", "mobile-app", "docs", "agentbox", "pigment-oracle", "brain", "infra", "research", "data-pipeline", "calendar", "voice-notes"];
const TASKS = [
  "Fix the login redirect", "Weekly report", "Tests green", "Refactor the router", "Release notes for 0.7", "Tidy the README",
  "Find the slow query", "Ship the iPad layout", "Review PR #41", "Count the stock", "Make the book cover", "Chapter 3 draft",
  "Bump the version", "Check the backups", "Draft the newsletter", "Fix rounding", "Index the vault", "Wire the webhook",
  "Port the CLI to Bun", "Clean up old branches", "Answer the shop chat", "Rain levels for Loei", "Resize the hero image",
];
export const DEMO_MAX = 400;

// mulberry32: small, fast, the same numbers for the same seed
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const demoId = (i: number) => `0ff1ce00-0000-4000-8000-${i.toString(16).padStart(12, "0")}`;
export const isDemoId = (id: string) => id.startsWith("0ff1ce00-0000-4000-8000-");

export function demoFleet(n: number, now: number): { sessions: SessionLike[]; herdr: AgentLike[]; working: string[]; waiting: string[]; keep: Record<string, KeepEntry> } {
  const count = Math.max(1, Math.min(DEMO_MAX, Math.round(n)));
  const r = rng(20261207);
  // some rooms are busy, most hold a few cats
  const weights = ROOMS.map((_, i) => 1 / (1 + i * 0.35));
  const total = weights.reduce((a, b) => a + b, 0);
  const sessions: SessionLike[] = [];
  const herdr: AgentLike[] = [];
  const working: string[] = [];
  const waiting: string[] = [];
  const keep: Record<string, KeepEntry> = {};
  const day = Math.floor(now / 86_400_000) * 86_400_000; // times move once a day, not every tick
  for (let i = 0; i < count; i++) {
    // who it is: the same draws every time, whatever the clock says
    const [roomDraw, ageDraw, taskDraw, periodDraw, phaseDraw, livelyDraw, chatDraw] = [r(), r(), r(), r(), r(), r(), r()];
    let pick = roomDraw * total;
    let room = 0;
    while (room < ROOMS.length - 1 && (pick -= weights[room]) > 0) room++;
    const id = demoId(i);
    const cwd = `/demo/${ROOMS[room]}`;
    const age = Math.floor(ageDraw * 3 * 86_400_000);
    sessions.push({ sessionId: id, cwd, createdAt: day - age - 3_600_000, lastModified: day - Math.floor(age / 3), customTitle: TASKS[Math.floor(taskDraw * TASKS.length)] });
    // what it does now: a slot of its own length, a fresh draw each slot
    const period = 9 + periodDraw * 24;
    const slot = Math.floor((now / 1000 + phaseDraw * period) / period);
    const mood = rng((i + 1) * 7919 + slot * 104729)();
    const state = livelyDraw < 0.75 ? (mood < 0.08 ? "need" : mood < 0.38 ? "work" : mood < 0.62 ? "idle" : mood < 0.78 ? "sleep" : "off") : mood < 0.5 ? "sleep" : "off"; // a quarter of the fleet mostly sleeps
    const p = `w${room + 1}:p${i + 1}`;
    if (state === "need") (waiting.push(id), herdr.push({ sessionId: id, pane: p, status: "blocked", cwd }));
    else if (state === "work") (chatDraw < 0.7 ? herdr.push({ sessionId: id, pane: p, status: "working", cwd }) : working.push(id));
    else if (state === "idle") herdr.push({ sessionId: id, pane: p, status: "idle", cwd });
    else if (state === "sleep") keep[id] = mood < 0.7 ? { sleep: "adhoc" } : mood < 0.74 ? { sleep: "short" } : { sleep: "longrun", state: "slept" };
  }
  return { sessions, herdr, working, waiting, keep };
}
