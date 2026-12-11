// Where the purrbot server is.
//
// Served by purrbot itself (the normal case): same origin, nothing changes.
// A hosted copy (ginger/lilac/flame.buildwithoracle.com, built with VITE_SITE; Nat 2026-12-06): the page lives on its own
// subdomain and talks to the machine named by ?host= (localhost:<port> on this computer, or the machine's
// https address on the tailnet). The choice is kept in localStorage, like maw-ui's god.buildwithoracle.com.
import { t } from "./i18n";

const KEY = "purrbot-host";
const RECENT = "purrbot-host-recent";
const USED = "purrbot-host-used"; // origin -> when this browser last opened it (the Connect screen's "2 h ago")

export const SITE = ((import.meta.env.VITE_SITE as string | undefined) ?? "").trim();
export const hosted = SITE !== "";

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;
export const isLoopback = (origin: string) => LOOPBACK.test(new URL(origin).hostname);

// "localhost:1234", "white", "https://box.example" -> an origin, or null when it is not one
export function canonical(input: string): string | null {
  let s = input.trim().replace(/\/+$/, "");
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    const host = s.split("/")[0].replace(/:\d+$/, "");
    s = (LOOPBACK.test(host) ? "http://" : "https://") + s;
  }
  try {
    const u = new URL(s);
    if (u.username || u.password || u.search || u.hash || (u.pathname && u.pathname !== "/")) return null;
    return u.origin;
  } catch {
    return null;
  }
}

// An https page may only call http on this computer (browsers block other mixed content)
export function blockedByHttps(origin: string) {
  if (location.protocol !== "https:" || !origin.startsWith("http://")) return false;
  return !LOOPBACK.test(new URL(origin).hostname);
}

export function recentHosts(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function usedMap(): Record<string, number> {
  try {
    const m = JSON.parse(localStorage.getItem(USED) ?? "{}");
    return m && typeof m === "object" && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
}
export const usedAt = (origin: string): number | null => (typeof usedMap()[origin] === "number" ? usedMap()[origin] : null);
function touch(origin: string) {
  const keep = new Set(recentHosts());
  const m = Object.fromEntries(Object.entries(usedMap()).filter(([k]) => keep.has(k)));
  m[origin] = Date.now();
  localStorage.setItem(USED, JSON.stringify(m));
}

function remember(origin: string) {
  localStorage.setItem(RECENT, JSON.stringify([origin, ...recentHosts().filter((x) => x !== origin)].slice(0, 8)));
  touch(origin);
}

// ?host= in the query or in the hash route (#/s/<id>?host=...): store it, then drop it from the address bar
function fromUrl(): string | null {
  const u = new URL(location.href);
  let raw = u.searchParams.get("host");
  if (raw !== null) u.searchParams.delete("host");
  const [route, query = ""] = u.hash.split("?");
  const hq = new URLSearchParams(query);
  if (hq.has("host")) {
    raw ??= hq.get("host");
    hq.delete("host");
    u.hash = hq.size ? `${route}?${hq}` : route;
  }
  if (raw === null) return null;
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  return canonical(raw);
}

function initial(): string {
  if (!hosted) return "";
  const picked = fromUrl();
  if (picked) {
    localStorage.setItem(KEY, picked);
    remember(picked);
  }
  const stored = localStorage.getItem(KEY) ?? "";
  if (stored && !picked) touch(stored); // opened again: "used now" on the Connect screen
  return stored;
}

let origin = initial();

export const backend = () => origin;
export const backendLabel = () => (origin ? new URL(origin).host : location.host);
// Where the machine is, in the sidebar footer of every look: "this computer" for a local server, else "on the tailnet"
export const machineWhere = () =>
  !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname) ? t("this computer") : t("on the tailnet");

export function setBackend(next: string | null) {
  if (next) {
    localStorage.setItem(KEY, next);
    remember(next);
    sessionStorage.removeItem(PICKING);
  } else localStorage.removeItem(KEY);
  origin = next ?? "";
}

// "Change machine": forget the machine and open the Connect screen. It still finds and lists machines, but it does not
// connect to one by itself while the person is picking (this tab only).
const PICKING = "purrbot-picking";
export const picking = () => sessionStorage.getItem(PICKING) === "1";
export function changeMachine() {
  sessionStorage.setItem(PICKING, "1");
  setBackend(null);
  location.reload();
}

// "/api/..." on the purrbot server; anything else (the page's own files, data: URLs) unchanged
export const apiUrl = (path: string) => (origin && path.startsWith("/api/") ? origin + path : path);

export const wsUrl = (path: string) => (origin || location.origin).replace(/^http/, "ws") + path;

// Every fetch("/api/...") in the app goes to the chosen machine (one patch instead of ~90 call sites)
export function installHostRouting() {
  if (!origin) return;
  const f = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => f(typeof input === "string" ? apiUrl(input) : input, init)) as typeof fetch;
}
