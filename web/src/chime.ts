// A short two-note chime (like herdr's) when a session starts waiting for the human. Synthesized, no file.
let ac: AudioContext | null = null;
export function chime() {
  try {
    ac ??= new AudioContext();
    if (ac.state === "suspended") void ac.resume();
    const t = ac.currentTime;
    for (const [f, at] of [[880, 0], [1318.5, 0.13]] as const) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.18, t + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.45);
      o.connect(g).connect(ac.destination);
      o.start(t + at);
      o.stop(t + at + 0.5);
    }
  } catch {}
}
