# Power-up sound for the Awaken burst: 3.1 s of gathering energy, then the impact and a shimmer.
# Layers: rising rumble, pulsing aura hum (detuned saws up an octave, tremolo speeding up),
# electric crackle getting denser, rising whoosh; impact = sub drop + noise crack + tail; shimmer chord.
import numpy as np, wave, sys
SR = 48000; RISE = 3.1; TOTAL = 6.5
rng = np.random.default_rng(717)
t = np.arange(int(SR * TOTAL)) / SR
out = np.zeros((len(t), 2))
rise = np.clip(t / RISE, 0, 1)
pre = (t < RISE).astype(float)

def lowpass(x, fc):  # one-pole, fc may vary per sample
    a = np.exp(-2 * np.pi * np.asarray(fc) / SR) * np.ones_like(x)
    y = np.zeros_like(x); acc = 0.0
    for i in range(len(x)):
        acc = a[i] * acc + (1 - a[i]) * x[i]; y[i] = acc
    return y

# 1 rumble: noise, lowpass opening 70 -> 900 Hz, swelling
n = rng.standard_normal(len(t))
rumble = lowpass(n, 70 + 830 * rise ** 2) * (0.15 + 1.6 * rise ** 2) * pre
# 2 aura hum: saw chord rising an octave, tremolo 4 -> 22 Hz (the pulsing "woom")
f0 = 55 * 2 ** rise
phase = np.cumsum(f0) / SR
hum = np.zeros(len(t))
for mult, det in [(1, -0.004), (1, 0.004), (1.5, 0), (2, -0.003), (3, 0.002)]:
    ph = phase * mult * (1 + det)
    hum += (2 * (ph % 1) - 1) / mult
trem_rate = 4 + 18 * rise ** 1.5
trem = 0.6 + 0.4 * np.sin(2 * np.pi * np.cumsum(trem_rate) / SR)
hum = lowpass(hum, 300 + 3500 * rise ** 2) * trem * (0.05 + 0.5 * rise ** 1.7) * pre
# 3 electric crackle: short decaying clicks, denser and louder as it rises
crack = np.zeros(len(t))
k = 0
while k < int(SR * RISE):
    density = 6 + 90 * (k / (SR * RISE)) ** 2           # clicks per second
    k += int(rng.exponential(SR / density))
    if k >= len(t): break
    L = int(SR * rng.uniform(0.004, 0.02))
    seg = rng.standard_normal(L) * np.exp(-np.linspace(0, 6, L)) * (0.2 + 0.8 * (k / (SR * RISE)))
    crack[k:k + L] += seg[: max(0, min(L, len(t) - k))]
crack = (crack - lowpass(crack, 1800)) * 0.9 * pre      # keep the bright part
# 4 whoosh: band of noise sweeping up
w = lowpass(n[::-1].copy(), 400 + 6000 * rise ** 3)
whoosh = (w - lowpass(w, 200 + 2500 * rise ** 3)) * (rise ** 3) * 1.2 * pre
# 5 impact at RISE
ti = np.clip(t - RISE, 0, None); after = (t >= RISE).astype(float)
sub = np.sin(2 * np.pi * np.cumsum(30 + 120 * np.exp(-ti * 3)) / SR) * np.exp(-ti * 1.6) * 1.3 * after
bang = lowpass(rng.standard_normal(len(t)), 5000) * np.exp(-ti * 9) * 1.1 * after
tail = lowpass(rng.standard_normal(len(t)), 900) * np.exp(-ti * 1.2) * 0.35 * after
# 6 shimmer: a bright major chord ringing after the hit
shim = np.zeros(len(t))
for j, semi in enumerate([0, 4, 7, 12, 16, 19, 24]):
    f = 440 * 2 ** (semi / 12); start = RISE + 0.12 + j * 0.06
    tj = np.clip(t - start, 0, None)
    shim += np.sin(2 * np.pi * f * tj) * np.exp(-tj * 1.4) * (t >= start) * 0.06
mono = rumble + hum + crack + whoosh + sub + bang + tail + shim
# stereo: crackle and shimmer spread
out[:, 0] = mono + 0.3 * crack * np.sin(t * 13) + shim * 0.3
out[:, 1] = mono - 0.3 * crack * np.sin(t * 13) + shim * 0.3 * np.cos(t * 3)
out /= np.max(np.abs(out)) * 1.12
fade = np.clip((TOTAL - t) / 0.4, 0, 1)
out *= fade[:, None]
pcm = (out * 32767).astype(np.int16)
with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(pcm.tobytes())
print("wrote", sys.argv[1], f"{TOTAL}s, impact at {RISE}s")
