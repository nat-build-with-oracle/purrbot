// The bot's face as a three.js texture, with a plain corner background cleared so its pieces have no black squares.
import * as THREE from "three";
import { coatFor } from "../components/cat";

// An icon with a plain background in its corners (black or white, outside its own rounded shape) showed those
// corners as black squares once cut into pieces (Nat 2026-11-29). Flood from the 4 corners through pixels close to
// the corner colour and make them transparent; the picture itself is untouched (stops at the first other colour).
function clearEdgeBackground(g: CanvasRenderingContext2D, n: number) {
  const im = g.getImageData(0, 0, n, n), d = im.data;
  const seen = new Uint8Array(n * n);
  for (const [cx, cy] of [[20, 20], [n - 21, 20], [20, n - 21], [n - 21, n - 21]]) {
    const i0 = (cy * n + cx) * 4;
    if (d[i0 + 3] < 10) continue;
    const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2];
    const plain = (r0 < 40 && g0 < 40 && b0 < 40) || (r0 > 235 && g0 > 235 && b0 > 235);
    if (!plain) continue;
    const stack = [cy * n + cx];
    while (stack.length) {
      const p = stack.pop()!;
      if (seen[p]) continue;
      seen[p] = 1;
      const k = p * 4;
      if (d[k + 3] === 0) continue;
      if (Math.abs(d[k] - r0) + Math.abs(d[k + 1] - g0) + Math.abs(d[k + 2] - b0) > 60) continue;
      d[k + 3] = 0;
      const x = p % n, y = (p / n) | 0;
      if (x > 0) stack.push(p - 1);
      if (x < n - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - n);
      if (y < n - 1) stack.push(p + n);
    }
  }
  g.putImageData(im, 0, 0);
}

// The bot's face as a texture: its own icon when it has one, else its cat drawn large.
export async function faceTexture(icon: string | undefined, folder: string): Promise<THREE.Texture> {
  const coat = coatFor(folder);
  // the same cat as cat.tsx, as a plain SVG string
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="512" height="512"><path d="M6 35V13.5L4.5 4.5l9 6h13l9-6L34 13.5V35a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3Z" fill="${coat}"/><ellipse cx="14.5" cy="23" rx="2.4" ry="3" fill="#161210"/><ellipse cx="25.5" cy="23" rx="2.4" ry="3" fill="#161210"/><circle cx="15.3" cy="22" r=".9" fill="#fff" opacity=".85"/><circle cx="26.3" cy="22" r=".9" fill="#fff" opacity=".85"/><path d="M18.6 28.2h2.8L20 29.8Z" fill="#161210" opacity=".75"/></svg>`;
  const src = icon ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode().catch(() => {});
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.save();
  g.beginPath();
  g.roundRect(16, 16, 480, 480, 120);
  g.clip();
  g.drawImage(img, 16, 16, 480, 480);
  g.restore();
  clearEdgeBackground(g, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
