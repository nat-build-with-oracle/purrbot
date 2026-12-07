// Office 3D's colours, read from the page's look (styles.css tokens), so the office wears Classic, Purple, the Claude
// look and Build with Oracle, light or dark, and follows the theme switch. The state colours: amber asks you (the phone
// screens' amber, mobile/tone.ts), the look's accent works, green rests in an open pane (sky blue when the accent itself
// is green, as in Build with Oracle, so working and idle never look alike), a soft blue sleeps.
import type { DeskState } from "./model";

export type OfficePalette = {
  dark: boolean;
  bg: string;
  floor: string;
  grid: string;
  room: string;
  rim: string;
  desk: string;
  leg: string;
  chair: string;
  frame: string;
  screenOff: string;
  ink: string;
  soft: string;
  line: string;
  state: Record<DeskState, string>;
};

type RGB = [number, number, number];

export function parse(c: string): RGB | null {
  const s = c.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return [...m[1]].map((x) => parseInt(x + x, 16)) as RGB;
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as RGB;
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}
const hex = (c: RGB) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`;

// a to b by t (0..1), in plain sRGB: what the page's color-mix() hints do too
export function mix(a: string, b: string, t: number): string {
  const x = parse(a) ?? [128, 128, 128];
  const y = parse(b) ?? [128, 128, 128];
  return hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
}

// hue in degrees, saturation and lightness 0..1 (HSL)
export function hueSat(c: string): { h: number; s: number; l: number } {
  const [r, g, b] = (parse(c) ?? [128, 128, 128]).map((x) => x / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

export function fromHsl(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r, g, b] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return hex([r, g, b].map((v) => (v + m) * 255) as RGB);
}

// Working (the look's accent) never passes for "needs you" (amber): when the two hues sit closer than `min` degrees
// (Classic's ginger is 7 from amber, the Claude look's coral 20), working turns toward red and amber toward yellow
// until they are that far apart. A grey accent has no hue to clash.
export function apart(work: string, need: string, min = 26): { work: string; need: string } {
  const a = hueSat(work);
  const b = hueSat(need);
  if (a.s < 0.2) return { work, need };
  const d = ((b.h - a.h + 540) % 360) - 180;
  const short = min - Math.abs(d);
  if (short <= 0) return { work, need };
  const dir = d >= 0 ? 1 : -1;
  return { work: fromHsl(a.h - dir * short * 0.6, a.s, a.l), need: fromHsl(b.h + dir * short * 0.4, b.s, b.l) };
}

// green rests, unless the look's accent is green already: then a sky blue
export function idleFor(accent: string, dark: boolean) {
  const { h, s } = hueSat(accent);
  const greenish = s > 0.25 && h >= 80 && h <= 175;
  return greenish ? (dark ? "#60a5fa" : "#2f7fe0") : dark ? "#4cc184" : "#1f9d63";
}

export type Tokens = { dark: boolean; bg: string; raise: string; line: string; ink: string; soft: string; card: string; accent: string };

export function paletteFrom(t: Tokens): OfficePalette {
  const { dark, bg, raise, line, ink, soft, card, accent } = t;
  const floor = mix(bg, raise, dark ? 0.5 : 0.62);
  const asks = apart(dark ? accent : mix(accent, "#ffffff", 0.08), dark ? "#f0b35a" : "#d08a1e");
  return {
    dark,
    bg,
    floor,
    grid: mix(floor, ink, dark ? 0.08 : 0.07),
    room: dark ? mix(raise, ink, 0.05) : mix(card, bg, 0.3),
    rim: dark ? mix(raise, ink, 0.16) : mix(line, ink, 0.1),
    desk: dark ? mix(raise, ink, 0.2) : mix(card, accent, 0.06),
    leg: dark ? mix(raise, ink, 0.08) : mix(line, ink, 0.28),
    chair: dark ? mix(raise, accent, 0.42) : mix(card, accent, 0.5),
    frame: dark ? "#0c0d11" : "#2b2c33",
    screenOff: dark ? "#161820" : "#41434c",
    ink,
    soft,
    line,
    state: {
      need: asks.need,
      work: asks.work,
      idle: idleFor(accent, dark),
      sleep: dark ? "#9aa6d6" : "#7480b8",
      off: dark ? mix(raise, ink, 0.25) : mix(line, ink, 0.2),
    },
  };
}

// any CSS colour as #rrggbb, through a canvas (the browser knows every colour syntax)
let probe: CanvasRenderingContext2D | null = null;
function norm(c: string, fallback: string): string {
  const s = c.trim();
  if (!s) return fallback;
  if (parse(s)) return hex(parse(s)!);
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return fallback;
  probe.fillStyle = fallback;
  probe.fillStyle = s;
  return parse(String(probe.fillStyle)) ? hex(parse(String(probe.fillStyle))!) : fallback;
}

export function readPalette(): OfficePalette {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const v = (name: string, fallback: string) => norm(cs.getPropertyValue(name), fallback);
  const dark = root.dataset.theme === "dark";
  return paletteFrom({
    dark,
    bg: v("--bg", dark ? "#161514" : "#ffffff"),
    raise: v("--raise", dark ? "#272523" : "#efedea"),
    line: v("--line", dark ? "#312f2c" : "#e6e3df"),
    ink: v("--ink", dark ? "#ecebe8" : "#1d1b19"),
    soft: v("--soft", dark ? "#b0aba4" : "#5f5a54"),
    card: v("--card", dark ? "#161514" : "#ffffff"),
    accent: v("--ginger", dark ? "#f0a15a" : "#c4631a"),
  });
}
