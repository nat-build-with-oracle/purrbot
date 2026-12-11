// Office 3D's colours: run with `bun test web/src/office`. The tokens below are styles.css's, look by look.
import { expect, test } from "bun:test";
import { type Tokens, apart, fromHsl, hueSat, idleFor, mix, paletteFrom, parse } from "../../../web/src/office/palette";

const LOOKS: Record<string, Tokens> = {
  "classic light": { dark: false, bg: "#ffffff", raise: "#efedea", line: "#e6e3df", ink: "#1d1b19", soft: "#5f5a54", card: "#ffffff", accent: "#c4631a" },
  "classic dark": { dark: true, bg: "#161514", raise: "#272523", line: "#312f2c", ink: "#ecebe8", soft: "#b0aba4", card: "#161514", accent: "#f0a15a" },
  "purple light": { dark: false, bg: "#f5f5fc", raise: "#eeeafb", line: "#e7e1fa", ink: "#25243b", soft: "#5d6076", card: "#ffffff", accent: "#6842d8" },
  "purple dark": { dark: true, bg: "#171923", raise: "#2d3244", line: "#464d65", ink: "#f2f3fc", soft: "#bec3d6", card: "#202330", accent: "#bba5ff" },
  "claude light": { dark: false, bg: "#faf9f5", raise: "#ecebe4", line: "#e3e1d8", ink: "#1f1e1d", soft: "#5e5d59", card: "#ffffff", accent: "#b8573a" },
  "claude dark": { dark: true, bg: "#181818", raise: "#2a2a2a", line: "#262626", ink: "#ececec", soft: "#b3b3b3", card: "#1e1e1e", accent: "#e08b6c" },
  "oracle light": { dark: false, bg: "#ffffff", raise: "#eef2f7", line: "#e2e8f0", ink: "#0f172a", soft: "#475569", card: "#ffffff", accent: "#15803d" },
  "oracle dark": { dark: true, bg: "#070a12", raise: "#141b2b", line: "#243044", ink: "#f1f5f9", soft: "#b4bfcf", card: "#070a12", accent: "#4ade80" },
};

test("colour helpers", () => {
  expect(parse("#fff")).toEqual([255, 255, 255]);
  expect(parse("rgb(10, 20, 30)")).toEqual([10, 20, 30]);
  expect(parse("nonsense")).toBeNull();
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  expect(Math.round(hueSat("#22c55e").h)).toBe(142);
});

test("idle is green, unless the look's accent is green: then sky blue", () => {
  expect(idleFor("#4ade80", true)).toBe("#60a5fa"); // Build with Oracle, dark
  expect(idleFor("#15803d", false)).toBe("#2f7fe0"); // Build with Oracle, light
  for (const a of ["#c4631a", "#6842d8", "#e08b6c", "#bba5ff"]) expect(hueSat(idleFor(a, true)).h).toBeGreaterThan(120);
});

test("apart: a warm accent and amber are pushed apart, far hues and greys stay as they are", () => {
  const near = apart("#f0a15a", "#f0b35a"); // Classic dark
  const d = Math.abs(hueSat(near.work).h - hueSat(near.need).h);
  expect(d).toBeGreaterThanOrEqual(25.5);
  expect(hueSat(near.work).h).toBeLessThan(hueSat("#f0a15a").h); // working toward red
  expect(hueSat(near.need).h).toBeGreaterThan(hueSat("#f0b35a").h); // amber toward yellow
  expect(apart("#6842d8", "#d08a1e")).toEqual({ work: "#6842d8", need: "#d08a1e" }); // purple: far already
  expect(apart("#888888", "#d08a1e")).toEqual({ work: "#888888", need: "#d08a1e" }); // grey: no hue
  expect(fromHsl(0, 1, 0.5)).toBe("#ff0000");
  expect(fromHsl(120, 1, 0.25)).toBe("#008000");
});

test("every look, light and dark: five different state colours, and every colour a real one", () => {
  for (const [name, tokens] of Object.entries(LOOKS)) {
    const p = paletteFrom(tokens);
    const states = Object.values(p.state);
    expect(new Set(states).size, name).toBe(5);
    for (const c of [p.floor, p.grid, p.room, p.rim, p.desk, p.leg, p.chair, ...states]) expect(c, name).toMatch(/^#[0-9a-f]{6}$/);
    // working and idle far apart in hue; working and "needs you" too (Classic's ginger sits right next to amber)
    const d = Math.abs(hueSat(p.state.work).h - hueSat(p.state.idle).h);
    expect(Math.min(d, 360 - d), name).toBeGreaterThan(40);
    const e = Math.abs(hueSat(p.state.work).h - hueSat(p.state.need).h);
    expect(Math.min(e, 360 - e), name).toBeGreaterThanOrEqual(25.5);
  }
});
