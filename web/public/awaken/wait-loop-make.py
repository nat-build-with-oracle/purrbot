# Waiting bed v3: "charging up", cinematic and rhythmic, still zero noise (Nat 2026-11-28: v1 sounded like a fan).
# 120 BPM, 8 s = 4 bars. Sub heartbeat kick on every beat, a dark A-minor saw pad that pumps against the kick,
# a 16th-note pluck arpeggio with a stereo echo, and a high bell every bar. Everything is additive (band-limited
# harmonics), so no hiss. Rendered once, tails folded back to the start, so the loop has no seam.
import numpy as np, wave, sys
SR = 48000; LOOP = 8.0; N = int(SR * LOOP); BEAT = 0.5
t = np.arange(2 * N) / SR
L = np.zeros(2 * N); R = np.zeros(2 * N)

def saw(f, tt, top=4000, n=24):
    s = np.zeros_like(tt)
    for k in range(1, n + 1):
        if f * k > top: break
        s += np.sin(2 * np.pi * f * k * tt) / k * (1 / (1 + (f * k / (top * 0.35)) ** 2))
    return s

def at(start, length):
    i0 = int(start * SR); i1 = min(2 * N, i0 + int(length * SR))
    return i0, i1, (np.arange(i1 - i0) / SR)

# pump: the pad ducks on every beat (sidechain feel)
tsb = t % BEAT                                      # time since the beat
duck = (1 - np.exp(-tsb / 0.006)) * np.exp(-tsb / 0.14) # smooth dip, no step at the beat
pump = 1 - 0.6 * duck

# pad: Am - F - C - G, one chord per bar (2 s), detuned saws, warm low-pass
chords = [[110, 130.8, 164.8, 220], [87.3, 110, 130.8, 174.6], [130.8, 164.8, 196, 261.6], [98, 123.5, 146.8, 196]]
for bar, ch in enumerate(chords):
    for rep in (0,):
        i0, i1, tt = at(bar * 2.0 + rep * LOOP, 2.3)
        env = np.minimum(1, tt / 0.08) * np.where(tt > 2.0, np.exp(-(tt - 2.0) * 12), 1)
        for j, f in enumerate(ch):
            for d, side in ((-0.18, 0), (0.18, 1)):
                s = saw(f * 2 ** (d / 12 * 0.1), tt, top=1400) * env * 0.055
                (L if side == 0 else R)[i0:i1] += s
L *= pump; R *= pump

# kick: sine with a fast pitch drop, every beat
for rep in (0,):
    for b in range(16):
        i0, i1, tt = at(b * BEAT + rep * LOOP, 0.45)
        f = 48 + 90 * np.exp(-tt * 28)
        ph = 2 * np.pi * np.cumsum(f) / SR
        k = np.sin(ph) * np.exp(-tt * 7.5) * (0.36 if b % 4 == 0 else 0.27)
        L[i0:i1] += k; R[i0:i1] += k

# arp: 16ths (0.125 s), A minor, follows the chord; pluck = saw with fast decay; echo 3/16 to the other side
arps = [[220, 261.6, 329.6, 440], [174.6, 220, 261.6, 349.2], [261.6, 329.6, 392, 523.3], [196, 246.9, 293.7, 392]]
pattern = [0, 1, 2, 3, 2, 1, 3, 2]
for rep in (0,):
    for step in range(64):
        bar = step // 16
        f = arps[bar][pattern[step % 8]] * (2 if step % 16 >= 8 else 1)
        start = step * 0.125 + rep * LOOP
        i0, i1, tt = at(start, 0.4)
        p = saw(f, tt, top=3200, n=12) * np.exp(-tt * 14) * 0.1 * (1.2 if step % 4 == 0 else 1)
        pan = 0.25 * np.sin(step * 0.7)
        L[i0:i1] += p * (1 - pan); R[i0:i1] += p * (1 + pan)
        j0, j1, _ = at(start + 0.375, 0.4)
        n = max(0, min(j1 - j0, i1 - i0))
        R[j0:j0 + n] += p[:n] * 0.45; L[j0:j0 + n] += p[:n] * 0.2

# bell: one per bar on beat 1, high and glassy
for rep in (0,):
    for bar, f in enumerate([1760, 1396.9, 1568, 1975.5]):
        i0, i1, tt = at(bar * 2.0 + rep * LOOP, 2.5)
        b = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * f * 2.76 * tt) * np.exp(-tt * 4)) * np.exp(-tt * 1.8) * np.minimum(1, tt / 0.004) * 0.035
        L[i0:i1] += b * 0.8; R[i0:i1] += b * 1.2

loop = np.stack([L[:N] + L[N:], R[:N] + R[N:]], axis=1)
loop = np.tanh(loop * 1.4) / np.tanh(1.4)          # gentle glue, no clipping
loop /= np.max(np.abs(loop)) * 1.25
pcm = (loop * 32767).astype(np.int16)
with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(pcm.tobytes())
print("wrote", sys.argv[1], "8 s v3 loop; seam step", float(np.abs(loop[0] - loop[-1]).max()))
