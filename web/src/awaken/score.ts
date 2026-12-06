// The awakening's music: the recorded cue with its waiting loop and power-up, the synthesised fallback score,
// and the score rendered to a WAV for video recordings.
import { T } from "./timeline";

// Synthesised score: a rumble and a rising chord under the descent, a boom at the burst, shimmer after.
// The cue: an ACE-Step 1.5 track made for this scene on GB300, its impact at 4.5 s (the burst).
// linear: plays straight through, the scene runs on plain time.
// follow: the scene waits for a real run, so after the intro the music holds on a loop of its quieter part;
//         finale() then jumps to 3.3 s so the impact lands on the burst (the finale reaches it 1.2 s later).
// versioned names: /awaken/* was served immutable for a year, so a changed file under the same name never reached the browser
const CUE = { url: "/awaken/awaken.mp3?v=2", powerup: "/awaken/powerup.mp3?v=2", wait: "/awaken/wait-loop-v3.m4a", introEnd: 3.2 };
export type Score = { stop: () => void; finale: () => void; setKey: (k: number) => void };
// several bots can awaken at once (several people, several tabs): the waiting loop starts in a random key and the
// person watching can move it (the "key" pill at the bottom), so two loops together sound like two parts, not
// one song doubled. Only the loop moves (detune also changes speed a little); the intro and the burst stay in time.
export const randomLoopKey = () => [0, 2, -2, 3, -3, 4, -4, 5, -5][Math.floor(Math.random() * 9)];
export function playScore(mode: "linear" | "follow", startKey = 0): Score {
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
