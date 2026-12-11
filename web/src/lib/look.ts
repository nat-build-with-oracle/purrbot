// Which look the page wears (Nat 2026-12-06: "if we stay in this repo we should [be able to] select theme and we should
// support the buildwithoracle theme too"). Every site has its default: ginger Classic, lilac Purple, flame Claude look, and the page
// purrbot serves itself Classic. Settings > This browser > Look picks another; the choice is kept in this browser
// (localStorage) and applied on a reload, because a look changes the frame (sidebar, top bar, cats), not only colours.
import { SITE } from "./host";
import { t } from "./i18n";
import siameseBrand from "../assets/cats/brand.png";

export type Look = "classic" | "purple" | "claude" | "oracle";

export const LOOKS: { id: Look; name: string; note: string; site?: string; swatch: [string, string, string] }[] = [
  { id: "classic", name: t("Classic"), note: t("purrbot's own page: warm paper and ginger"), site: "ginger", swatch: ["#ffffff", "#e8892b", "#1d1b19"] },
  { id: "purple", name: t("Purple"), note: t("cc-chat-ui's Pop colours and Avenir Next"), site: "lilac", swatch: ["#f5f5fc", "#6842d8", "#25243b"] },
  { id: "claude", name: t("Claude look"), note: t("claude.ai's colours, serif headings, dark"), site: "flame", swatch: ["#181818", "#e08b6c", "#ececec"] },
  { id: "oracle", name: "Build with Oracle", note: t("buildwithoracle.com: night navy, oracle green"), swatch: ["#070a12", "#22c55e", "#60a5fa"] },
];

export const SITE_LOOK_DEFAULT: Look = SITE === "lilac" ? "purple" : SITE === "flame" ? "claude" : "classic";

// Built-in looks (Nat 2026-12-07: "we should open builtin or skin mode"): purrbot's own page wears any look, picked with
// ?look=purple|claude|oracle|classic in the address. It is kept like Settings > Look, then dropped from the address bar.
{
  const q = new URLSearchParams(location.search);
  const want = q.get("look");
  if (want && LOOKS.some((l) => l.id === want)) {
    if (want === SITE_LOOK_DEFAULT) localStorage.removeItem("purrbot-look");
    else localStorage.setItem("purrbot-look", want);
    if (localStorage.getItem("purrbot-look-last") !== want) localStorage.removeItem("purrbot-theme");
    localStorage.setItem("purrbot-look-last", want);
    q.delete("look");
    const rest = q.toString();
    history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
  }
}
const stored = localStorage.getItem("purrbot-look");
export const LOOK: Look = LOOKS.some((l) => l.id === stored) ? (stored as Look) : SITE_LOOK_DEFAULT;

// The looks besides Classic share the newer frame: SiteSidebar, the Connect card and the Siamese cats
export const NEW_FRAME = LOOK !== "classic";
// Dark until the theme switch says otherwise
export const DARK_BY_DEFAULT = LOOK === "claude" || LOOK === "oracle";
// The brand mark: the blue point Siamese in the newer looks (whatever site they open on), purrbot's own cat in Classic
export const BRAND = NEW_FRAME ? siameseBrand : "/purrbot.png";

// Density of the list rows (styles.css): Default, Comfortable or Compact, like Gmail. Unlike the look it needs no
// reload: only CSS variables change.
export type Density = "default" | "comfortable" | "compact";
export const DENSITIES: { id: Density; name: string; note: string; lines: number }[] = [
  { id: "default", name: t("Default"), note: t("room to breathe"), lines: 2 },
  { id: "comfortable", name: t("Comfortable"), note: t("a little tighter"), lines: 3 },
  { id: "compact", name: t("Compact"), note: t("most rows on screen"), lines: 4 },
];
export function getDensity(): Density {
  const v = localStorage.getItem("purrbot-density");
  return DENSITIES.some((d) => d.id === v) ? (v as Density) : "default";
}
export function applyDensity(d: Density = getDensity()) {
  if (d === "default") delete document.documentElement.dataset.density;
  else document.documentElement.dataset.density = d;
}
export function setDensity(d: Density) {
  if (d === "default") localStorage.removeItem("purrbot-density");
  else localStorage.setItem("purrbot-density", d);
  applyDensity(d);
}

export function setLook(next: Look) {
  if (next === SITE_LOOK_DEFAULT) localStorage.removeItem("purrbot-look");
  else localStorage.setItem("purrbot-look", next);
  // a new look starts in its own default theme (Claude look and Build with Oracle dark, the others light)
  localStorage.removeItem("purrbot-theme");
  location.reload();
}
