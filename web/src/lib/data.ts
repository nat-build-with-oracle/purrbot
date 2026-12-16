// One way for a page to read server data (Nat 2026-12-16: "one data path for the whole app"). Before, 20 components
// each polled their route on a timer (0.5-15 s). useData(key, fetcher, { on }) instead:
//   - shows what this page already has for the key at once (a shared cache: memory, and localStorage with persist),
//   - fetches when the component mounts, when the server's bus (lib/bus.ts) sends an event the key listens `on`, when
//     the window comes back into focus, and on a slow safety poll (SAFETY_MS) for anything the bus cannot see,
//   - shares one request between every component that wants the same key at the same time,
//   - never fetches the same key twice within MIN_GAP_MS (a turn writes its transcript many times a second).
// An event can be narrowed with match(e): a chat page listens only to sessions.changed that name its own session.
import { useCallback, useEffect, useRef, useState } from "react";
import { onBus, type BusEventType, type BusMessage } from "./bus";

export const SAFETY_MS = 60_000;
export const MIN_GAP_MS = 1000;

export type DataOptions<T> = {
  /** bus events that mean this key's data changed */
  on?: readonly BusEventType[];
  /** only the events this returns true for (default: every event of the types in `on`) */
  match?: (e: BusMessage) => boolean;
  /** keep the last answer in localStorage too, so the first paint of the next visit has it */
  persist?: boolean;
  /** ms between safety fetches; 0 = none */
  safetyMs?: number;
  /** false: do not fetch (the key is not ready yet); the cached value is still shown */
  enabled?: boolean;
  /** what to show before anything is known */
  initial?: T;
};
export type DataState<T> = { data: T | undefined; error: string | null; loading: boolean; at: number | null; refresh: () => Promise<void> };
type Entry = { data?: unknown; at: number | null; error: string | null; inflight?: Promise<void>; subs: Set<() => void>; last: number; trail?: ReturnType<typeof setTimeout>; again?: boolean };

const cache = new Map<string, Entry>();
const PREFIX = "purrbot-data:";
const entry = (key: string): Entry => {
  let e = cache.get(key);
  if (!e) cache.set(key, (e = { at: null, error: null, subs: new Set(), last: 0 }));
  return e;
};
function fromStorage(key: string): { data: unknown; at: number } | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? "null");
  } catch {
    return null;
  }
}

/** fetch a key now (shared with any fetch of it already running); `force` skips the MIN_GAP_MS rule */
export async function load<T>(key: string, fetcher: () => Promise<T>, o: { persist?: boolean; force?: boolean } = {}): Promise<void> {
  const e = entry(key);
  // asked while a fetch runs: that fetch may have started before the change, so one more follows it
  if (e.inflight) {
    if (!o.force) e.again = true;
    return e.inflight;
  }
  // too soon after the last fetch: one more fetch at the end of the gap, so the last change is never missed
  const wait = MIN_GAP_MS - (Date.now() - e.last);
  if (!o.force && wait > 0) {
    e.trail ??= setTimeout(() => ((e.trail = undefined), void load(key, fetcher, { ...o, force: true })), wait);
    return;
  }
  e.last = Date.now();
  e.inflight = fetcher()
    .then((d) => {
      e.data = d;
      e.at = Date.now();
      e.error = null;
      if (o.persist)
        try {
          localStorage.setItem(PREFIX + key, JSON.stringify({ data: d, at: e.at }));
        } catch {}
    })
    .catch((err) => {
      e.error = String((err as Error)?.message ?? err);
    })
    .finally(() => {
      e.inflight = undefined;
      for (const s of [...e.subs]) s();
      if (e.again) {
        e.again = false;
        void load(key, fetcher, o.persist ? { persist: true } : {});
      }
    });
  return e.inflight;
}

/** set a key's value by hand (after a write the page made itself), and tell every component showing it */
export function setData<T>(key: string, data: T) {
  const e = entry(key);
  e.data = data;
  e.at = Date.now();
  for (const s of [...e.subs]) s();
}

export function useData<T>(key: string, fetcher: () => Promise<T>, o: DataOptions<T> = {}): DataState<T> {
  const e = entry(key);
  if (e.data === undefined && o.persist) {
    const s = fromStorage(key);
    if (s) ((e.data = s.data), (e.at = s.at));
  }
  const [, bump] = useState(0);
  const f = useRef(fetcher);
  f.current = fetcher;
  const opts = useRef(o);
  opts.current = o;
  const enabled = o.enabled !== false;
  const refresh = useCallback(() => load(key, () => f.current(), { persist: opts.current.persist, force: true }), [key]);
  useEffect(() => {
    const ent = entry(key);
    const sub = () => bump((n) => n + 1);
    ent.subs.add(sub);
    if (!enabled) return () => void ent.subs.delete(sub);
    const go = () => void load(key, () => f.current(), { persist: opts.current.persist });
    void load(key, () => f.current(), { persist: opts.current.persist, force: true });
    const off = opts.current.on?.length ? onBus(opts.current.on, (ev) => (!opts.current.match || ev.type === "reconnected" || opts.current.match(ev)) && go()) : () => {};
    const focus = () => document.visibilityState === "visible" && go();
    addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    const ms = opts.current.safetyMs ?? SAFETY_MS;
    const poll = ms ? setInterval(() => document.visibilityState === "visible" && go(), ms) : null;
    return () => {
      ent.subs.delete(sub);
      off();
      removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      if (poll) clearInterval(poll);
    };
  }, [key, enabled]);
  return { data: (e.data as T | undefined) ?? o.initial, error: e.error, loading: Boolean(e.inflight) || (e.at === null && enabled), at: e.at, refresh };
}

/** a bus listener as a hook: run `fn` when one of these events comes (for code that is not a fetch: notes, chimes) */
export function useBus(types: readonly BusEventType[], fn: (e: BusMessage) => void, enabled = true) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => (enabled ? onBus(types, (e) => f.current(e)) : undefined), [types.join(","), enabled]);
}

/**
 * For code that keeps its own state (notes, chimes, several fetches at once): run `fn` now, then when one of these bus
 * events comes, when the window is back in focus and on the safety poll. Calls closer than MIN_GAP_MS become one call at
 * the end of the gap. A new `key` (another room, another session) starts over: `fn` runs at once again.
 */
export function useLive(types: readonly BusEventType[], fn: (e?: BusMessage) => void, o: { safetyMs?: number; enabled?: boolean; match?: (e: BusMessage) => boolean; key?: string; gapMs?: number } = {}) {
  const f = useRef(fn);
  f.current = fn;
  const match = useRef(o.match);
  match.current = o.match;
  const enabled = o.enabled !== false;
  const ms = o.safetyMs ?? SAFETY_MS;
  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    let trail: ReturnType<typeof setTimeout> | null = null;
    const run = (e?: BusMessage) => {
      const wait = (o.gapMs ?? MIN_GAP_MS) - (Date.now() - last);
      if (wait > 0) {
        trail ??= setTimeout(() => ((trail = null), run(e)), wait);
        return;
      }
      last = Date.now();
      f.current(e);
    };
    run();
    const off = onBus(types, (e) => (!match.current || e.type === "reconnected" || match.current(e)) && run(e));
    const focus = () => document.visibilityState === "visible" && run();
    addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    const poll = ms ? setInterval(() => document.visibilityState === "visible" && run(), ms) : null;
    return () => {
      off();
      if (trail) clearTimeout(trail);
      removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      if (poll) clearInterval(poll);
    };
  }, [types.join(","), enabled, ms, o.key]); // eslint-disable-line react-hooks/exhaustive-deps
}
