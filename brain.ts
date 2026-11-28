// A bot's brain: its ψ/ notes made searchable by meaning with maw brain (maw-brain-plugin, local only;
// EmbeddingGemma on this machine). Built at the end of an awakening, rebuilt on demand. Before a chat turn,
// purrbot searches the brain with the user's message and hands the hits to Claude Code as context.
// Whether a bot uses its brain is kept in its folder: .purrbot/bot.json { "brain": false } turns it off.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseEnv } from "./env";
import { dlog } from "./debug";

const MAW = Bun.which("maw") ?? "maw";
const MIN_SCORE = 0.25; // weaker hits are noise for a short brain

export type BrainStatus = { project: boolean; built: boolean; on: boolean; points?: number; builtAt?: string; seconds?: number; port?: number };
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
    project: Boolean(meta),
    built,
    on: built && botFile(cwd).brain !== false,
    points: meta?.last_build?.points,
    builtAt: meta?.last_build?.built,
    seconds: meta?.last_build?.total_seconds,
    port: meta?.serve?.port,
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

export async function brainBuild(seed: Seed, onLine?: (line: string) => void): Promise<BrainStatus & { log: string[] }> {
  const log: string[] = [];
  writeOrigin(seed);
  if (!existsSync(join(seed.folder, ".brain", "brain.json"))) {
    const r = await run(["init", `--name=${seed.name}`, "--input=ψ", "--kind=md"], seed.folder, 30_000, onLine);
    log.push(...r.out.trim().split("\n").slice(0, 1));
    if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").pop() || "maw brain init failed");
  }
  // scan first, so a big ψ/ shows what is being read (maw brain prints nothing until it has read everything)
  if (onLine) {
    let n = 0;
    const glob = new Bun.Glob("**/*.md");
    for await (const f of glob.scan({ cwd: join(seed.folder, "ψ"), followSymlinks: true, onlyFiles: true, dot: false })) {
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
  if (r.code !== 0) throw new Error(tail.pop() || "maw brain build failed");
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
  return { n: points.length, total: n, points, links };
}
