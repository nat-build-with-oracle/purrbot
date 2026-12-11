// The brain scene's types (stage, neuron, bolt, graph), the stage captions, and the jagged path a bolt follows.

import { t } from "../lib/i18n";

export type Stage = "start" | "scan" | "chunks" | "embed" | "layout" | "links" | "done" | "error";
export type Neuron = { x: number; y: number; tx: number; ty: number; r: number; born: number; hue: number; z?: number };
export type Bolt = { a: number; b: number; path: [number, number][]; born: number; life: number; strength: number };
export type { BrainGraph as Graph } from "../../../server/models/brain";
import type { BrainGraph as Graph } from "../../../server/models/brain";

export const STAGE_TEXT: Record<Stage, string> = {
  start: t("Reading the notes"),
  scan: t("Scanning the notes in ψ/"),
  chunks: t("Cutting the notes into memories"),
  embed: t("Turning each memory into meaning (EmbeddingGemma, on this machine)"),
  layout: t("Laying memories out by meaning"),
  links: t("Connecting memories that mean the same"),
  done: t("Brain ready"),
  error: t("The build stopped"),
};

export function jag(ax: number, ay: number, bx: number, by: number, rough: number): [number, number][] {
  const pts: [number, number][] = [[ax, ay]];
  const n = 9;
  const nx = -(by - ay), ny = bx - ax;
  const len = Math.hypot(nx, ny) || 1;
  for (let i = 1; i < n; i++) {
    const at = i / n, off = (Math.random() - 0.5) * rough * Math.sin(Math.PI * at);
    pts.push([ax + (bx - ax) * at + (nx / len) * off, ay + (by - ay) * at + (ny / len) * off]);
  }
  pts.push([bx, by]);
  return pts;
}

// what the drawing reads from the component: the build's stage, how many neurons to grow, the real graph once built
export type SceneState = { stage: Stage; target: number; graph: Graph | null; doneAt: number };
