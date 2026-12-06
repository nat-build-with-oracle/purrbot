// The brain scene's 2D canvas drawing: neurons grow, swirl and settle on the real layout, lightning between them,
// the faint web of real links, the hovered node's ring. Started by BrainScene's effect; returns its cleanup.
import type { RefObject, MutableRefObject } from "react";
import { type Bolt, type Neuron, type SceneState, jag } from "./brainTypes";

export function drawBrain(
  canvas: RefObject<HTMLCanvasElement | null>,
  card: RefObject<HTMLDivElement | null>,
  S: MutableRefObject<SceneState>,
  nRef: MutableRefObject<Neuron[]>,
  hoverRef: MutableRefObject<number | null>,
) {
  const cv = canvas.current!;
  const g = cv.getContext("2d")!;
  let raf = 0, last = performance.now();
  const neurons: Neuron[] = [];
  nRef.current = neurons;
  const bolts: Bolt[] = [];
  let lastBolt = 0, angle = 0, cascade = 0;
  let Wd = 800, Hd = 500; // the card's drawing size in CSS px
  const size = () => {
    const r = card.current!.getBoundingClientRect();
    Wd = r.width;
    Hd = r.height;
    const dpr = Math.min(devicePixelRatio, 2);
    cv.width = Wd * dpr;
    cv.height = Hd * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  const ro = new ResizeObserver(size);
  ro.observe(card.current!);
  const cx = () => Wd * 0.36, cy = () => Hd * 0.56, R = () => Math.min(Wd * 0.62, Hd) * 0.36;
  const spawn = (now: number) => {
    // a new neuron near the cloud, sometimes budding off a neighbour
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * R();
    const x = cx() + Math.cos(a) * d * 1.15, y = cy() + Math.sin(a) * d * 0.8;
    neurons.push({ x, y, tx: x, ty: y, r: 2.2 + Math.random() * 2.2, born: now, hue: 38 + Math.random() * 18 });
  };
  const bolt = (a: number, b: number, now: number, strength = 1) => {
    const A = neurons[a], B = neurons[b];
    if (!A || !B) return;
    bolts.push({ a, b, path: jag(A.x, A.y, B.x, B.y, Math.min(60, Math.hypot(B.x - A.x, B.y - A.y) * 0.25)), born: now, life: 0.9, strength });
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const st = S.current;
    const W = Wd, H = Hd;
    // background
    const bg = g.createRadialGradient(cx(), cy(), 0, cx(), cy(), Math.max(W, H) * 0.7);
    bg.addColorStop(0, "#160f05");
    bg.addColorStop(1, "#040306");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // grow toward the number of memories the build reported
    const want = st.stage === "start" ? 5 : st.target;
    if (neurons.length < want && Math.random() < dt * 14) spawn(now);

    // done: neurons move to the real layout, turning slowly
    if (st.graph) {
      if (hoverRef.current === null) angle += dt * 0.18; // holds still while a node is hovered, so it stays under the cursor
      const ca = Math.cos(angle), sa = Math.sin(angle);
      st.graph.points.forEach((p, i) => {
        if (!neurons[i]) spawn(now);
        const x = p[0] * ca - p[2] * sa, z = p[0] * sa + p[2] * ca;
        const persp = 1 / (1 + z / 420);
        neurons[i].tx = cx() + (x / 100) * R() * persp;
        neurons[i].ty = cy() + (p[1] / 100) * R() * 0.85 * persp;
        neurons[i].z = z;
      });
      neurons.length = Math.min(neurons.length, st.graph.n);
    } else if (st.stage === "layout" || st.stage === "links") {
      // while UMAP works: a slow swirl, so the cloud visibly organises
      neurons.forEach((nn, i) => {
        const a = Math.atan2(nn.ty - cy(), nn.tx - cx()) + dt * 0.25 * (i % 2 ? 1 : -1) * 0.3;
        const d = Math.hypot(nn.tx - cx(), nn.ty - cy());
        nn.tx = cx() + Math.cos(a) * d;
        nn.ty = cy() + Math.sin(a) * d;
      });
    }
    for (const nn of neurons) {
      nn.x += (nn.tx - nn.x) * Math.min(1, dt * (st.graph ? 3 : 1.5));
      nn.y += (nn.ty - nn.y) * Math.min(1, dt * (st.graph ? 3 : 1.5));
    }

    // lightning: random nearby pairs while building; the real links, in a cascade, when done
    if (st.graph) {
      const links = st.graph.links;
      cascade += dt * Math.max(6, links.length / 2.5);
      while (bolts.length < 400 && cascade >= 1 && links.length) {
        cascade -= 1;
        const [a, b, c] = links[(lastBolt++) % links.length];
        if (lastBolt <= links.length * 2) bolt(a, b, now, 0.5 + Math.max(0, c));
      }
    } else if (neurons.length > 1 && st.stage !== "error") {
      const rate = st.stage === "links" ? 18 : st.stage === "layout" ? 8 : st.stage === "embed" ? 5 : 2;
      if (Math.random() < dt * rate) {
        const a = Math.floor(Math.random() * neurons.length);
        let b = -1, best = 1e9;
        for (let k = 0; k < 6; k++) {
          const j = Math.floor(Math.random() * neurons.length);
          const d = Math.hypot(neurons[j].x - neurons[a].x, neurons[j].y - neurons[a].y);
          if (j !== a && d < best) (best = d), (b = j);
        }
        if (b >= 0) bolt(a, b, now, 0.8);
      }
    }

    // persistent faint web of the real links
    if (st.graph) {
      g.lineWidth = 1;
      for (const [a, b, c] of st.graph.links) {
        const A = neurons[a], B = neurons[b];
        if (!A || !B) continue;
        g.strokeStyle = `rgba(255, 207, 106, ${0.08 + Math.max(0, c) * 0.18})`;
        g.beginPath();
        g.moveTo(A.x, A.y);
        g.lineTo(B.x, B.y);
        g.stroke();
      }
    }

    // bolts: the head runs along a fixed jagged path, then the whole bolt fades
    g.lineCap = "round";
    g.lineJoin = "round";
    for (let i = bolts.length - 1; i >= 0; i--) {
      const bt = bolts[i];
      const age = (now - bt.born) / 1000;
      if (age > bt.life) {
        bolts.splice(i, 1);
        continue;
      }
      const head = Math.min(1, age / 0.22);
      const fade = age < 0.22 ? 1 : 1 - (age - 0.22) / (bt.life - 0.22);
      const upto = Math.max(1, Math.floor(head * (bt.path.length - 1)));
      for (const [w, alpha, color] of [
        [6, 0.18, "255, 190, 80"],
        [2.2, 0.55, "255, 225, 150"],
        [1, 0.95, "255, 250, 235"],
      ] as const) {
        g.strokeStyle = `rgba(${color}, ${alpha * fade * bt.strength})`;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(bt.path[0][0], bt.path[0][1]);
        for (let k = 1; k <= upto; k++) g.lineTo(bt.path[k][0], bt.path[k][1]);
        g.stroke();
      }
      // the neurons it touches light up as the head arrives
      if (head >= 1) {
        const B = neurons[bt.b];
        if (B) {
          g.fillStyle = `rgba(255, 240, 200, ${0.25 * fade})`;
          g.beginPath();
          g.arc(B.x, B.y, 14, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // neurons
    for (const nn of neurons) {
      const age = (now - nn.born) / 1000;
      const grow = Math.min(1, age / 0.5);
      const pulse = st.stage === "embed" ? 0.75 + 0.25 * Math.sin(now / 180 + nn.hue) : 1;
      const depth = nn.z !== undefined ? 1 - (nn.z + 100) / 400 : 1;
      const r = nn.r * grow * (0.8 + depth * 0.5);
      const glow = g.createRadialGradient(nn.x, nn.y, 0, nn.x, nn.y, r * 6);
      glow.addColorStop(0, `hsla(${nn.hue}, 100%, 70%, ${0.35 * pulse})`);
      glow.addColorStop(1, `hsla(${nn.hue}, 100%, 50%, 0)`);
      g.fillStyle = glow;
      g.beginPath();
      g.arc(nn.x, nn.y, r * 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `hsla(${nn.hue}, 100%, ${78 + 12 * pulse}%, ${grow})`;
      g.beginPath();
      g.arc(nn.x, nn.y, r, 0, Math.PI * 2);
      g.fill();
    }
    const hv = hoverRef.current !== null ? neurons[hoverRef.current] : null;
    if (hv) {
      g.strokeStyle = "rgba(255,207,74,0.95)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(hv.x, hv.y, 9, 0, Math.PI * 2);
      g.stroke();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
  };
}
