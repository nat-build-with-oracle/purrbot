// Office 3D's pictures as canvas atlases, one texture each: the six cat portraits (3 x 2) and the glyphs that float over
// a desk (the amber "!" bubble, the sleeping "z"). The shaders (sceneShaders.ts) pick a cell per instance.
import { CATS } from "./cats";

export const CAT_GRID = { cols: 3, rows: 2, cell: 256 };
export const GLYPH_GRID = { cols: 2, rows: 1, cell: 128 };
// a cell's picture keeps this margin (a fraction of the cell), filled with its own edge colours, so a smaller mipmap
// never bleeds the next cat in
export const CAT_INSET = 0.05;

// the cell of cat k in uv space (row 0 at the bottom: canvas textures are flipped)
export const catCell = (k: number): [number, number] => [k % CAT_GRID.cols, CAT_GRID.rows - 1 - Math.floor(k / CAT_GRID.cols)];
export const glyphCell = (k: 0 | 1): [number, number] => [k, 0];

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

export async function catAtlas(): Promise<HTMLCanvasElement> {
  const { cols, rows, cell } = CAT_GRID;
  const c = document.createElement("canvas");
  c.width = cols * cell;
  c.height = rows * cell;
  const g = c.getContext("2d")!;
  const imgs = await Promise.all(CATS.map((k) => load(k.src)));
  imgs.forEach((img, k) => {
    const x = (k % cols) * cell;
    const y = Math.floor(k / cols) * cell;
    g.fillStyle = "#efe6da";
    g.fillRect(x, y, cell, cell);
    if (!img) return;
    // stretched to the whole cell first (the margin takes the picture's edge colours), then sharp inside the margin
    g.drawImage(img, x, y, cell, cell);
    const m = Math.round(cell * CAT_INSET);
    g.drawImage(img, x + m, y + m, cell - 2 * m, cell - 2 * m);
  });
  return c;
}

export function glyphAtlas(): HTMLCanvasElement {
  const { cols, rows, cell } = GLYPH_GRID;
  const c = document.createElement("canvas");
  c.width = cols * cell;
  c.height = rows * cell;
  const g = c.getContext("2d")!;
  // 0: the "needs you" bubble, amber with a white "!", a small tail down to the cat
  const cx = cell / 2;
  g.save();
  g.shadowColor = "rgba(0,0,0,0.28)";
  g.shadowBlur = 8;
  g.shadowOffsetY = 3;
  g.fillStyle = "#e8a33d";
  g.beginPath();
  g.arc(cx, 54, 44, 0, Math.PI * 2);
  g.moveTo(cx - 14, 92);
  g.lineTo(cx, 116);
  g.lineTo(cx + 14, 92);
  g.closePath();
  g.fill();
  g.restore();
  g.lineWidth = 5;
  g.strokeStyle = "#ffffff";
  g.beginPath();
  g.arc(cx, 54, 41, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#ffffff";
  g.font = "900 64px -apple-system, 'Segoe UI', system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("!", cx, 57);
  // 1: a "z", white (the shader tints it with the sleep colour)
  g.font = "800 92px -apple-system, 'Segoe UI', system-ui, sans-serif";
  g.fillText("z", cell + cx, cell / 2 + 4);
  return c;
}
