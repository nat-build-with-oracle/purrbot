// A bot's brain: its ψ/ notes made searchable by meaning with maw brain (maw-brain-plugin, local only;
// EmbeddingGemma on this machine). Built at the end of an awakening, rebuilt on demand. Before a chat turn,
// purrbot searches the brain with the user's message and hands the hits to Claude Code as context.
// Whether a bot uses its brain is kept in its folder: .purrbot/bot.json { "brain": false } turns it off.
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { baseEnv } from "./env";
import { dlog } from "./debug";

const MAW = Bun.which("maw") ?? "maw";
const MIN_SCORE = 0.25; // weaker hits are noise for a short brain

export type BrainStatus = { here?: boolean; project: boolean; built: boolean; on: boolean; points?: number; builtAt?: string; seconds?: number; port?: number };
export type Recall = { brain: string; where: string; score: number; text: string };

function botFile(cwd: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(join(cwd, ".purrbot", "bot.json"), "utf8"));
  } catch {
    return {};
  }
}

export function brainStatus(cwd: string): BrainStatus {
  let meta: { last_build?: { built?: string; points?: number; total_seconds?: number }; serve?: { port?: number } } | null = null;
  try {
    meta = JSON.parse(readFileSync(join(cwd, ".brain", "brain.json"), "utf8"));
  } catch {}
  const built = Boolean(meta?.last_build?.points);
  return {
    here: existsSync(cwd),
    project: Boolean(meta),
    built,
    on: built && botFile(cwd).brain !== false,
    points: meta?.last_build?.points,
    builtAt: meta?.last_build?.built,
    seconds: meta?.last_build?.total_seconds,
    port: meta?.serve?.port,
  };
}

// Notes written or changed since the last build (what a rebuild would add): .md files under the brain's inputs
// (.brain/brain.json "inputs", usually ψ) newer than last_build.built. Cached a minute per folder; a big vault
// is walked in the background and answered from the last count.
const pendingCache = new Map<string, { at: number; built: string; n: number; newest?: string }>();
export function brainPending(cwd: string): { pending: number; newest?: string } | null {
  let meta: { inputs?: string[]; last_build?: { built?: string } } | null = null;
  try {
    meta = JSON.parse(readFileSync(join(cwd, ".brain", "brain.json"), "utf8"));
  } catch {
    return null;
  }
  const built = meta?.last_build?.built;
  if (!built) return null;
  const c = pendingCache.get(cwd);
  if (c && c.built === built && Date.now() - c.at < 60_000) return { pending: c.n, newest: c.newest };
  const since = Date.parse(built.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  let n = 0, newestT = 0, newest: string | undefined;
  for (const input of meta?.inputs?.length ? meta.inputs : ["ψ"]) {
    let root = join(cwd, input);
    if (!existsSync(root)) continue;
    try {
      root = realpathSync(root); // ψ is often a symlink to a vault; links inside it (ψ/learn/*/origin = whole repos) are not followed
    } catch {}
    for (const f of new Bun.Glob("**/*.md").scanSync({ cwd: root, followSymlinks: false, onlyFiles: true })) {
      try {
        const t = statSync(join(root, f)).mtimeMs;
        if (t > since) {
          n++;
          if (t > newestT) (newestT = t), (newest = join(input, f));
        }
      } catch {}
    }
  }
  pendingCache.set(cwd, { at: Date.now(), built, n, newest });
  return { pending: n, newest };
}

// What the brain holds, from maw brain's own files (.brain/insight.json + meta.json): counts, model, days, rooms,
// topics with their keywords. The View scene plays it as a scan on the right.
export function brainOverview(cwd: string) {
  const read = (f: string) => {
    try {
      return JSON.parse(readFileSync(join(cwd, ".brain", f), "utf8"));
    } catch {
      return null;
    }
  };
  const ins = read("insight.json"), meta = read("meta.json"), cfg = read("brain.json");
  if (!ins?.overview) return null;
  const o = ins.overview;
  return {
    inputs: (cfg?.inputs as string[] | undefined) ?? ["ψ"],
    model: meta?.model as string | undefined,
    counts: o.counts as { points: number; rooms: number; links_unique: number; embed_rate?: number; total_seconds?: number },
    firstDay: o.first_day as string, lastDay: o.last_day as string, activeDays: o.active_days as number,
    sameRoom: o.stats?.links_same_room as number | undefined, randomSameRoom: o.stats?.random_same_room as number | undefined,
    rooms: ((o.top_rooms_by_chunks ?? []) as [string, number][]).slice(0, 6),
    topics: ((ins.topics ?? []) as { label: string; keywords: string[]; chunks: number }[]).slice(0, 5).map((t) => ({ label: t.label, keywords: t.keywords.slice(0, 6), chunks: t.chunks })),
    noise: o.noise_chunks as number | undefined,
  };
}

export function setBrainOn(cwd: string, on: boolean) {
  mkdirSync(join(cwd, ".purrbot"), { recursive: true });
  writeFileSync(join(cwd, ".purrbot", "bot.json"), JSON.stringify({ ...botFile(cwd), brain: on }, null, 2));
  return brainStatus(cwd);
}

async function run(args: string[], cwd: string, timeoutMs: number, onLine?: (line: string) => void) {
  const p = Bun.spawn([MAW, "brain", ...args], { cwd, env: baseEnv(), stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), timeoutMs);
  // read both streams line by line, so a caller can show the build as it happens
  const read = async (stream: ReadableStream<Uint8Array>) => {
    let all = "", rest = "";
    const dec = new TextDecoder();
    for await (const chunk of stream) {
      const text = dec.decode(chunk, { stream: true });
      all += text;
      const lines = (rest + text).split(/\r?\n|\r/);
      rest = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) onLine?.(l);
    }
    if (rest.trim()) onLine?.(rest);
    return all;
  };
  const [out, err, code] = await Promise.all([read(p.stdout), read(p.stderr), p.exited]);
  clearTimeout(timer);
  return { out, err, code };
}

// A newborn has only a few notes and maw brain needs at least 6 chunks for a map, so purrbot writes where the
// bot comes from as its first memory: one section per fact (and one per teammate).
export type Seed = { name: string; title?: string; folder: string; model?: string; team?: string; mates?: { name: string; title?: string }[] };
function writeOrigin(seed: Seed) {
  const dir = join(seed.folder, "ψ", "memory");
  mkdirSync(dir, { recursive: true });
  const f = join(dir, "origin.md");
  if (existsSync(f)) return;
  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    `# Where ${seed.name} comes from`,
    `## Made by purrbot`,
    `purrbot created ${seed.name} on ${date} and ran its awakening in this folder with Claude Code.`,
    `## My folder`,
    `I live in ${seed.folder}. My sessions start here, and my memory is the ψ folder here.`,
    `## My job`,
    seed.title ? `My title is ${seed.title}.` : `My job is written in my soul (ψ/memory/resonance).`,
    `## My model`,
    `I run on Claude Code with ${seed.model ? `the ${seed.model} model` : "the default model chosen in purrbot"}.`,
    `## My brain`,
    `My notes are searchable by meaning with maw brain. Before a chat turn purrbot looks up what I already know and gives it to me.`,
    ...(seed.team ? [`## My team`, `I am part of ${seed.team}.`] : []),
    ...(seed.mates ?? []).flatMap((m) => [`## Teammate: ${m.name}`, `${m.name}${m.title ? ` works as ${m.title}` : " is on my team"}.`]),
  ];
  writeFileSync(f, lines.join("\n") + "\n");
}

// Where a bot's notes really are. A workspace bot often points at a sandbox folder with an empty ψ/, and
// the ghq tree can hold several repos of the same name (an empty mirror next to the real one), so every
// candidate ψ/ is measured and the one with the most notes wins.
export type Source = { path: string; repo: string; notes: number; bytes: number };
export function brainSources(folder: string, name: string): Source[] {
  const base = folder.replace(/\/+$/, "").split("/").pop() ?? "";
  const slug = name.toLowerCase().replace(/\s+oracle$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const want = new Set([base, slug ? `${slug}-oracle` : ""].filter(Boolean));
  const repos = new Set<string>([folder]);
  const g = Bun.spawnSync(["ghq", "list", "-p"], { stdout: "pipe", stderr: "pipe", env: baseEnv() });
  for (const line of g.stdout.toString().split("\n")) if (want.has(line.split("/").pop() ?? "")) repos.add(line.trim());
  const seen = new Set<string>(), out: Source[] = [];
  for (const repo of repos) {
    const psi = join(repo, "ψ");
    if (!existsSync(psi)) continue;
    let real = psi;
    try {
      real = realpathSync(psi);
    } catch {}
    if (seen.has(real)) continue;
    seen.add(real);
    let notes = 0;
    for (const _ of new Bun.Glob("**/*.md").scanSync({ cwd: real, followSymlinks: true, onlyFiles: true })) if (++notes >= 200_000) break;
    const du = Bun.spawnSync(["du", "-sk", real], { stdout: "pipe", stderr: "pipe" });
    out.push({ path: real, repo, notes, bytes: Number(du.stdout.toString().split(/\s/)[0] || 0) * 1024 });
  }
  return out.sort((a, b) => b.notes - a.notes);
}

const human = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);

export async function brainBuild(seed: Seed, onLine?: (line: string) => void): Promise<BrainStatus & { log: string[] }> {
  const log: string[] = [];
  if (!existsSync(seed.folder)) throw new Error(`this bot's folder is not on this machine: ${seed.folder}`);
  const sources = brainSources(seed.folder, seed.name);
  for (const [i, src] of sources.entries()) onLine?.(`source ${i === 0 ? "✓" : "·"} ${src.path}  (${src.notes.toLocaleString()} notes, ${human(src.bytes)})`);
  const own = join(seed.folder, "ψ");
  const best = sources[0] && sources[0].notes > 3 ? sources[0] : null;
  const input = best && best.repo !== seed.folder ? best.path : "ψ";
  if (input === "ψ") writeOrigin(seed); // the seed note only ever goes into the bot's own folder, never into another repo
  onLine?.(input === "ψ" ? `reading ${own}` : `reading the real notes at ${input}`);
  const meta = join(seed.folder, ".brain", "brain.json");
  let current: string[] = [];
  try {
    current = JSON.parse(readFileSync(meta, "utf8")).inputs ?? [];
  } catch {}
  if (!existsSync(meta) || current.join() !== input) {
    const r = await run(["init", `--name=${seed.name}`, `--input=${input}`, "--kind=md", ...(existsSync(meta) ? ["--force"] : [])], seed.folder, 30_000, onLine);
    log.push(...r.out.trim().split("\n").slice(0, 1));
    if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop() || "maw brain init failed");
  }
  // scan first, so a big ψ/ shows what is being read (maw brain prints nothing until it has read everything)
  if (onLine) {
    let n = 0;
    const glob = new Bun.Glob("**/*.md");
    for await (const f of glob.scan({ cwd: input === "ψ" ? own : input, followSymlinks: true, onlyFiles: true, dot: false })) {
      n++;
      if (n <= 400 || n % 100 === 0) onLine(`scan: ${f}`);
    }
    onLine(`scan: ${n} markdown files in ψ/`);
  }
  const t0 = Date.now();
  const r = await run(["build"], seed.folder, 900_000, onLine);
  const tail = (r.out + r.err).trim().split("\n");
  log.push(...tail.filter((l) => /chunks|topics|islands|brain ->/.test(l)).slice(0, 4));
  dlog("app.brain.build", null, { folder: seed.folder, code: r.code, ms: Date.now() - t0 });
  if (r.code !== 0) {
    const few = tail.find((l) => /too few for a map/.test(l));
    throw new Error(few ? `${few.replace(/^.*?(only \d+ chunks)/, "$1")}: this bot has almost no notes yet. Talk to it, or awaken it, and build again.` : tail.pop() || "maw brain build failed");
  }
  return { ...brainStatus(seed.folder), log };
}

export async function brainSearch(cwd: string, q: string, k = 5): Promise<{ hits: Recall[]; ms: number }> {
  const t0 = Date.now();
  const r = await run(["search", q.slice(0, 1000), "--json", `--k=${k}`], cwd, 20_000);
  if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop() || "maw brain search failed");
  const body = JSON.parse(r.out) as { hits?: Recall[] };
  return { hits: (body.hits ?? []).filter((h) => h.score >= MIN_SCORE).map(({ brain, where, score, text }) => ({ brain, where, score, text })), ms: Date.now() - t0 };
}

// What goes to Claude Code with the turn.
export function recallPrompt(hits: Recall[]) {
  if (!hits.length) return "";
  return [
    "## What you remember",
    "These notes come from your own brain (your ψ folder, searched by meaning for this message). Use them only where they help; quote numbers exactly.",
    ...hits.map((h) => `### ${h.where} (score ${h.score.toFixed(2)})\n${h.text}`),
  ].join("\n\n");
}

// The brain's real shape, for drawing it: each note's 3D position (xyz.f32, about ±100) and its nearest
// neighbours by meaning (knn.u32 with their cosine in knn_cos.f16), plus the first line of each note.
export function brainGraph(cwd: string) {
  const dir = join(cwd, ".brain");
  const f32 = (n: string) => new Float32Array(readFileSync(join(dir, n)).buffer.slice(0));
  const xyz = f32("xyz.f32");
  const n = Math.floor(xyz.length / 3);
  let knn: Uint32Array | null = null, cos: Float32Array | null = null;
  try {
    const b = readFileSync(join(dir, "knn.u32"));
    knn = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const c = readFileSync(join(dir, "knn_cos.f16"));
    const h = new Uint16Array(c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength));
    cos = Float32Array.from(h, (v) => {
      const s = v & 0x8000 ? -1 : 1, e = (v >> 10) & 0x1f, m = v & 0x3ff;
      return e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? 0 : s * 2 ** (e - 15) * (1 + m / 1024);
    });
  } catch {}
  const k = knn ? Math.floor(knn.length / Math.max(1, n)) : 0;
  // a big brain is drawn from an even sample (the popup is a picture, not the map): at most `max` points
  const max = 500;
  const step = n > max ? n / max : 1;
  const pick = Array.from({ length: Math.min(n, max) }, (_, i) => Math.floor(i * step));
  const at = new Map(pick.map((p, i) => [p, i]));
  const points = pick.map((i) => [xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]]);
  const links: [number, number, number][] = [];
  for (const i of pick)
    for (let j = 0; j < k && knn; j++) {
      const t = knn[i * k + j];
      const a = at.get(i), b = at.get(t);
      if (a !== undefined && b !== undefined && a < b) links.push([a, b, cos ? cos[i * k + j] : 0.5]);
    }
  // what each drawn point is: its room (meta.json groups via grp.u32), so the map can say it on hover
  let rooms: string[] = [], grp: number[] = [];
  try {
    const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { groups?: { title: string }[] };
    rooms = (meta.groups ?? []).map((x) => x.title);
    const gb = readFileSync(join(dir, "grp.u32"));
    const ga = new Uint32Array(gb.buffer.slice(gb.byteOffset, gb.byteOffset + gb.byteLength));
    grp = pick.map((i) => ga[i] ?? 0);
  } catch {}
  return { n: points.length, total: n, points, links, ids: pick, grp, rooms };
}

// one memory of the map: maw brain keeps the text in shards (.brain/p/<i / shard>.json), each entry
// [t0, t1, _, [[t, title, text, _], ...]]
export function brainNode(cwd: string, i: number) {
  const dir = join(cwd, ".brain");
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { shard?: number; groups?: { title: string }[] };
  const shard = meta.shard ?? 64;
  const rows = JSON.parse(readFileSync(join(dir, "p", `${Math.floor(i / shard)}.json`), "utf8")) as [number, number, unknown, [number, string, string, unknown][]][];
  const row = rows[i % shard];
  if (!row) return null;
  const parts = row[3] ?? [];
  let room: string | undefined;
  try {
    const gb = readFileSync(join(dir, "grp.u32"));
    room = meta.groups?.[new Uint32Array(gb.buffer.slice(gb.byteOffset, gb.byteOffset + gb.byteLength))[i]]?.title;
  } catch {}
  return { i, room, title: parts[0]?.[1], text: parts.map((x) => x[2]).join("\n").slice(0, 600), at: row[0] ? new Date(row[0]).toISOString().slice(0, 10) : undefined };
}


// What the bot remembered, kept per session (~/.config/purrbot/recall/<session>.jsonl), so the "Remembered N notes"
// bar is still there when the conversation is loaded again (it lived only in the live stream: 2026-11-29 EP5).
const RECALL_DIR = join(homedir(), ".config", "purrbot", "recall");
export function saveRecall(session: string, prompt: string, r: { ms: number; hits: Recall[] }) {
  try {
    mkdirSync(RECALL_DIR, { recursive: true });
    appendFileSync(join(RECALL_DIR, `${session.replace(/[^0-9a-f-]/gi, "")}.jsonl`),
      JSON.stringify({ at: Date.now(), prompt: prompt.slice(0, 200), ms: r.ms, hits: r.hits.map((h) => ({ where: h.where, score: h.score, text: h.text.slice(0, 400) })) }) + "\n");
  } catch {}
}
export function loadRecall(session: string): { prompt: string; ms: number; hits: { where: string; score: number; text: string }[] }[] {
  const f = join(RECALL_DIR, `${session.replace(/[^0-9a-f-]/gi, "")}.jsonl`);
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
