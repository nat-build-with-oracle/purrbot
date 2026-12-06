// The brain scene's types (stage, neuron, bolt, graph), the stage captions, and the jagged path a bolt follows.

export type Stage = "start" | "scan" | "chunks" | "embed" | "layout" | "links" | "done" | "error";
export type Neuron = { x: number; y: number; tx: number; ty: number; r: number; born: number; hue: number; z?: number };
export type Bolt = { a: number; b: number; path: [number, number][]; born: number; life: number; strength: number };
export type Graph = { n: number; points: number[][]; links: [number, number, number][]; ids?: number[]; grp?: number[]; rooms?: string[] };

export const STAGE_TEXT: Record<Stage, string> = {
  start: "Reading the notes",
  scan: "Scanning the notes in ψ/",
  chunks: "Cutting the notes into memories",
  embed: "Turning each memory into meaning (EmbeddingGemma, on this machine)",
  layout: "Laying memories out by meaning",
  links: "Connecting memories that mean the same",
  done: "Brain ready",
  error: "The build stopped",
};

export function jag(ax: number, ay: number, bx: number, by: number, rough: number): [number, number][] {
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

// what the drawing reads from the component: the build's stage, how many neurons to grow, the real graph once built
export type SceneState = { stage: Stage; target: number; graph: Graph | null; doneAt: number };
