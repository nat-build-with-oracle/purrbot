# Waiting bed v2: musical, no noise. A soft pad chord (A major add9) and a slow bell arpeggio, 8 s loop.
# Everything is folded: a note ringing past the loop end is added back at the start, so the loop is seamless.
import numpy as np, wave, sys
SR = 48000; LOOP = 8.0; N = int(SR * LOOP)
t = np.arange(2 * N) / SR          # render two loops, then fold the second onto the first
out = np.zeros((2 * N, 2))
def cyc(f): return round(f * LOOP) / LOOP
# pad: A2 E3 A3 C#4 B4, each two slightly detuned sines (whole cycles), gentle swell twice per loop
for f, a, pan in [(110, .30, 0), (164.8, .22, -.3), (220, .18, .3), (277.2, .14, -.2), (493.9, .07, .25)]:
    for d in (-1, 1):
        s = np.sin(2 * np.pi * (cyc(f) + d / LOOP) * t) * a
        out[:, 0] += s * (1 - pan) * 0.5; out[:, 1] += s * (1 + pan) * 0.5
out *= (0.78 + 0.22 * np.sin(2 * np.pi * (2 / LOOP) * t - np.pi / 2))[:, None]
# bells: an arpeggio every 0.5 s (A major pentatonic), soft attack, long decay; only the first loop's notes
notes = [880, 1108.7, 1318.5, 1760, 1318.5, 1108.7, 987.8, 1318.5, 880, 1108.7, 1480, 1760, 1480, 1318.5, 1108.7, 987.8]
for i, f in enumerate(notes):
    start = i * 0.5
    tt = t - start
    on = tt >= 0
    env = np.where(on, (1 - np.exp(-tt * 60)) * np.exp(-tt * 1.6), 0.0)
    tone = np.sin(2 * np.pi * f * tt) + 0.25 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 3)
    pan = 0.35 * np.sin(i * 1.7)
    b = tone * env * 0.05
    out[:, 0] += b * (1 - pan); out[:, 1] += b * (1 + pan)
loop = out[:N] + out[N:]            # fold the tails into the start
loop /= np.max(np.abs(loop)) * 1.7
pcm = (loop * 32767).astype(np.int16)
with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(pcm.tobytes())
print("wrote", sys.argv[1], "8 s musical loop; seam step", float(np.abs(loop[0] - loop[-1]).max()))
