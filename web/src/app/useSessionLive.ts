// The open session's writer (a terminal, a herdr pane or a chat turn elsewhere): its transcript is mirrored, the
// queue drains when a turn ends, and a turn still running elsewhere is noticed.
import { useEffect, useRef } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { type HerdrAgent, forkSessionApi, getApprovals, getWriter, loadSessionIfChanged } from "../lib/api";
import { type View } from "../lib/lib";
import { fromHistory, lastModel } from "../lib/transcript";
import { type AppState } from "./useAppState";

type Deps = Pick<AppState, "setWriter" | "hadWriter" | "setItems" | "setModel" | "writer" | "refreshList" | "queue" | "setQueue" | "sendRef"> & {
  sessionId: string | null;
  view: View;
  busy: boolean;
  herdr: HerdrAgent[];
};

const LIVE_EVENTS: BusEventType[] = ["sessions.changed", "agents.changed", "turn.started", "turn.ended", "approvals.changed"];

export function useSessionLive({ sessionId, view, busy, setWriter, hadWriter, setItems, setModel, writer, refreshList, queue, setQueue, sendRef, herdr }: Deps) {
  // One writer per session (server-enforced). While a terminal or a herdr pane runs this session, the Chat view mirrors
  // its JSONL and the composer types into that process. The mirror reads again when the bus says this session's
  // transcript was written, a pane moved, a turn began or ended or a card came (lib/data.ts useLive), not on a timer.
  useEffect(() => {
    if (!sessionId) setWriter(null);
  }, [sessionId]);
  const stopRef = useRef({ id: sessionId, inFlight: false, again: false });
  stopRef.current.id = sessionId;
  useLive(
    LIVE_EVENTS,
    () => void tick(),
    { enabled: Boolean(sessionId), key: `${sessionId}|${view}|${busy}`, match: (e) => e.type === "agents.changed" || ("ids" in e && e.ids.includes(sessionId!)) || ("id" in e && e.id === sessionId) },
  );
  async function tick() {
    if (!sessionId) return;
    const me = sessionId;
    const stop = () => stopRef.current.id !== me;
    {
      // a load still running (a big transcript): one more after it, so a change during it is not missed
      if (stopRef.current.inFlight) return void (stopRef.current.again = true);
      stopRef.current.inFlight = true;
      try {
        const w = await getWriter(sessionId);
        if (stop()) return;
        setWriter(w);
        const ended = !w && hadWriter.current; // the other writer just finished: one last load shows its final answer
        hadWriter.current = Boolean(w);
        if ((w || ended) && view === "chat" && !busy) {
          const msgs = await loadSessionIfChanged(sessionId);
          // a chat turn running here but started elsewhere may be waiting for an approval: show its cards too
          const pend = w?.by === "chat" ? await getApprovals(sessionId).catch(() => []) : [];
          if (!stop() && (msgs || pend.length)) {
            if (!msgs) return; // unchanged transcript: keep what is on screen (approval cards come with the next change)
            setItems([...fromHistory(msgs), ...pend.map((p) => ({ kind: "approval" as const, id: p.id, tool: p.tool, input: p.input, state: "waiting" as const }))]);
            setModel(lastModel(msgs));
          }
        }
      } catch {
        /* next tick */
      } finally {
        stopRef.current.inFlight = false;
        if (stopRef.current.again && !stop()) {
          stopRef.current.again = false;
          void tick();
        }
      }
    }
  }
  const liveWriter = writer && writer.by !== "chat" ? writer : null;
  const forkHere = (id: string) =>
    forkSessionApi(id)
      .then((r) => (refreshList(), (location.hash = `#/s/${r.sessionId}`)))
      .catch((e) => alert((e as Error).message));
  useEffect(() => {
    if (busy || !queue.length) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    sendRef.current?.(next.prompt, next.attachments);
  }, [busy, queue]);
  // a chat turn still running on this session that this page is not streaming (started before a page change,
  // or in another tab): its JSONL is mirrored every 2.5 s and the status says it is still answering
  const remoteTurn = Boolean(sessionId && writer?.by === "chat" && !busy);
  const remoteSince = useRef(Date.now());
  useEffect(() => {
    if (remoteTurn) remoteSince.current = Date.now();
  }, [remoteTurn]);
  const live = sessionId ? herdr.find((a) => a.sessionId === sessionId) : undefined;
  return { liveWriter, forkHere, remoteTurn, remoteSince, live };
}
