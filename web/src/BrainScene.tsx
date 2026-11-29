// Building a brain, full screen: neurons appear as maw brain chunks the notes, pulse while they are embedded,
// lightning runs between them while UMAP lays them out, and when the build ends the neurons move to the
// brain's REAL layout (xyz.f32) and its real nearest-neighbour links light up one after another.
// The log on the right is maw brain's own output, streamed. 2D canvas; every bolt keeps one shape for its whole
// life and fades smoothly (no per-frame random flashing).
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BrainStatus } from "./api";

type Stage = "start" | "scan" | "chunks" | "embed" | "layout" | "links" | "done" | "error";
type Neuron = { x: number; y: number; tx: number; ty: number; r: number; born: number; hue: number; z?: number };
type Bolt = { a: number; b: number; path: [number, number][]; born: number; life: number; strength: number };
type Graph = { n: number; points: number[][]; links: [number, number, number][]; ids?: number[]; grp?: number[]; rooms?: string[] };

const STAGE_TEXT: Record<Stage, string> = {
  start: "Reading the notes",
  scan: "Scanning the notes in ψ/",
  chunks: "Cutting the notes into memories",
  embed: "Turning each memory into meaning (EmbeddingGemma, on this machine)",
  layout: "Laying memories out by meaning",
  links: "Connecting memories that mean the same",
  done: "Brain ready",
  error: "The build stopped",
};

function jag(ax: number, ay: number, bx: number, by: number, rough: number): [number, number][] {
  const pts: [number, number][] = [[ax, ay]];
  const n = 9;
  const nx = -(by - ay), ny = bx - ax;
  const len = Math.hypot(nx, ny) || 1;
  for (let i = 1; i < n; i++) {
    const t = i / n, off = (Math.random() - 0.5) * rough * Math.sin(Math.PI * t);
    pts.push([ax + (bx - ax) * t + (nx / len) * off, ay + (by - ay) * t + (ny / len) * off]);
  }
  pts.push([bx, by]);
  return pts;
}

export function BrainScene({
  name,
  cwd,
  body,
  onClose,
  onDone,
  view,
}: {
  name: string;
  cwd: string;
  body: Record<string, unknown>; // what /api/brain/build gets (cwd, name, title, model, workspace)
  onClose: () => void;
  onDone: (s: BrainStatus) => void;
  view?: BrainStatus; // just look: the brain as it is now, no build; the right side becomes a search box
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [stage, setStage] = useState<Stage>("start");
  const [result, setResult] = useState<(BrainStatus & { links?: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const S = useRef({ stage: "start" as Stage, target: 6, graph: null as Graph | null, doneAt: 0 });
  const logBox = useRef<HTMLDivElement>(null);
  // hover: which memory a node is (room at once, the note's title and text fetched and kept)
  const nRef = useRef<Neuron[]>([]);
  const hoverRef = useRef<number | null>(null);
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const nodeCache = useRef(new Map<number, { title?: string; text?: string; at?: string } | null>());
  const [, bump] = useState(0);
  // for screen recordings (ui-tutorial-reel): the page position of a node near the middle of the map, so a scripted
  // cursor can hover a real memory. Read-only; nothing in the app calls it.
  useEffect(() => {
    const w = window as unknown as { __brainPoint?: (fx?: number, fy?: number) => number[] | null };
    w.__brainPoint = (fx = 0.33, fy = 0.5) => {
      const r = card.current?.getBoundingClientRect();
      if (!r || S.current.stage !== "done") return null;
      const cx = r.width * fx, cy = r.height * fy;
      let best: { x: number; y: number } | null = null, bd = Infinity;
      nRef.current.forEach((nn) => {
        const d = Math.hypot(nn.x - cx, nn.y - cy);
        if (d < bd) (bd = d), (best = nn);
      });
      return best ? [r.left + (best as { x: number }).x, r.top + (best as { y: number }).y] : null;
    };
    return () => void delete w.__brainPoint;
  }, []);
  const onMove = (e: React.MouseEvent) => {
    const g = S.current.graph;
    if (!g || S.current.stage !== "done") return;
    const r = card.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = -1, bd = 14;
    nRef.current.forEach((nn, i) => {
      const d = Math.hypot(nn.x - x, nn.y - y);
      if (d < bd) (bd = d), (best = i);
    });
    hoverRef.current = best >= 0 ? best : null;
    if (best < 0) return setHover(null);
    setHover({ i: best, x, y });
    const id = g.ids?.[best] ?? best;
    if (!nodeCache.current.has(id)) {
      nodeCache.current.set(id, null);
      fetch(`/api/brain/node?cwd=${encodeURIComponent(cwd)}&i=${id}`)
        .then((x) => x.json())
        .then((d) => (nodeCache.current.set(id, d), bump((n) => n + 1)))
        .catch(() => {});
    }
  };
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ where: string; score: number; text: string }[] | null>(null);
  const [searching, setSearching] = useState(false);
  // view mode: what the brain holds, played line by line like a scan
  type Overview = { inputs?: string[]; model?: string; counts?: { points: number; rooms: number; links_unique: number; embed_rate?: number }; firstDay?: string; lastDay?: string; activeDays?: number; sameRoom?: number; randomSameRoom?: number; rooms?: [string, number][]; topics?: { label: string; keywords: string[]; chunks: number }[]; noise?: number; pending?: number; newest?: string };
  const [ov, setOv] = useState<Overview | null>(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!view) return;
    fetch(`/api/brain/overview?cwd=${encodeURIComponent(cwd)}`).then((r) => r.json()).then(setOv).catch(() => setOv({}));
  }, [view, cwd]);
  const scan: { k: string; v: React.ReactNode }[] = !ov
    ? []
    : [
        { k: "scan", v: `${(ov.inputs ?? ["ψ"]).join(", ")}/ → ${ov.counts?.points ?? "?"} memories in ${ov.counts?.rooms ?? "?"} rooms` },
        ...(ov.model ? [{ k: "model", v: `${ov.model} · on this machine, nothing leaves it` }] : []),
        ...(ov.firstDay ? [{ k: "days", v: `${ov.firstDay} → ${ov.lastDay} · ${ov.activeDays} active day${ov.activeDays === 1 ? "" : "s"}` }] : []),
        ...(ov.rooms ?? []).map(([room, n], i) => ({
          k: i ? "" : "rooms",
          v: (
            <span className="flex items-center gap-2">
              <span className="w-[46%] truncate">{room}</span>
              <span className="h-1.5 rounded-full bg-[#ffcf4a]/70" style={{ width: `${Math.max(4, (n / (ov.rooms![0][1] || 1)) * 40)}%` }} />
              <span className="text-white/55">{n}</span>
            </span>
          ),
        })),
        ...(ov.topics ?? []).map((t, i) => ({
          k: i ? "" : "topics",
          v: (
            <span>
              <span className="text-white/90">{t.label}</span> <span className="text-white/45">· {t.chunks}</span>
              <span className="mt-0.5 flex flex-wrap gap-1">{t.keywords.map((w) => <span key={w} className="rounded bg-white/8 px-1.5 text-[11px] text-[#e9dcc0]/80">{w}</span>)}</span>
            </span>
          ),
        })),
        ...(ov.counts ? [{ k: "links", v: `${ov.counts.links_unique} by meaning${ov.sameRoom !== undefined ? ` · ${Math.round(ov.sameRoom * 100)}% inside one room (random ${Math.round((ov.randomSameRoom ?? 0) * 100)}%)` : ""}` }] : []),
        { k: "pending", v: ov.pending ? `${ov.pending} notes written since the build, not searchable yet${ov.newest ? ` · newest ${ov.newest}` : ""}` : "0 · every note is in the brain" },
      ];
  useEffect(() => {
    if (!scan.length || shown >= scan.length) return;
    const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 400 : 260);
    return () => clearTimeout(t);
  }, [scan.length, shown]);
  const search = async () => {
    if (!q.trim()) return;
    setSearching(true);
    try {
      const r = await fetch("/api/brain/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, q, k: 8 }) }).then((x) => x.json());
      setHits(r.hits ?? []);
    } catch {
      setHits([]);
    } finally {
      setSearching(false);
    }
  };

  // the build, streamed (or, in view mode, the brain as it is)
  useEffect(() => {
    let alive = true;
    const set = (s: Stage) => ((S.current.stage = s), setStage(s));
    (async () => {
      if (view) {
        try {
          const g = (await fetch(`/api/brain/graph?cwd=${encodeURIComponent(cwd)}`).then((x) => x.json())) as Graph & { error?: string };
          if (g.error) throw new Error(g.error);
          if (!alive) return;
          S.current.graph = g;
          S.current.target = g.n;
          S.current.doneAt = performance.now();
          setResult({ ...view, links: g.links.length });
          set("done");
        } catch (err) {
          setError((err as Error).message);
          set("error");
        }
        return;
      }
      try {
        const r = await fetch("/api/brain/build?stream=1", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const parts = buf.split("\n");
          buf = parts.pop() ?? "";
          for (const p of parts) {
            if (!p.trim() || !alive) continue;
            const e = JSON.parse(p) as { type: string; line?: string; status?: BrainStatus; message?: string };
            if (e.type === "log" && e.line) {
              const l = e.line;
              setLines((x) => [...x.slice(-60), l]);
              const m = l.match(/(\d+) chunks from/);
              const sc = l.match(/^scan: (\d+) markdown files/);
              if (sc) S.current.target = Math.min(400, Math.max(6, Number(sc[1])));
              else if (/^scan: /.test(l)) (S.current.target = Math.min(400, S.current.target + 1)), S.current.stage !== "scan" && set("scan");
              if (sc || /^scan: /.test(l)) {
              } else if (m) (S.current.target = Math.min(400, Math.max(6, Number(m[1])))), set("chunks");
              else if (/^vectors:/.test(l)) set("embed");
              else if (/^UMAP/.test(l)) set("layout");
              else if (/^links:/.test(l)) set("links");
            } else if (e.type === "done" && e.status) {
              const g = (await fetch(`/api/brain/graph?cwd=${encodeURIComponent(cwd)}`).then((x) => x.json())) as Graph;
              S.current.graph = g;
              S.current.target = g.n;
              S.current.doneAt = performance.now();
              setResult({ ...e.status, links: g.links.length });
              set("done");
              onDone(e.status);
            } else if (e.type === "error") {
              setError(e.message ?? "build failed");
              set("error");
            }
          }
        }
      } catch (err) {
        setError((err as Error).message);
        S.current.stage = "error";
        setStage("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    logBox.current?.scrollTo({ top: logBox.current.scrollHeight, behavior: "smooth" });
  }, [lines]);

  // the drawing
  useEffect(() => {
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
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-6 animate-[aw-fade_200ms_ease-out_both]" role="dialog" aria-label={`${name}'s brain`} onMouseDown={(e) => e.target === e.currentTarget && (stage === "done" || view) && onClose()}>
      <div ref={card} onMouseMove={onMove} onMouseLeave={() => ((hoverRef.current = null), setHover(null))} className="relative h-[min(680px,86vh)] w-[min(1120px,94vw)] animate-[pop_260ms_cubic-bezier(.2,.9,.3,1.2)_both] overflow-hidden rounded-3xl border border-[#ffcf4a]/25 bg-[#040306] shadow-[0_40px_120px_-30px_rgb(0_0_0/0.9),0_0_80px_-30px_rgb(255_190_60/0.35)]">
        <canvas ref={canvas} className={`absolute inset-0 size-full ${hover ? "cursor-pointer" : ""}`} />
        {hover && (() => {
          const g = S.current.graph;
          const id = g?.ids?.[hover.i] ?? hover.i;
          const room = g?.rooms?.[g?.grp?.[hover.i] ?? -1];
          const d = nodeCache.current.get(id);
          return (
            <div className="pointer-events-none absolute z-10 w-[300px] rounded-xl border border-[#ffcf4a]/30 bg-[#0b0910]/95 p-3 text-[12px] text-[#e9dcc0] shadow-xl" style={{ left: Math.min(hover.x + 16, (card.current?.clientWidth ?? 800) * 0.6 - 300), top: Math.max(8, hover.y - 20) }}>
              <p className="font-mono text-[11px] text-[#ffcf4a]/85">{room ?? "memory"} · #{id}</p>
              {d ? (
                <>
                  <p className="mt-1 font-semibold text-white">{d.title}</p>
                  <p className="mt-1 line-clamp-5 whitespace-pre-wrap text-white/70">{d.text}</p>
                  {d.at && <p className="mt-1 text-[11px] text-white/40">{d.at}</p>}
                </>
              ) : (
                <p className="mt-1 text-white/40">reading…</p>
              )}
            </div>
          );
        })()}
        <div className="pointer-events-none absolute top-6 left-7 max-w-[46%] text-[#fff3d6]">
          <p className="text-[11.5px] font-semibold tracking-[0.4em] text-[#ffcf4a] uppercase">{view ? "Brain" : stage === "done" ? "Brain ready" : stage === "error" ? "Stopped" : "Building a brain"}</p>
          <h2 className="mt-2 truncate text-[clamp(24px,2.6vw,36px)] leading-tight font-bold">{name}</h2>
          <p className="mt-1.5 text-[14px] text-white/70">{STAGE_TEXT[stage]}</p>
          {result && (
            <p className="mt-3 text-[14px] text-white/85 tabular">
              {result.points} memories · {(view && ov?.counts?.links_unique) || result.links} links by meaning · {view ? `built ${result.builtAt?.slice(0, 16).replace("T", " ") ?? ""}` : `built in ${result.seconds ?? "?"} s`}
            </p>
          )}
          {error && <p className="mt-3 text-[13.5px] text-[#ff9b8f]">{error}</p>}
        </div>
        {view ? (
          // look inside: ask the brain something and see what it would recall before a chat turn
          <div className="absolute top-5 right-5 bottom-20 flex w-[38%] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0b0910]/85 text-[12.5px] text-white/85 [transform:translateZ(0)]">
            <form onSubmit={(e) => (e.preventDefault(), search())} className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask the brain: what does it remember about…" className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-white/40" />
              <button type="submit" className="rounded-full bg-[#ffcf4a] px-3 py-1 text-[12px] font-semibold text-[#2b1a03]">{searching ? "…" : "Search"}</button>
            </form>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2.5">
              {hits === null && (
                <div className="space-y-1.5 font-mono text-[11.5px] leading-[1.5]">
                  {scan.slice(0, shown).map((l, i) => (
                    <div key={i} className="flex animate-[aw-fade_300ms_ease-out_both] gap-2">
                      <span className="w-[60px] shrink-0 text-[#ffcf4a]/80">{l.k}</span>
                      <span className="min-w-0 flex-1 text-[#e9dcc0]">{l.v}</span>
                    </div>
                  ))}
                  {shown < scan.length || !ov ? <span className="inline-block h-3 w-1.5 animate-pulse bg-[#ffcf4a]/70" /> : <p className="pt-2 font-sans text-[12px] text-white/45">Ask above to see what it would recall before a chat turn.</p>}
                </div>
              )}
              {hits?.length === 0 && <p className="text-white/45">Nothing close enough.</p>}
              {hits?.map((h, i) => (
                <div key={i} className="rounded-lg border border-white/10 p-2">
                  <p className="flex gap-2 font-mono text-[11px] text-[#ffcf4a]/80"><span className="truncate">{h.where}</span><span className="ml-auto shrink-0">{h.score.toFixed(2)}</span></p>
                  <p className="mt-1 line-clamp-4 text-[12px] text-[#e9dcc0]">{h.text}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="absolute top-5 right-5 bottom-20 flex w-[38%] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0b0910]/85 font-mono text-[11.5px] leading-[1.55] text-white/80 [transform:translateZ(0)]">
          <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2 text-[11px] text-white/55">
            <span className={`size-2 rounded-full ${stage === "done" ? "bg-[#4cae6a]" : stage === "error" ? "bg-[#ff9b8f]" : "animate-pulse bg-[#ffcf4a]"}`} />
            <span className="truncate">maw brain build · {cwd}</span>
          </div>
          <div ref={logBox} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">
            {lines.map((l, i) => (
              <div key={i} className="break-words whitespace-pre-wrap text-[#e9dcc0]">
                {l}
              </div>
            ))}
          </div>
        </div>
        )}
        <div className="absolute inset-x-0 bottom-5 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            className={`flex items-center gap-2 rounded-full border px-5 py-2 text-[13.5px] ${stage === "done" ? "border-[#ffcf4a]/50 bg-[#ffcf4a] font-semibold text-[#2b1a03]" : "border-white/20 text-white/70 hover:bg-white/10"}`}
          >
            {view ? "Close" : stage === "done" ? "Done" : <><X size={14} /> Close (the build keeps going)</>}
          </button>
        </div>
      </div>
    </div>
  );
}
