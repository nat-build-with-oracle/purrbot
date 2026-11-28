# Seamless waiting loop for the Awaken scene: an energy drone with slow shimmer, no beat.
# Every periodic part completes whole cycles in LOOP seconds; the noise texture is crossfaded tail-into-head,
# so the buffer repeats with no seam.
import numpy as np, wave, sys
SR = 48000; LOOP = 8.0; N = int(SR * LOOP)
t = np.arange(N) / SR
rng = np.random.default_rng(42)
def cyc(f):  # nearest frequency with a whole number of cycles in the loop
    return round(f * LOOP) / LOOP
out = np.zeros((N, 2))
# drone: root + fifth + octave, each a pair detuned by whole cycles (slow beating that also loops)
for f, a in [(55, 0.5), (82.5, 0.3), (110, 0.25), (165, 0.12)]:
    for d, pan in [(-1, 0.3), (1, -0.3)]:
        fr = cyc(f) + d / LOOP
        s = np.sin(2 * np.pi * fr * t) * a
        out[:, 0] += s * (1 + pan); out[:, 1] += s * (1 - pan)
# slow swell (2 per loop) so it breathes
out *= (0.75 + 0.25 * np.sin(2 * np.pi * (2 / LOOP) * t - np.pi / 2))[:, None]
# airy noise texture, low-passed, crossfaded so the end flows into the start
X = 1.0; M = N + int(SR * X)
noise = rng.standard_normal((M, 2))
k = np.exp(-2 * np.pi * 1200 / SR); y = np.zeros_like(noise); acc = np.zeros(2)
for i in range(M):
    acc = k * acc + (1 - k) * noise[i]; y[i] = acc
y = y[:N + int(SR * X)]
xf = int(SR * X); w = np.sin(np.linspace(0, np.pi / 2, xf)) ** 2
tex = y[:N].copy()
tex[:xf] = tex[:xf] * w[:, None] + y[N:N + xf] * (1 - w[:, None])
out += tex * 0.35
# glassy shimmer: soft partials fading in and out, each on a whole number of cycles
for f, ph, rate in [(880, 0.0, 1), (1320, 1.3, 2), (1760, 2.1, 1), (2640, 0.7, 3)]:
    env = (0.5 - 0.5 * np.cos(2 * np.pi * (rate / LOOP) * t + ph)) ** 2
    s = np.sin(2 * np.pi * cyc(f) * t) * env * 0.035
    out[:, 0] += s; out[:, 1] += s * 0.8
out /= np.max(np.abs(out)) * 1.6   # quiet: it sits under the scene
pcm = (out * 32767).astype(np.int16)
with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(pcm.tobytes())
seam = np.abs(out[0] - out[-1]).max()
print("wrote", sys.argv[1], f"{LOOP}s loop; jump at the seam {seam:.4f} (full scale 1.0)")
