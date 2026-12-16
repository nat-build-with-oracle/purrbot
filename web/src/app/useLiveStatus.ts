// Which sessions are working or waiting (fetched when the bus says so, lib/data.ts useLive), with the bell's notes and
// the toasts they leave.
import { useCallback, useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { type SessionInfo, getHerdr, getWaitingInfo, getWorking } from "../lib/api";
import { botKeyOf } from "../lib/bots";
import { botName, titleOf } from "../lib/lib";
import { chime } from "../lib/chime";
import { firstChime, onScreen } from "../lib/calm";
import { loadNotes, saveNotes, type Note } from "../components/Notifications";
import { plain } from "./helpers";
import { type AppState } from "./useAppState";

// herdr panes (watch.ts looks every 3 s while a page listens), turns, permission cards
const AGENT_EVENTS: BusEventType[] = ["agents.changed"];
const WORKING_EVENTS: BusEventType[] = ["working.changed", "agents.changed"];
const APPROVAL_EVENTS: BusEventType[] = ["approvals.changed"];

export function useLiveStatus({ sessions, setHerdr }: { sessions: SessionInfo[] | null; setHerdr: AppState["setHerdr"] }) {
  // which sessions are live in herdr panes (Heeler's Console idea) and which a purrbot turn is writing
  const [working, setWorking] = useState<string[]>([]);
  // sessions waiting for the human (an approval card): their dot becomes "!" and a short chime plays once
  const [waiting, setWaiting] = useState<string[]>([]);
  const heard = useRef(new Set<string>());
  // the bell: every chime and every finished turn leaves a note (Notifications.tsx)
  const [notes, setNotesState] = useState<Note[]>(loadNotes);
  const setNotes = useCallback((n: Note[]) => (setNotesState(n), saveNotes(n)), []);
  const sessionsRef = useRef<SessionInfo[] | null>(null);
  sessionsRef.current = sessions;
  const wasWorking = useRef<Set<string> | null>(null);
  const addNotes = useCallback((ids: string[], kind: Note["kind"]) => {
    if (!ids.length) return;
    const at = Date.now();
    const made = ids.map((sid): Note => {
      const s = sessionsRef.current?.find((x) => x.sessionId === sid);
      const w = waitInfo.current.find((x) => x.session === sid);
      const cwd = s?.cwd ?? w?.cwd ?? "";
      // a session too new for the list: its bot's name (and the tool it asks for), never a bare id
      const title = s ? titleOf(s) : cwd ? `${botName(botKeyOf(cwd).key)}${w?.tool ? ` · ${w.tool}` : ""}` : sid.slice(0, 8);
      return { id: `${kind}:${sid}:${at}`, kind, sessionId: sid, title, cwd, at, read: kind === "done" || onScreen(sid) };
    });
    // a session too new for the page's list: ask the server for its folder and title, then rename the note
    for (const n of made)
      if (!sessionsRef.current?.some((x) => x.sessionId === n.sessionId))
        fetch(`/api/sessions/${n.sessionId}/meta`)
          .then((r) => (r.ok ? (r.json() as Promise<{ cwd: string; title: string }>) : null))
          .then((m) => {
            if (!m) return;
            const fix = (x: Note) => (x.id === n.id ? { ...x, cwd: x.cwd || m.cwd, title: m.title ? `${botName(botKeyOf(m.cwd).key)} · ${plain(m.title).slice(0, 70)}` : x.title } : x);
            setNotesState((prev) => {
              const next = prev.map(fix);
              saveNotes(next);
              return next;
            });
            setToasts((t) => t.map(fix));
          })
          .catch(() => {});
    setNotesState((prev) => {
      const next = [...made, ...prev].slice(0, 50);
      saveNotes(next);
      return next;
    });
    const loud = made.filter((n) => n.kind === "waiting" && !n.read);
    if (!loud.length) return;
    setToasts((t) => [...loud, ...t].slice(0, 3));
    for (const n of loud) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 8000);
  }, []);
  const [toasts, setToasts] = useState<Note[]>([]);
  const waitInfo = useRef<{ session: string | null; cwd?: string; tool: string }[]>([]);
  // each list is fetched again when the server's bus says it changed (lib/bus.ts), on focus, and on a slow safety poll
  useLive(AGENT_EVENTS, () => void getHerdr().then(setHerdr).catch(() => {}), { gapMs: 3000 });
  useLive(WORKING_EVENTS, () =>
    void getWorking()
      .then((w) => {
        // a session that was being written and is not any more: its turn ended
        if (wasWorking.current) addNotes([...wasWorking.current].filter((x) => !w.includes(x)), "done");
        wasWorking.current = new Set(w);
        setWorking(w);
      })
      .catch(() => {}),
    { gapMs: 3000 },
  );
  useLive(APPROVAL_EVENTS, () =>
    void getWaitingInfo()
      .then((info) => ((waitInfo.current = info), [...new Set(info.map((x) => x.session).filter((x): x is string => Boolean(x)))]))
      .then((w) => {
        const fresh = w.filter((x) => !heard.current.has(x));
        heard.current = new Set(w);
        if (fresh.length) {
          if (fresh.some((x) => !onScreen(x) && firstChime(x))) chime();
          addNotes(fresh, "waiting");
        }
        setWaiting(w);
      })
      .catch(() => {}),
  );
  return { working, waiting, notes, setNotes, toasts, setToasts };
}
