// App's core state: the view, the session list and transcript, prefs, theme, the sidebar drawer, debug; and the
// effects that keep them in step with the hash, the theme and the server.
import { PHONE_Q } from "../mobile/useSize";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { type AuthOptions, type HerdrAgent, type ModelOption, type Prefs, type SessionInfo, type Writer, getPrefs, listSessions } from "../lib/api";
import { DARK_BY_DEFAULT } from "../lib/look";
import { type Info, type Route, type View } from "../lib/lib";
import { type Item } from "../lib/transcript";
import { readRoute, viewOf } from "./routing";
import { useCallbackStable } from "./helpers";

const LIST_EVENTS: BusEventType[] = ["sessions.changed", "turn.ended"];

export function useAppState(setRoute: Dispatch<SetStateAction<Route>>) {
  const [view, setView] = useState<View>(viewOf);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  // messages typed while a turn runs wait here and go out, in order, when it ends
  const [queue, setQueue] = useState<{ prompt: string; attachments: { path: string; mediaType: string }[] }[]>([]);
  const [model, setModel] = useState<string | undefined>();
  const [newCwd, setNewCwd] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [dark, setDark] = useState(() => (localStorage.getItem("purrbot-theme") ?? (DARK_BY_DEFAULT ? "dark" : "light")) === "dark");
  // phone (< 640 px): the sidebar is a drawer, closed by default, and closes after a pick (mobile app, Nat 2026-11-29).
  // From 640 px (iPad mini, iPhone Duo open) it stays beside the page: a split view (mobile design, Nat 2026-12-07)
  const narrowQ = typeof window !== "undefined" ? window.matchMedia(PHONE_Q) : null;
  const [narrow, setNarrow] = useState(() => Boolean(narrowQ?.matches));
  useEffect(() => {
    if (!narrowQ) return;
    const on = () => setNarrow(narrowQ.matches);
    narrowQ.addEventListener("change", on);
    return () => narrowQ.removeEventListener("change", on);
  }, []);
  // closed on a narrow screen, and inside an iOS app tab (?inapp=1, the iPad Office tab): the app's tabs are the menu there
  const [sideOpen, setSideOpen] = useState(() => !narrowQ?.matches && !/[?&]inapp=1\b/.test(location.hash));
  useEffect(() => {
    if (!narrow) return;
    const close = () => setSideOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [narrow]);
  const [inject, setInject] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ pinnedSessions: [], pinnedFolders: [], auth: {}, model: {}, args: {} });
  const [herdr, setHerdr] = useState<HerdrAgent[]>([]);
  const [authOpts, setAuthOpts] = useState<AuthOptions | null>(null);
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [writer, setWriter] = useState<Writer>(null);
  const [phase, setPhase] = useState<{ label: string; since: number } | null>(null);
  const [debugOpen, setDebugOpen] = useState(() => location.search.includes("debug") || localStorage.getItem("purrbot-debug") === "1");
  const [claudeDebug, setClaudeDebug] = useState(() => localStorage.getItem("purrbot-claude-debug") === "1");
  useEffect(() => {
    localStorage.setItem("purrbot-debug", debugOpen ? "1" : "0");
  }, [debugOpen]);
  useEffect(() => {
    localStorage.setItem("purrbot-claude-debug", claudeDebug ? "1" : "0");
  }, [claudeDebug]);
  const abort = useRef<AbortController | null>(null);
  const turn = useRef<{ id: string; sessionId: string | null } | null>(null); // the turn this page started, for Stop
  const busyRef = useRef(false);
  const sendRef = useRef<((p: string, a: { path: string; mediaType: string }[]) => void) | null>(null);
  const hadWriter = useRef(false);
  const clearInject = useCallbackStable(() => setInject(null));

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("purrbot-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    // a hash change that only moves the view (or another query flag) keeps the same route object: no reload
    const on = () => {
      const r = readRoute();
      setRoute((old) => (JSON.stringify(old) === JSON.stringify(r) ? old : r));
      setView(viewOf());
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);

  const refreshList = useCallback(async () => {
    try {
      setSessions(await listSessions());
      setListError(null);
    } catch (e) {
      setListError((e as Error).message);
    }
  }, []);
  // the sidebar's list: again when a transcript is written or a turn ends anywhere on the machine (bus), at most every 10 s
  useLive(LIST_EVENTS, () => void refreshList(), { gapMs: 10_000 });
  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await (await fetch("/api/info")).json());
    } catch {
      /* footer only */
    }
  }, []);
  useEffect(() => {
    // (the list's first load is useLive's above)
    refreshInfo();
    getPrefs()
      .then((p) => setPrefs({ ...p, model: p.model ?? {}, args: p.args ?? {}, pinnedFolders: [...new Set(p.pinnedFolders)] }))
      .catch(() => {});
  }, [refreshList, refreshInfo]);
  return {
    view, setView, sessions, listError, items, setItems, loading, setLoading, busy, setBusy, queue, setQueue, model, setModel,
    newCwd, setNewCwd, info, dark, setDark, narrow, sideOpen, setSideOpen, inject, setInject, prefs, setPrefs, herdr, setHerdr,
    authOpts, setAuthOpts, models, setModels, writer, setWriter, phase, setPhase, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug,
    abort, turn, busyRef, sendRef, hadWriter, clearInject, refreshList, refreshInfo,
  };
}
export type AppState = ReturnType<typeof useAppState>;
