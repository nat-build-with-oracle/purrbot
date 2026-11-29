// Awaken: a full-screen scene for a bot's birth, like a hero crossing into the world in a game cutscene.
//   0.0s  warp: the camera is thrown through streaks of light pouring out of a rift in the sky
//   1.3s  the rift hangs open over a sigil circle that draws itself on the ground
//   1.6s  a pillar of light drops from the rift onto the circle
//   2.2s  the bot's body comes through in pieces (its own face, cut 8x8) that spiral down and lock together
//   3.9s  the body charges: lightning, the circle burns brighter, the camera shakes
//   4.5s  burst: white flash, shockwaves along the ground, sparks; the rift closes; the bot stands whole
//         inside a rising aura, embers drifting up, and its name is written under it
// Three.js with bloom. Click or Enter continues once the bot exists; Esc skips at any time.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { coatFor } from "./cat";

const T = { warp: 0, rift: 1.3, beam: 1.6, assemble: 2.2, charge: 3.9, burst: 6.4, reveal: 6.5, title: 7.0, ready: 7.6 };
const FINALE = T.charge - 0.6; // scene time where the finale (power-up) starts: 3.1 s before the burst
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
// extra brightness of the body: builds through the charge, falls back to normal 0.5 s after the burst
const bright = (t: number) => 0.25 * (t < T.burst ? span(t, T.charge, T.burst) : Math.max(0, 1 - (t - T.burst) / 0.5));
const easeBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

// An icon with a plain background in its corners (black or white, outside its own rounded shape) showed those
// corners as black squares once cut into pieces (Nat 2026-11-29). Flood from the 4 corners through pixels close to
// the corner colour and make them transparent; the picture itself is untouched (stops at the first other colour).
function clearEdgeBackground(g: CanvasRenderingContext2D, n: number) {
  const im = g.getImageData(0, 0, n, n), d = im.data;
  const seen = new Uint8Array(n * n);
  for (const [cx, cy] of [[20, 20], [n - 21, 20], [20, n - 21], [n - 21, n - 21]]) {
    const i0 = (cy * n + cx) * 4;
    if (d[i0 + 3] < 10) continue;
    const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2];
    const plain = (r0 < 40 && g0 < 40 && b0 < 40) || (r0 > 235 && g0 > 235 && b0 > 235);
    if (!plain) continue;
    const stack = [cy * n + cx];
    while (stack.length) {
      const p = stack.pop()!;
      if (seen[p]) continue;
      seen[p] = 1;
      const k = p * 4;
      if (d[k + 3] === 0) continue;
      if (Math.abs(d[k] - r0) + Math.abs(d[k + 1] - g0) + Math.abs(d[k + 2] - b0) > 60) continue;
      d[k + 3] = 0;
      const x = p % n, y = (p / n) | 0;
      if (x > 0) stack.push(p - 1);
      if (x < n - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - n);
      if (y < n - 1) stack.push(p + n);
    }
  }
  g.putImageData(im, 0, 0);
}

// The bot's face as a texture: its own icon when it has one, else its cat drawn large.
async function faceTexture(icon: string | undefined, folder: string): Promise<THREE.Texture> {
  const coat = coatFor(folder);
  // the same cat as cat.tsx, as a plain SVG string
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="512" height="512"><path d="M6 35V13.5L4.5 4.5l9 6h13l9-6L34 13.5V35a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3Z" fill="${coat}"/><ellipse cx="14.5" cy="23" rx="2.4" ry="3" fill="#161210"/><ellipse cx="25.5" cy="23" rx="2.4" ry="3" fill="#161210"/><circle cx="15.3" cy="22" r=".9" fill="#fff" opacity=".85"/><circle cx="26.3" cy="22" r=".9" fill="#fff" opacity=".85"/><path d="M18.6 28.2h2.8L20 29.8Z" fill="#161210" opacity=".75"/></svg>`;
  const src = icon ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode().catch(() => {});
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.save();
  g.beginPath();
  g.roundRect(16, 16, 480, 480, 120);
  g.clip();
  g.drawImage(img, 16, 16, 480, 480);
  g.restore();
  clearEdgeBackground(g, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Synthesised score: a rumble and a rising chord under the descent, a boom at the burst, shimmer after.
// The cue: an ACE-Step 1.5 track made for this scene on GB300, its impact at 4.5 s (the burst).
// linear: plays straight through, the scene runs on plain time.
// follow: the scene waits for a real run, so after the intro the music holds on a loop of its quieter part;
//         finale() then jumps to 3.3 s so the impact lands on the burst (the finale reaches it 1.2 s later).
// versioned names: /awaken/* was served immutable for a year, so a changed file under the same name never reached the browser
const CUE = { url: "/awaken/awaken.mp3?v=2", powerup: "/awaken/powerup.mp3?v=2", wait: "/awaken/wait-loop-v3.m4a", introEnd: 3.2 };
type Score = { stop: () => void; finale: () => void; setKey: (k: number) => void };
// several bots can awaken at once (several people, several tabs): the waiting loop starts in a random key and the
// person watching can move it (the "key" pill at the bottom), so two loops together sound like two parts, not
// one song doubled. Only the loop moves (detune also changes speed a little); the intro and the burst stay in time.
export const randomLoopKey = () => [0, 2, -2, 3, -3, 4, -4, 5, -5][Math.floor(Math.random() * 9)];
function playScore(mode: "linear" | "follow", startKey = 0): Score {
  let key = startKey;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return { stop: () => {}, finale: () => {}, setKey: () => {} };
  const ac = new AC();
  const out = ac.createGain();
  out.gain.value = 0.85;
  out.connect(ac.destination);
  let buf: AudioBuffer | null = null, pow: AudioBuffer | null = null, wait: AudioBuffer | null = null, cur: AudioBufferSourceNode | null = null, curGain: GainNode | null = null;
  let loopSrc: AudioBufferSourceNode | null = null, loopGain: GainNode | null = null;
  // the waiting bed: a buffer made to repeat with no seam (wait-loop-make.py), faded in under the end of the intro
  const startLoop = () => {
    if (!wait || stopped || finaled || loopSrc) return;
    const now = ac.currentTime;
    loopSrc = ac.createBufferSource();
    loopSrc.buffer = wait;
    loopSrc.loop = true;
    loopSrc.detune.value = key * 100;
    loopGain = ac.createGain();
    loopGain.gain.setValueAtTime(0, now);
    loopGain.gain.linearRampToValueAtTime(0.8, now + 1.2);
    loopSrc.connect(loopGain).connect(out);
    loopSrc.start(now);
    if (curGain) curGain.gain.setTargetAtTime(0, now + 0.3, 0.35); // the intro fades out as the bed comes in
  };
  let finaled = false, stopped = false, synth: null | (() => void) = null, holdTimer = 0;
  const play = (offset: number, loop = false, gain = 1) => {
    if (!buf || stopped) return;
    const now = ac.currentTime;
    if (cur && curGain) {
      curGain.gain.setTargetAtTime(0, now, 0.05); // short crossfade, no click
      cur.stop(now + 0.3);
    }
    const src = ac.createBufferSource();
    const g = ac.createGain();
    src.buffer = buf;
    src.loop = loop;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.08);
    src.connect(g).connect(out);
    src.start(now, offset);
    cur = src;
    curGain = g;
  };
  fetch(CUE.wait)
    .then((r) => r.arrayBuffer())
    .then((a) => ac.decodeAudioData(a))
    .then((b) => (wait = b))
    .catch(() => {});
  fetch(CUE.powerup)
    .then((r) => r.arrayBuffer())
    .then((a) => ac.decodeAudioData(a))
    .then((b) => (pow = b))
    .catch(() => {});
  fetch(CUE.url)
    .then((r) => r.arrayBuffer())
    .then((a) => ac.decodeAudioData(a))
    .then((b) => {
      buf = b;
      if (stopped || finaled) return;
      play(0);
      holdTimer = window.setTimeout(startLoop, (CUE.introEnd - 0.8) * 1000);
    })
    .catch(() => (synth = mode === "linear" ? playSynth() : null));
  return {
    setKey: (k: number) => {
      key = k;
      if (loopSrc) loopSrc.detune.setTargetAtTime(k * 100, ac.currentTime, 0.08); // a quick glide, no click
    },
    finale: () => {
      if (finaled) return;
      finaled = true;
      clearTimeout(holdTimer);
      const now = ac.currentTime;
      if (curGain) curGain.gain.setTargetAtTime(0, now + 0.4, 0.6); // the music bows out under the power-up
      if (cur) cur.stop(now + 3.5);
      if (loopGain) loopGain.gain.setTargetAtTime(0, now + 0.2, 0.7);
      if (loopSrc) loopSrc.stop(now + 4);
      if (pow && !stopped) {
        const src = ac.createBufferSource();
        src.buffer = pow;
        src.connect(out);
        src.start(now);
      }
    },
    stop: () => {
      stopped = true;
      clearTimeout(holdTimer);
      synth?.();
      out.gain.setTargetAtTime(0, ac.currentTime, 0.15);
      setTimeout(() => ac.close().catch(() => {}), 600);
    },
  };
}

function playSynth() {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return () => {};
  const ac = new AC();
  const out = score(ac);
  return () => {
    out.gain.setTargetAtTime(0, ac.currentTime, 0.15);
    setTimeout(() => ac.close().catch(() => {}), 600);
  };
}

// The score itself, on any audio context (live, or offline to render it to a file for a video).
function score(ac: BaseAudioContext) {
  const out = ac.createGain();
  out.gain.value = 0.32;
  out.connect(ac.destination);
  const now = ac.currentTime;
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // rumble
  const rumble = ac.createBufferSource();
  rumble.buffer = noiseBuf;
  rumble.loop = true;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(90, now);
  lp.frequency.exponentialRampToValueAtTime(900, now + T.burst);
  const rg = ac.createGain();
  rg.gain.setValueAtTime(0.0001, now);
  rg.gain.exponentialRampToValueAtTime(0.9, now + T.burst - 0.05);
  rg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 0.4);
  rumble.connect(lp).connect(rg).connect(out);
  rumble.start(now);
  rumble.stop(now + T.burst + 0.5);
  // rising chord (detuned saws through an opening filter)
  const chordF = ac.createBiquadFilter();
  chordF.type = "lowpass";
  chordF.frequency.setValueAtTime(200, now);
  chordF.frequency.exponentialRampToValueAtTime(4000, now + T.burst);
  const cg = ac.createGain();
  cg.gain.setValueAtTime(0.0001, now);
  cg.gain.exponentialRampToValueAtTime(0.18, now + T.burst);
  cg.gain.exponentialRampToValueAtTime(0.06, now + T.burst + 1.5);
  cg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 4);
  chordF.connect(cg).connect(out);
  for (const [f, det] of [[110, -8], [110, 7], [164.8, 0], [220, -5], [277.2, 6], [329.6, 0]]) {
    const o = ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f / 2, now);
    o.frequency.exponentialRampToValueAtTime(f, now + T.burst);
    o.detune.value = det;
    o.connect(chordF);
    o.start(now);
    o.stop(now + T.burst + 4.2);
  }
  // boom
  const boom = ac.createOscillator();
  boom.type = "sine";
  boom.frequency.setValueAtTime(140, now + T.burst);
  boom.frequency.exponentialRampToValueAtTime(32, now + T.burst + 1.2);
  const bg = ac.createGain();
  bg.gain.setValueAtTime(0.0001, now);
  bg.gain.setValueAtTime(1.1, now + T.burst);
  bg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 1.6);
  boom.connect(bg).connect(out);
  boom.start(now + T.burst);
  boom.stop(now + T.burst + 1.7);
  const crack = ac.createBufferSource();
  crack.buffer = noiseBuf;
  const kg = ac.createGain();
  kg.gain.setValueAtTime(0.0001, now);
  kg.gain.setValueAtTime(0.7, now + T.burst);
  kg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 0.7);
  crack.connect(kg).connect(out);
  crack.start(now + T.burst);
  // shimmer
  for (let i = 0; i < 7; i++) {
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.value = 880 * 2 ** ([0, 4, 7, 11, 12, 16, 19][i] / 12);
    const g = ac.createGain();
    const t0 = now + T.reveal + i * 0.09;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + 1.9);
  }
  return out;
}

// For recording a video of the scene: the score rendered offline as a 16-bit mono WAV, base64.
export async function scoreWav(seconds = 9): Promise<string> {
  const rate = 44100;
  const ac = new OfflineAudioContext(1, rate * seconds, rate);
  score(ac);
  const buf = await ac.startRendering();
  const pcm = buf.getChannelData(0);
  const bytes = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => bytes.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); bytes.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
  str(36, "data"); bytes.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  let bin = "";
  const u8 = new Uint8Array(bytes.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

// One line of the real Claude Code run shown in the terminal over the scene.
export type AwakenLine = { kind: "cmd" | "ok" | "err" | "think" | "say" | "sys"; text: string };

// The real work behind the ceremony: Claude Code in the bot's folder, its tool calls as they happen.
function AwakenTerminal({ lines, folder, done }: { lines: AwakenLine[]; folder: string; done: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" });
  }, [lines]);
  // which engine really runs it (Nat 2026-11-29: "this what engine?"): the folder's choice, else Settings, else claude -p
  const [engine, setEngine] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([fetch("/api/prefs").then((r) => r.json()).catch(() => ({})), fetch("/api/config").then((r) => r.json()).catch(() => ({}))]).then(
      ([p, c]: [{ engine?: Record<string, string> }, { engine?: string }]) => {
        const e = p.engine?.[folder] || c.engine || "cli";
        setEngine({ cli: "claude -p", pool: "SDK pool", oneshot: "SDK one-shot", omp: "omp" }[e] ?? e);
      },
    );
  }, [folder]);
  const color = { cmd: "text-[#ffd76a]", ok: "text-[#9fe39a]", err: "text-[#ff9b8f]", think: "text-white/45 italic", say: "text-white/90", sys: "text-[#a99cff]" } as const;
  return (
    <div className="pointer-events-auto absolute top-6 right-6 w-[min(520px,42vw)] animate-[aw-fade_500ms_ease-out_both] overflow-hidden rounded-2xl border border-white/12 bg-[#0b0910]/85 font-mono text-[12px] leading-[1.55] text-white/80 shadow-[0_20px_60px_-20px_rgb(0_0_0/0.8)] [transform:translateZ(0)]">
      <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2 text-[11.5px] text-white/55">
        <span className={`size-2 rounded-full ${done ? "bg-[#4cae6a]" : "animate-pulse bg-[#ffcf4a]"}`} />
        <span className="truncate">{engine ?? "claude"} · awakening in {folder}</span>
        <span className="ml-auto shrink-0">{done ? "done" : "live"}</span>
      </div>
      <div ref={box} className="max-h-[38vh] overflow-y-auto px-3.5 py-2.5">
        {lines.map((l, i) => (
          <div key={i} className={`break-words whitespace-pre-wrap ${color[l.kind]}`}>
            {l.kind === "cmd" ? "$ " : l.kind === "ok" ? "  ✓ " : l.kind === "err" ? "  ✗ " : l.kind === "think" ? "  … " : ""}
            {l.text}
          </div>
        ))}
        {!done && <span className="inline-block h-[1em] w-2 translate-y-0.5 animate-pulse bg-[#ffcf4a]" />}
      </div>
    </div>
  );
}

// The bot talks first: its greeting and questions, and a box to answer (or let it decide).
function AwakenAsk({ name, icon, folder, text, choices, onAnswer }: { name: string; icon?: string; folder: string; text: string; choices?: string[]; onAnswer: (a: string | null) => void }) {
  const [answer, setAnswer] = useState("");
  const [sent, setSent] = useState(false);
  const send = (a: string | null) => {
    if (sent) return;
    setSent(true);
    onAnswer(a);
  };
  return (
    <div className="pointer-events-auto absolute top-6 left-6 w-[min(460px,38vw)] animate-[aw-fade_500ms_ease-out_both] rounded-3xl border border-[#ffcf4a]/30 bg-[#120e08]/90 p-5 text-[#fff6dc] shadow-[0_24px_70px_-20px_rgb(255_190_60/0.35)] [transform:translateZ(0)]">
      <div className="flex items-center gap-2.5">
        {icon ? <img src={icon} alt="" className="size-8 rounded-[28%] object-cover" /> : <span className="grid size-8 place-items-center rounded-[28%] text-[15px] font-bold text-[#1c1107]" style={{ background: coatFor(folder) }}>{name.slice(0, 1)}</span>}
        <p className="text-[13px] font-semibold tracking-[0.04em] text-[#ffcf4a]">{name}</p>
        <span className="ml-auto text-[11.5px] text-white/45">asks you</span>
      </div>
      <p className="mt-3 max-h-[30vh] overflow-y-auto text-[15px] leading-relaxed whitespace-pre-wrap">{text}</p>
      {choices?.length ? (
        // quick select: one click answers (the first is the default)
        <div className="mt-4 flex flex-wrap gap-2">
          {choices.map((c, i) => (
            <button
              key={c}
              type="button"
              disabled={sent}
              onClick={() => send(c)}
              className={`rounded-full border px-4 py-2 text-[14px] font-semibold transition-colors disabled:opacity-40 ${
                i === 0 ? "border-[#ffcf4a] bg-[#ffcf4a]/15 text-[#ffe9a8] hover:bg-[#ffcf4a]/25" : "border-white/20 text-white/85 hover:border-[#ffcf4a]/60 hover:text-white"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        autoFocus
        value={answer}
        disabled={sent}
        onChange={(e) => setAnswer(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing here never skips or finishes the scene
          if (e.key === "Enter" && !e.shiftKey && answer.trim()) (e.preventDefault(), send(answer.trim()));
        }}
        placeholder={choices?.length ? "…or type another" : "Answer here. Enter sends, Shift + Enter for a new line"}
        className={`mt-4 ${choices?.length ? "min-h-[44px]" : "min-h-[86px]"} w-full resize-none rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-[#ffcf4a]/60`}
      />
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" disabled={sent} onClick={() => send(null)} className="rounded-full px-4 py-2 text-[13px] text-white/65 hover:bg-white/10 hover:text-white">
          Decide yourself
        </button>
        <button
          type="button"
          disabled={sent || !answer.trim()}
          onClick={() => send(answer.trim())}
          className="rounded-full bg-[linear-gradient(135deg,#ffe27a,#f5a524)] px-5 py-2 text-[13.5px] font-bold text-[#3a2004] disabled:opacity-40"
        >
          {sent ? "Sent" : "Answer"}
        </button>
      </div>
    </div>
  );
}

export function AwakenScene({
  name,
  title,
  folder,
  icon,
  canFinish,
  onFinish,
  onSkip,
  at,
  log,
  awake = true,
  progress,
  ask,
  bodies,
}: {
  name: string;
  title?: string;
  folder: string;
  icon?: string;
  canFinish: boolean; // the bot exists on disk (the create request came back)
  onFinish: () => void;
  onSkip: () => void;
  at?: number; // freeze the scene at this second (for screenshots of a frame)
  log?: AwakenLine[]; // the real Claude Code run, when there is one
  awake?: boolean; // that run has finished
  progress?: number; // 0..1 of the real run; when given, the assembly follows it and the burst waits for awake
  ask?: { text: string; choices?: string[]; onAnswer: (answer: string | null) => void }; // the bot's questions to its human (choices = quick select)
  bodies?: { icon?: string; folder: string }[]; // Awaken all: one body per bot, on a ring around the beam (Nat: "5 bots should 5 circle")
}) {
  const bodiesKey = (bodies ?? []).map((b) => `${b.folder}|${b.icon ?? ""}`).join(",");
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<"run" | "title" | "ready">("run");
  const flashEl = useRef<HTMLDivElement>(null);
  const shadeEl = useRef<HTMLDivElement>(null);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const skip = useRef(onSkip);
  skip.current = onSkip;
  const dragged = useRef(false); // a drag that spun the ring is not a click that finishes the scene
  const prog = useRef(progress);
  prog.current = progress;
  const doneRef = useRef(awake);
  doneRef.current = awake;
  const ok = useRef(canFinish);
  ok.current = canFinish;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  // the waiting loop's key: random at the start, the person watching can move it
  const [loopKey, setLoopKey] = useState(randomLoopKey);
  const keyRef = useRef(loopKey);
  const scoreRef = useRef<Score | null>(null);
  const moveKey = (d: number) =>
    setLoopKey((k) => {
      const n = Math.max(-6, Math.min(6, k + d));
      keyRef.current = n;
      scoreRef.current?.setKey(n);
      return n;
    });

  useEffect(() => {
    const el = host.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gold = new THREE.Color("#ffcf4a");
    const violet = new THREE.Color("#8a5cff");
    const coat = new THREE.Color(coatFor(folder));
    let disposed = false;
    let raf = 0;
    const score: Score = at !== undefined || location.hash.includes("rec=1") ? { stop: () => {}, finale: () => {}, setKey: () => {} } : playScore(prog.current === undefined ? "linear" : "follow", keyRef.current);
    scoreRef.current = score;
    let finaleCalled = false;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#05040a");
    scene.fog = new THREE.FogExp2("#05040a", 0.03);
    const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
    const look = new THREE.Vector3(0, 2.1, 0); // where the bot stands (its face centre)
    const portalAt = new THREE.Vector3(0, 7.2, -0.6);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.32);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const add = <O extends THREE.Object3D>(o: O) => (scene.add(o), o);
    // the bot itself is drawn after bloom, in its own pass, so a light icon keeps its colours instead of turning white
    const faceScene = new THREE.Scene();
    const addFace = <O extends THREE.Object3D>(o: O) => (faceScene.add(o), o);
    const disposables: { dispose: () => void }[] = [];
    const keep = <D extends { dispose: () => void }>(x: D) => (disposables.push(x), x);

    // a soft round dot, so sparks and stars are not squares
    const dotCanvas = document.createElement("canvas");
    dotCanvas.width = dotCanvas.height = 64;
    const dg = dotCanvas.getContext("2d")!;
    const grad = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    dg.fillStyle = grad;
    dg.fillRect(0, 0, 64, 64);
    const dot = keep(new THREE.CanvasTexture(dotCanvas));

    // stars
    const starGeo = keep(new THREE.BufferGeometry());
    const starPos = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) {
      const r = 40 + Math.random() * 60, th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 1.6 - 0.6);
      starPos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = keep(new THREE.PointsMaterial({ color: "#cfd8ff", size: 0.35, map: dot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    add(new THREE.Points(starGeo, starMat));

    // warp: streaks of light rushing out of the rift past the camera (crossing over from another dimension)
    const W = 520;
    const warpGeo = keep(new THREE.BufferGeometry());
    const warpPos = new Float32Array(W * 6);
    warpGeo.setAttribute("position", new THREE.BufferAttribute(warpPos, 3));
    const warpCol = new Float32Array(W * 6);
    const streaks = Array.from({ length: W }, (_, i) => {
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 7;
      const c = Math.random() < 0.35 ? violet : gold;
      warpCol.set([c.r * 0.2, c.g * 0.2, c.b * 0.2, c.r, c.g, c.b], i * 6);
      return { dir: new THREE.Vector3(Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.9 - 3.5, 12 + Math.random() * 4), off: Math.random(), speed: 0.8 + Math.random() * 0.8 };
    });
    warpGeo.setAttribute("color", new THREE.BufferAttribute(warpCol, 3));
    const warpMat = keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    add(new THREE.LineSegments(warpGeo, warpMat));

    // the rift in the sky: a swirling disc inside a burning ring
    const riftMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uGold: { value: gold }, uViolet: { value: violet } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uOpen; uniform vec3 uGold, uViolet;
          void main(){
            vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
            float R = uOpen;                                   // radius opens from 0 to 1
            float swirl = fbm(vec2(a * 2.0 + r * 6.0 - uTime * 3.0, r * 4.0 - uTime));
            float inside = smoothstep(R, R - 0.08, r);
            float rim = smoothstep(0.06, 0.0, abs(r - R)) * 1.6;
            float core = exp(-r * 4.0 / max(R, 0.01)) * inside;
            float arms = smoothstep(0.45, 0.75, fbm(vec2(a * 3.0 - uTime * 2.0 + r * 9.0, r * 3.0)));
            vec3 col = mix(uViolet * 0.6, uGold, arms) * inside * (0.06 + arms * 0.45) + uGold * rim * 0.9 + mix(uViolet, vec3(1.0), 0.5) * core * 0.25;
            gl_FragColor = vec4(col * step(0.001, R), 1.0);
          }`,
      }),
    );
    const rift = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(6, 6)), riftMat));
    rift.position.copy(portalAt);

    // sigil circle on the ground
    const sigilMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uDraw: { value: 0 }, uPower: { value: 0 }, uColor: { value: gold }, uCoat: { value: coat } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uDraw, uPower; uniform vec3 uColor, uCoat;
          // every edge is one screen pixel soft (fwidth): hard step() edges and sub-pixel lines shimmered as the
          // circle turned, seen from a low angle (the "blinking" after the light came down)
          float aaLine(float dist, float w, float px){ return (1.0 - smoothstep(w, w + px, dist)) * clamp(w / px + 0.35, 0.0, 1.0); }
          float ring(float r, float at, float w){ return aaLine(abs(r - at), w, fwidth(r) * 1.5); }
          void main(){
            vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
            float da = (fwidth(p.x) + fwidth(p.y)) / max(r, 1e-3); // angle change per pixel (fwidth(atan) jumps at the seam)
            float aw = da * 1.5 + 1e-4;
            float sweep = smoothstep(-aw, aw, uDraw * 6.28318 - (a + 3.14159));
            float rot = a + uTime * 0.2, rot2 = a - uTime * 0.3;
            float v = ring(r, 0.92, 0.012) + ring(r, 0.86, 0.006) + ring(r, 0.58, 0.01) + ring(r, 0.30, 0.008);
            float dash = fract(rot2 * 12.0 / 6.28318);
            float dw = da * 12.0 / 6.28318 * 1.5 + 1e-4;
            v += ring(r, 0.72, 0.004) * smoothstep(0.5 - dw, 0.5 + dw, dash) * (1.0 - smoothstep(1.0 - dw, 1.0, dash));
            float tk = abs(fract(rot * 24.0 / 6.28318) - 0.5);
            float tw = da * 24.0 / 6.28318 * 1.5 + 1e-4;
            v += (1.0 - smoothstep(0.06, 0.06 + tw, tk)) * smoothstep(0.86 - fwidth(r), 0.86, r) * (1.0 - smoothstep(0.92, 0.92 + fwidth(r), r)) * 0.6;
            for (int k = 0; k < 6; k++) {
              float ang = float(k) * 1.0472 + uTime * 0.2;
              vec2 d = vec2(cos(ang), sin(ang));
              float dl = abs(dot(p, vec2(-d.y, d.x)) - 0.29);
              v += aaLine(dl, 0.006, fwidth(dl) * 1.5) * (1.0 - smoothstep(0.58, 0.58 + fwidth(r), r)) * 0.8;
            }
            v += smoothstep(0.55, 0.72, noise(vec2(rot * 18.0, 3.0))) * ring(r, 0.79, 0.035) * 0.55;  // rune band, soft threshold
            float glow = exp(-r * 3.2) * (0.25 + uPower * 1.6);
            float cracks = smoothstep(0.75, 0.95, fbm(p * 6.0 + uTime * 0.2)) * uPower * step(r, 0.95);
            vec3 col = mix(uColor, uCoat, 0.25) * (v * sweep * (0.45 + uPower * 1.4) + cracks * 0.9) + uColor * glow * 0.5;
            gl_FragColor = vec4(col * smoothstep(1.0, 0.94, r), 1.0);
          }`,
      }),
    );
    const sigil = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(9, 9)), sigilMat));
    sigil.rotation.x = -Math.PI / 2;
    sigil.position.y = 0.01;

    // pillar of light from the rift to the circle
    const beamMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uDrop: { value: 0 }, uI: { value: 0 }, uColor: { value: gold } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uDrop, uI; uniform vec3 uColor;
          void main(){
            float h = vUv.y;
            float reach = smoothstep(1.0 - uDrop - 0.04, 1.0 - uDrop + 0.04, h);
            float streaks = fbm(vec2(vUv.x * 18.0, h * 3.0 + uTime * 2.6));
            float edge = pow(1.0 - abs(vUv.x - 0.5) * 2.0, 0.5);
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35) * reach * (0.10 + streaks * 0.30) * edge * uI, 1.0);
          }`,
      }),
    );
    const beam = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 0.8, portalAt.y, 48, 1, true)), beamMat));
    beam.position.set(0, portalAt.y / 2, portalAt.z / 2);

    add(new THREE.AmbientLight("#ffffff", 0.3));
    const coreLight = add(new THREE.PointLight(gold, 0, 14, 1.6));
    coreLight.position.copy(look);

    // the body: the bot's face cut into pieces that come through the rift and lock together.
    // Awaken all: one body per bot, standing on a ring around the beam, all assembling at the same time
    const BODIES = bodies && bodies.length > 1 ? bodies : [{ icon, folder }];
    const NB = BODIES.length;
    const RING = NB > 1 ? 1.6 + 0.42 * NB : 0;
    const G = NB > 1 ? 5 : 8, SIZE = NB > 1 ? Math.max(0.75, 2.1 * Math.min(0.7, 2.6 / Math.sqrt(NB) / 2.1)) : 2.1;
    const centers = BODIES.map(() => look.clone());
    // the ring turns: a slow drift, and a mouse / finger drag spins it (Nat: "เอาเมาส์ลาก แล้วหมุนน้องที่ลอยๆ"), with a
    // little momentum after letting go
    let spin = 0, spinV = 0;
    const placeRing = () => {
      if (NB === 1) return;
      BODIES.forEach((_, b) => {
        const a = (b / NB) * Math.PI * 2 + Math.PI / 2 + spin; // the first bot faces the camera
        centers[b].set(Math.cos(a) * RING, look.y + 0.45, Math.sin(a) * RING); // above the title line
      });
    };
    placeRing();
    let dragX: number | null = null;
    const down = (e: PointerEvent) => ((dragX = e.clientX), (dragged.current = false));
    const move = (e: PointerEvent) => {
      if (dragX === null || NB === 1) return;
      const dx = e.clientX - dragX;
      dragX = e.clientX;
      if (Math.abs(dx) > 0) dragged.current = true;
      spin += dx * 0.008;
      spinV = dx * 0.008 * 60;
    };
    const release = () => (dragX = null);
    renderer.domElement.addEventListener("pointerdown", down);
    addEventListener("pointermove", move);
    addEventListener("pointerup", release);
    disposables.push({ dispose: () => (renderer.domElement.removeEventListener("pointerdown", down), removeEventListener("pointermove", move), removeEventListener("pointerup", release)) });
    type Piece = { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; ox: number; oy: number; delay: number; from: THREE.Vector3; spin: THREE.Quaternion; ang: number; c: THREE.Vector3 };
    const pieces: Piece[] = [];
    const faces = BODIES.map((_, b) => {
      const mat = keep(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, color: new THREE.Color(1, 1, 1) }));
      const sp = addFace(new THREE.Sprite(mat));
      sp.position.copy(centers[b]);
      sp.scale.setScalar(SIZE);
      sp.renderOrder = 10;
      return { sp, mat };
    });
    BODIES.forEach((body, b) => faceTexture(body.icon, body.folder).then((tex) => {
      if (disposed) return tex.dispose();
      keep(tex);
      faces[b].mat.map = tex;
      faces[b].mat.needsUpdate = true;
      const cell = SIZE / G, mid = (G - 1) / 2;
      const geo = keep(new THREE.PlaneGeometry(cell * 1.02, cell * 1.02));
      // centre first, edges last: the body builds outward from the heart
      const order = [...Array(G * G).keys()].sort((a, c) => Math.hypot((a % G) - mid, Math.floor(a / G) - mid) - Math.hypot((c % G) - mid, Math.floor(c / G) - mid));
      order.forEach((idx, n) => {
        const gx = idx % G, gy = Math.floor(idx / G);
        const t = tex.clone();
        t.needsUpdate = true;
        t.repeat.set(1 / G, 1 / G);
        t.offset.set(gx / G, 1 - (gy + 1) / G);
        keep(t);
        const mat = keep(new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, depthTest: false, side: THREE.FrontSide }));
        const m = addFace(new THREE.Mesh(geo, mat));
        m.renderOrder = 9;
        // a turn in the screen plane plus a small tilt: never edge-on, never flipped (full 3-axis spins strobed)
        const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 5));
        pieces.push({
          m, mat, spin, ang: Math.random() * Math.PI * 2, c: centers[b],
          ox: (gx + 0.5) * cell - SIZE / 2, oy: SIZE / 2 - (gy + 0.5) * cell,
          delay: (n / (G * G)) * 1.1 + (NB > 1 ? (b / NB) * 0.25 : 0),
          from: portalAt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.2)),
        });
      });
    }));

    // lightning around the assembled body
    const boltGeo = keep(new THREE.BufferGeometry());
    const boltPos = new Float32Array(10 * 12 * 2 * 3);
    boltGeo.setAttribute("position", new THREE.BufferAttribute(boltPos, 3));
    const boltMat = keep(new THREE.LineBasicMaterial({ color: "#fff1b8", transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
    add(new THREE.LineSegments(boltGeo, boltMat));
    const strike = () => {
      let k = 0;
      for (let b = 0; b < 10; b++) {
        const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() * 0.4 - 0.2).normalize();
        let p = look.clone().addScaledVector(dir, 0.9);
        for (let s = 0; s < 12; s++) {
          const q = p.clone().addScaledVector(dir, 0.2).add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25));
          boltPos.set([p.x, p.y, p.z, q.x, q.y, q.z], k);
          k += 6;
          p = q;
        }
      }
      boltGeo.attributes.position.needsUpdate = true;
    };

    // shockwaves along the ground
    const waves = [0, 0.18, 0.4].map((delay) => {
      const mat = keep(new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
      const m = add(new THREE.Mesh(keep(new THREE.RingGeometry(0.92, 1, 128)), mat));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.03;
      return { m, mat, delay };
    });

    // burst sparks, then embers that keep rising while the bot stands there
    const N = 1600;
    const sparkGeo = keep(new THREE.BufferGeometry());
    const sp = new Float32Array(N * 3), sv = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      sp.set([look.x, look.y, look.z], i * 3);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.2 - 0.25, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 9);
      sv.set([dir.x, dir.y, dir.z], i * 3);
    }
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    const sparkMat = keep(new THREE.PointsMaterial({ color: "#ffd56a", size: 0.16, map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    add(new THREE.Points(sparkGeo, sparkMat));
    const E = 260;
    const emberGeo = keep(new THREE.BufferGeometry());
    const ep = new Float32Array(E * 3), eSeed = Array.from({ length: E }, () => ({ a: Math.random() * Math.PI * 2, r: 0.4 + Math.random() * 2.6, s: 0.4 + Math.random() * 0.9, o: Math.random() * 5 }));
    emberGeo.setAttribute("position", new THREE.BufferAttribute(ep, 3));
    const emberMat = keep(new THREE.PointsMaterial({ color: "#ffcf6a", size: 0.12, map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    add(new THREE.Points(emberGeo, emberMat));

    // aura flames behind the bot
    const auraMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uColor: { value: gold }, uCoat: { value: coat } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uI; uniform vec3 uColor, uCoat;
          void main(){
            float h = vUv.y;
            float n = fbm(vec2(vUv.x * 10.0, h * 2.5 - uTime * 2.2));
            float flame = smoothstep(0.25, 0.9, n + (1.0 - h) * 0.55 - h * 0.35);
            vec3 col = mix(uColor, mix(uCoat, vec3(1.0), 0.3), h * 0.6);
            gl_FragColor = vec4(col * flame * (1.0 - h) * uI * 0.55, 1.0);
          }`,
      }),
    );
    const aura = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(1.0, 1.6, 4.4, 64, 1, true)), auraMat));

    // light rays turning around the body while it forms (soft, additive, through bloom)
    const rayMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uI: { value: 0 }, uColor: { value: gold } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec2 vUv; uniform float uI; uniform vec3 uColor;
          void main(){
            float along = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y)); // from the centre outward
            float across = pow(1.0 - abs(vUv.x - 0.5) * 2.0, 2.0);
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.3) * along * across * uI, 1.0);
          }`,
      }),
    );
    const rays = add(new THREE.Group());
    rays.position.copy(look);
    const rayGeo = keep(new THREE.PlaneGeometry(0.7, 7.5));
    rayGeo.translate(0, 3.25, 0); // grows out from the centre
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(rayGeo, rayMat);
      m.rotation.z = (i / 9) * Math.PI * 2;
      m.scale.set(0.6 + (i % 3) * 0.3, 0.8 + ((i * 7) % 5) * 0.08, 1);
      rays.add(m);
    }

    // pulse rings: soft light expanding from the body while it forms
    const pulseMat = keep(new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const pulses = [0, 1].map(() => {
      const m = add(new THREE.Mesh(keep(new THREE.RingGeometry(0.85, 1, 96)), pulseMat.clone()));
      keep(m.material as THREE.Material);
      return m;
    });

    // star glints: a four-point sparkle where a piece locks in, and now and then on a circling piece
    const starCanvas = document.createElement("canvas");
    starCanvas.width = starCanvas.height = 128;
    const sg = starCanvas.getContext("2d")!;
    const sgr = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
    sgr.addColorStop(0, "rgba(255,255,255,1)");
    sgr.addColorStop(0.15, "rgba(255,240,200,0.6)");
    sgr.addColorStop(1, "rgba(255,200,100,0)");
    sg.fillStyle = sgr;
    sg.fillRect(0, 0, 128, 128);
    sg.globalCompositeOperation = "lighter";
    for (const [w, h] of [[128, 6], [6, 128]]) {
      const lg = sg.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
      lg.addColorStop(0, "rgba(255,240,200,0)");
      lg.addColorStop(0.5, "rgba(255,250,235,0.95)");
      lg.addColorStop(1, "rgba(255,240,200,0)");
      sg.fillStyle = lg;
      sg.fillRect(64 - w / 2, 64 - h / 2, w, h);
    }
    const starTex = keep(new THREE.CanvasTexture(starCanvas));
    type Glint = { s: THREE.Sprite; mat: THREE.SpriteMaterial; born: number; at: THREE.Vector3; size: number };
    const glints: Glint[] = Array.from({ length: 28 }, () => {
      const mat = keep(new THREE.SpriteMaterial({ map: starTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
      const sp = addFace(new THREE.Sprite(mat));
      sp.renderOrder = 12;
      sp.visible = false;
      return { s: sp, mat, born: -99, at: new THREE.Vector3(), size: 0.4 };
    });
    let glintNext = 0;
    const glint = (where: THREE.Vector3, t0: number, size: number) => {
      const g = glints[glintNext++ % glints.length];
      g.born = t0;
      g.at.copy(where);
      g.size = size;
    };
    let lastGlintBucket = -1;
    aura.position.y = look.y + 0.1;

    const resize = () => {
      renderer.setSize(innerWidth, innerHeight);
      composer.setSize(innerWidth, innerHeight);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    };
    addEventListener("resize", resize);

    const right = new THREE.Vector3(), up = new THREE.Vector3(), target = new THREE.Vector3(), from = new THREE.Vector3();
    const start = performance.now(); // the user pressed Awaken, so it plays; reduced motion only drops the shake
    let last = start, lastStrike = 0, flashed = false, st = 0, idle = 0, lastRec = 0, orbitAcc = 0;
    const tick = (now: number) => {
      if (disposed) return;
      const rec = (window as unknown as { __awakenT?: number }).__awakenT; // set by a recorder, frame by frame
      // a recorder steps time itself (window.__awakenT); otherwise real time, capped so a stalled tab doesn't jump
      const dt = rec !== undefined ? Math.max(0, rec - lastRec) : Math.min(0.05, (now - last) / 1000);
      if (rec !== undefined && rec < lastRec) st = rec; // a recorder rewound: start over from its time
      if (rec !== undefined) lastRec = rec;
      last = now;
      // scene time: with a real run behind it, the assembly follows the run's progress and the finale
      // (charge, burst, reveal) only starts when the run is done; without one it is plain time
      if (at !== undefined) st = at;
      else if (prog.current === undefined || st < T.assemble) {
        // many bots: the pieces take longer to come together (Nat: "ให้ scene มันนานๆ อีกนิด"); the finale and its
        // music still run at normal speed from FINALE on
        st += NB > 1 && st >= T.assemble && st < FINALE ? dt * 0.35 : dt;
        if (prog.current === undefined && st >= FINALE && !finaleCalled) (finaleCalled = true), score.finale();
      }
      else if (!doneRef.current) {
        const target = T.assemble + Math.min(0.97, prog.current) * (T.charge - 0.05 - T.assemble);
        st = Math.max(st, st + (target - st) * Math.min(1, dt * 1.5));
        idle += dt;
      } else {
        if (!finaleCalled && prog.current !== undefined) (finaleCalled = true), score.finale();
        st = Math.max(st, FINALE) + dt;
      }
      const t = st;
      if (NB > 1) {
        if (dragX === null) {
          spinV *= Math.pow(0.04, dt); // momentum fades in about a second
          spin += (spinV + 0.12) * dt; // plus a slow drift, so they float around the beam
        }
        placeRing();
      }
      (window as unknown as { __awakenST?: number; __awakenP?: number; __awakenDone?: boolean }).__awakenST = st; // scene time, for recorders and tests
      (window as unknown as { __awakenP?: number }).__awakenP = prog.current;
      (window as unknown as { __awakenDone?: boolean }).__awakenDone = doneRef.current;

      // camera: thrown through the warp (wide lens, flying back), lands, cranes up, pushes in for the reveal
      const land = easeOut(span(t, T.warp, T.rift));
      const crane = easeOut(span(t, T.rift, T.burst));
      const push = easeOut(span(t, T.burst, T.burst + 2.2));
      camera.fov = 50 + (1 - land) * 38;
      camera.updateProjectionMatrix();
      // the camera circles the body while it forms (following a run: as long as the run takes), then holds
      if (prog.current !== undefined && !doneRef.current && t >= T.assemble) orbitAcc += dt * 0.16;
      const orbitA = (prog.current !== undefined ? orbitAcc : 0.16 * Math.max(0, Math.min(t, T.burst) - T.assemble)) + Math.sin(t * 0.12) * 0.1;
      const dist = 11.5 - land * 1.0 - crane * 1.6 - push * 1.6;
      camera.position.set(Math.sin(orbitA) * dist, 0.9 + crane * 1.4 + push * 0.2, Math.cos(orbitA) * dist);
      const shake = reduced ? 0 : span(t, T.charge, T.burst) * 0.08 + (t > T.burst ? Math.max(0, 0.22 - (t - T.burst) * 0.3) : 0) + (1 - land) * 0.04;
      // smooth shake: sums of sines, not a new random offset every frame (that reads as flicker)
      camera.position.x += (Math.sin(t * 37) + Math.sin(t * 23.3) * 0.6) * shake * 0.4;
      camera.position.y += (Math.sin(t * 41.7) + Math.sin(t * 19.1) * 0.6) * shake * 0.4;
      camera.lookAt(0, look.y + (1 - crane) * 2.4, 0);
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);

      // warp streaks
      const warpOn = 1 - span(t, T.rift - 0.4, T.rift + 0.2);
      warpMat.opacity = span(t, 0, 0.15) * warpOn;
      for (let i = 0; i < W; i++) {
        const s = streaks[i];
        const p = ((t * s.speed * 1.6 + s.off) % 1) ** 2;
        const len = 0.06 + 0.25 * warpOn;
        const a = portalAt.clone().add(s.dir.clone().multiplyScalar(p));
        const b = portalAt.clone().add(s.dir.clone().multiplyScalar(Math.min(1.2, p + len)));
        warpPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      }
      warpGeo.attributes.position.needsUpdate = true;

      starMat.opacity = span(t, T.rift - 0.3, T.rift + 1) * 0.9;
      riftMat.uniforms.uTime.value = t;
      const open = easeBack(span(t, 0.05, T.rift)) * (1 - easeOut(span(t, T.burst + 0.8, T.burst + 1.8)));
      riftMat.uniforms.uOpen.value = Math.max(0, open * 0.85);
      rift.quaternion.copy(camera.quaternion);

      sigilMat.uniforms.uTime.value = t;
      sigilMat.uniforms.uDraw.value = easeOut(span(t, T.rift, T.rift + 1.2));
      sigilMat.uniforms.uPower.value = 0.25 * span(t, T.rift, T.rift + 1.2) + 0.75 * span(t, T.charge, T.burst) - (t > T.burst ? Math.min(0.45, (t - T.burst) * 0.3) : 0);

      beamMat.uniforms.uTime.value = t;
      beamMat.uniforms.uDrop.value = easeOut(span(t, T.beam, T.beam + 0.9));
      beamMat.uniforms.uI.value = span(t, T.beam, T.beam + 0.2) * (t < T.burst ? 1 + span(t, T.charge, T.burst) : Math.max(0, 2 - (t - T.burst) * 1.6)); // continuous through the burst

      // pieces: out of the rift, spiralling down the beam, locking into the body with a flare
      // following a real run: the pieces come out of the rift into a vortex around the body and keep circling,
      // each one flies from its orbit into its place as the run progresses, placed pieces wobble as if trying
      // to fit; plain time (preview): straight from the rift into place
      const following = prog.current !== undefined;
      const fwd = new THREE.Vector3().crossVectors(up, right);
      for (const pc of pieces) {
        const k = span(t, T.assemble + pc.delay, T.assemble + pc.delay + 0.95);
        const spread = 1 + 0.55 * (1 - easeOut(span(t, T.charge - 0.5, T.charge + 0.35))); // mosaic gaps close before the charge
        target.copy(pc.c).addScaledVector(right, pc.ox * spread).addScaledVector(up, pc.oy * spread);
        const trying = following && k >= 1 && spread > 1.01 ? 1 : 0;
        if (trying) {
          // placed, not yet fused: a small searching motion
          target.addScaledVector(up, Math.sin(idle * 2.1 + pc.ang) * 0.025).addScaledVector(right, Math.cos(idle * 1.7 + pc.ang * 2) * 0.02);
        }
        if (following && t >= T.assemble) {
          const entry = easeOut(span(idle + (t - T.assemble), pc.delay * 0.7, pc.delay * 0.7 + 1.1)); // out of the rift, one after another
          const oa = pc.ang + idle * (0.7 + (pc.ox + 1.2) * 0.25) + t * 0.2;
          const orad = (1.55 + Math.abs(pc.oy) * 0.5 + (pc.delay % 0.37) * 0.8) * (SIZE / 2.1);
          from.copy(pc.c).addScaledVector(right, Math.cos(oa) * orad).addScaledVector(up, Math.sin(oa * 1.3 + pc.ang) * 0.75).addScaledVector(fwd, Math.sin(oa) * orad * 0.55);
          from.lerpVectors(pc.from, from, entry);
          pc.m.position.lerpVectors(from, target, easeBack(k));
          pc.m.visible = entry > 0.01 && t < T.burst + 0.1;
          pc.mat.opacity = Math.min(1, entry * 3);
        } else {
          const sw = (1 - k) * 1.6;
          from.copy(pc.from).add(new THREE.Vector3(Math.cos(pc.ang + k * 7) * sw, 0, Math.sin(pc.ang + k * 7) * sw));
          pc.m.position.lerpVectors(from, target, easeBack(k));
          pc.m.visible = k > 0 && t < T.burst + 0.1; // until the whole face is fully opaque (rev = 1)
          pc.mat.opacity = Math.min(1, k * 4);
        }
        const roll = following ? (1 - k) * Math.sin(idle * 1.3 + pc.ang) * 0.9 + trying * Math.sin(idle * 3 + pc.ang) * 0.08 : 0;
        pc.m.quaternion
          .copy(camera.quaternion)
          .multiply(new THREE.Quaternion().slerp(pc.spin, 1 - easeOut(k)))
          .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll)); // in-plane spin only
        const since = t - (T.assemble + pc.delay + 0.95);
        const lock = k >= 1 && since < 0.6 ? Math.sin(Math.min(1, since / 0.6) * Math.PI) : 0; // a soft glow as it clicks in, no flash
        // a band of light sweeps across the mosaic while it waits (smooth, every 2.6 s)
        const sweepPos = ((idle % 2.6) / 2.6) * 4 - 2;
        const sweep = trying ? Math.exp(-(((pc.ox * 0.8 + pc.oy * 0.6) / 1.2 - sweepPos) ** 2) / 0.06) * 0.45 : 0;
        if (k >= 1 && since >= 0 && since < dt + 1e-6) glint(pc.m.position, t, 0.55); // the moment it clicks in
        const glow = 1 + lock * 0.15 + sweep + bright(t);
        pc.mat.color.setRGB(glow, glow, glow);
        pc.m.scale.setScalar(1 + (1 - k) * 0.6);
      }
      const bucket = Math.floor(idle / 0.4);
      if (prog.current !== undefined && pieces.length && bucket !== lastGlintBucket) {
        lastGlintBucket = bucket;
        const pc = pieces[(bucket * 2654435761) % pieces.length >>> 0];
        if (pc && pc.m.visible && span(t, T.assemble + pc.delay, T.assemble + pc.delay + 0.95) < 1) glint(pc.m.position, t, 0.35);
      }
      for (const g of glints) {
        const age = t - g.born;
        const on = age >= 0 && age < 0.6;
        g.s.visible = on;
        if (!on) continue;
        const env = Math.sin((age / 0.6) * Math.PI); // in and out, no flash
        g.mat.opacity = env;
        g.mat.rotation = age * 2.5;
        g.s.position.copy(g.at);
        g.s.scale.setScalar(g.size * (0.4 + env * 0.8));
      }
      const charge = span(t, T.charge, T.burst);
      coreLight.intensity = span(t, T.assemble, T.charge) * 3 + charge * 10 + (t > T.burst ? Math.max(0, 20 - (t - T.burst) * 18) : 0);
      if (t > T.charge && t < T.burst && now - lastStrike > 110) {
        strike();
        lastStrike = now;
      }
      boltMat.opacity = t > T.charge && t < T.burst ? (0.55 + 0.3 * Math.sin(t * 23)) * span(t, T.charge, T.charge + 0.4) : 0; // smooth, no random flashing

      // flash and title shade follow scene time (no CSS transitions: those jump in a recording and pop live)
      if (flashEl.current) flashEl.current.style.opacity = String(0.9 * span(t, T.burst - 0.05, T.burst + 0.02) * Math.exp(-Math.max(0, t - T.burst - 0.02) / 0.25));
      if (shadeEl.current) shadeEl.current.style.opacity = String(span(t, prog.current === undefined ? T.title : T.assemble, (prog.current === undefined ? T.title : T.assemble) + 0.7));
      for (const w of waves) {
        const k = span(t, T.burst + w.delay, T.burst + w.delay + 1.6);
        w.m.scale.setScalar(0.4 + easeOut(k) * 9);
        w.mat.opacity = k > 0 && k < 1 ? (1 - k) * 0.9 : 0;
      }
      if (t > T.burst) {
        const pos = sparkGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < N; i++) {
          sv[i * 3 + 1] -= 4.5 * dt;
          for (let j = 0; j < 3; j++) {
            sv[i * 3 + j] *= 1 - 1.2 * dt;
            pos[i * 3 + j] += sv[i * 3 + j] * dt;
          }
          if (pos[i * 3 + 1] < 0.02) {
            pos[i * 3 + 1] = 0.02;
            sv[i * 3 + 1] *= -0.3;
          }
        }
        sparkGeo.attributes.position.needsUpdate = true;
        sparkMat.opacity = Math.max(0, 1 - (t - T.burst) / 3);
        for (let i = 0; i < E; i++) {
          const e = eSeed[i];
          const h = ((t - T.burst) * e.s + e.o) % 5;
          ep.set([Math.cos(e.a + h * 0.4) * e.r, h * 1.1, Math.sin(e.a + h * 0.4) * e.r * 0.6], i * 3);
        }
        emberGeo.attributes.position.needsUpdate = true;
        emberMat.opacity = span(t, T.burst + 0.3, T.burst + 1.5) * 0.85;
      }

      // the whole body, once it has burst into being
      const rev = span(t, T.burst - 0.02, T.burst + 0.1);
      const fb = 1 + bright(t); // the face carries the same charge brightness as the pieces it replaces, then settles
      const pop = t > T.burst ? 1 + Math.max(0, 0.14 - (t - T.burst) * 0.35) : 1;
      faces.forEach(({ sp, mat }, b) => {
        mat.opacity = rev;
        mat.color.setRGB(fb, fb, fb);
        sp.scale.setScalar(SIZE * pop);
        sp.position.copy(centers[b]);
        sp.position.y += Math.sin(t * 1.6 + b * 1.3) * 0.05 * rev; // each bot breathes on its own beat
      });
      for (const [n, m] of pulses.entries()) {
        const ph = ((t - T.assemble) / 2.4 + n * 0.5) % 1;
        const on = t > T.assemble && t < T.burst ? Math.min(1, (t - T.assemble) / 1.5) : 0;
        m.position.copy(look);
        m.quaternion.copy(camera.quaternion);
        m.scale.setScalar(0.6 + ph * 3.2);
        (m.material as THREE.MeshBasicMaterial).opacity = on * Math.sin(ph * Math.PI) * 0.35; // fades in and out
      }
      rays.quaternion.copy(camera.quaternion);
      rays.rotateZ(t * 0.35);
      rays.position.copy(look);
      rayMat.uniforms.uI.value = (span(t, T.assemble, T.assemble + 1.5) * 0.6 + span(t, T.charge, T.burst) * 0.6) * (t < T.burst ? 1 : Math.max(0, 1 - (t - T.burst) / 1.2)) * (0.85 + 0.15 * Math.sin(t * 2.2));
      auraMat.uniforms.uTime.value = t;
      auraMat.uniforms.uI.value = Math.max(span(t, T.charge, T.burst) ** 1.5 * 0.85, span(t, T.burst, T.burst + 0.6)) * (0.75 + Math.sin(t * 9) * 0.08);
      bloom.strength = 0.8 + (1 - land) * 0.6 + charge * 0.5 + (t > T.burst ? Math.max(0, 1.2 - (t - T.burst) * 1.2) : 0);

      if (t > (prog.current === undefined ? T.title : T.assemble) && stageRef.current === "run") setStage("title");
      if (t > T.ready && stageRef.current === "title") setStage("ready");
      composer.render(dt);
      renderer.autoClear = false;
      renderer.render(faceScene, camera);
      renderer.autoClear = true;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      score.stop();
      for (const d of disposables) d.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [folder, icon, at, bodiesKey]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip.current();
      else if ((e.key === "Enter" || e.key === " ") && stageRef.current === "ready" && ok.current) finish.current();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const ready = stage === "ready" && canFinish;
  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#05040a] ${ready ? "cursor-pointer" : ""}`}
      onClick={() => (dragged.current ? (dragged.current = false) : ready && onFinish())}
      role="dialog"
      aria-label={`Awakening ${name}`}
    >
      <div ref={host} className="absolute inset-0" />
      <div ref={shadeEl} className="pointer-events-none absolute inset-x-0 bottom-0 h-[42vh] bg-[linear-gradient(to_top,rgb(5_4_10/0.85),transparent)]" style={{ opacity: 0 }} />
      {log && <AwakenTerminal lines={log} folder={folder} done={awake} />}
      {ask && <AwakenAsk key={ask.text} name={name} icon={icon} folder={folder} text={ask.text} choices={ask.choices} onAnswer={ask.onAnswer} />}
      <div ref={flashEl} className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: 0 }} />
      {stage !== "run" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[13vh] flex flex-col items-center text-center text-[#fff6dc]">
          <p className="animate-[aw-fade_600ms_ease-out_both] text-[13px] font-semibold tracking-[0.5em] text-[#ffcf4a] uppercase">{awake ? "Awakened" : "Awakening…"}</p>
          <h2 className="mt-3 animate-[aw-title_900ms_cubic-bezier(.2,.8,.2,1)_both] text-[clamp(40px,7vw,88px)] leading-none font-bold drop-shadow-[0_0_24px_rgb(255_207_74/0.6)]">
            {name}
          </h2>
          {title && <p className="mt-4 animate-[aw-fade_900ms_300ms_ease-out_both] text-[17px] text-[#f3e3b5]/85">{title}</p>}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-6 flex justify-center gap-3 text-[12.5px] text-white/55">
        {ready ? (
          <span className="animate-[aw-fade_500ms_ease-out_both] rounded-full border border-white/20 px-4 py-1.5 text-white/85">Click or press Enter to meet {name}</span>
        ) : stage === "ready" ? (
          <span>{awake ? "Writing the bot's folder…" : "Claude Code is still setting the bot up…"}</span>
        ) : null}
        {stage === "run" && at === undefined && progress !== undefined && (
          <span className="flex items-center rounded-full border border-white/15" onClick={(e) => e.stopPropagation()} title="The waiting music's key: move it if several bots are awakening at once">
            <button type="button" onClick={() => moveKey(-1)} className="rounded-l-full px-2.5 py-1.5 hover:bg-white/10 hover:text-white" aria-label="Key down">−</button>
            <span className="min-w-[64px] text-center font-mono">♪ key {loopKey > 0 ? `+${loopKey}` : loopKey}</span>
            <button type="button" onClick={() => moveKey(1)} className="rounded-r-full px-2.5 py-1.5 hover:bg-white/10 hover:text-white" aria-label="Key up">+</button>
          </span>
        )}
        <button
          type="button"
          onClick={(e) => (e.stopPropagation(), onSkip())}
          className="rounded-full px-3 py-1.5 hover:bg-white/10 hover:text-white"
        >
          Esc to skip
        </button>
      </div>
    </div>
  );
}

