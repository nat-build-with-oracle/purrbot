// Sending a message: into the terminal, into the queue, into a live writer, or as a streamed turn of its own.
import { type Dispatch, type SetStateAction, useCallback } from "react";
import { type Permission, type TurnEvent, type Writer, runTurn, sendToLive } from "../lib/api";
import { type Route, type View } from "../lib/lib";
import { t } from "../lib/i18n";
import { addBlocks } from "../lib/transcript";
import { type AppState } from "./useAppState";

type Deps = Pick<AppState, "setInject" | "busyRef" | "setQueue" | "setItems" | "abort" | "turn" | "setBusy" | "setPhase" | "setModel" | "claudeDebug" | "refreshList"> & {
  view: View;
  sessionId: string | null;
  liveWriter: Writer;
  route: Route;
  setRoute: Dispatch<SetStateAction<Route>>;
  cwd: string;
  auth: string;
  modelChoice: string;
  args: string;
  wsBot: { id: string } | undefined;
  wsId: string;
  permission: Permission;
};

export function useSendTurn({ view, setInject, busyRef, setQueue, sessionId, liveWriter, setItems, abort, turn, setBusy, setPhase, setModel, route, setRoute, cwd, auth, modelChoice, args, claudeDebug, wsBot, wsId, permission, refreshList }: Deps) {
  const send = useCallback(
    async (prompt: string, attachments: { path: string; mediaType: string }[] = []) => {
      if (view === "terminal") return setInject(prompt);
      if (busyRef.current) return setQueue((q) => [...q, { prompt, attachments }]);
      if (sessionId && liveWriter) {
        setItems((it) => [...it, { kind: "user", id: `u${Date.now()}`, text: prompt }]);
        try {
          const r = await sendToLive(sessionId, prompt);
          setItems((it) => [...it, { kind: "meta", id: `m${Date.now()}`, text: t("Typed into @to. This view follows its transcript.", { "@to": r.to }) }]);
        } catch (err) {
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (err as Error).message, tone: "error" }]);
        }
        return;
      }
      const ctrl = new AbortController();
      abort.current = ctrl;
      turn.current = { id: crypto.randomUUID(), sessionId };
      setBusy(true);
      busyRef.current = true;
      setItems((it) => [
        ...it,
        ...attachments
          .filter((a) => a.mediaType.startsWith("image/"))
          .map((a, i) => ({ kind: "meta" as const, id: `a${Date.now()}${i}`, text: t("Attached image @name", { "@name": a.path.split("/").pop() ?? "" }) })),
        { kind: "user", id: `u${Date.now()}`, text: prompt },
      ]);
      let live = "";
      let thinking = "";
      setPhase({ label: t("Starting Claude Code"), since: Date.now() });
      const onEvent = (e: TurnEvent) => {
        if (e.type === "init") {
          setModel(e.model);
          if (turn.current) turn.current.sessionId = e.sessionId;
          if (route.page === "new") history.replaceState(null, "", `#/s/${e.sessionId}`);
        } else if (e.type === "approval") {
          setPhase({ label: t("Waiting for you: @tool", { "@tool": e.tool }), since: Date.now() });
          setItems((it) => [...it, { kind: "approval", id: e.id, tool: e.tool, input: e.input, state: "waiting" }]);
        } else if (e.type === "approval_done") {
          setItems((it) => it.map((x) => (x.kind === "approval" && x.id === e.id ? { ...x, state: e.allow ? "allowed" : "denied" } : x)));
        } else if (e.type === "recall") {
          setItems((it) => [...it, { kind: "recall", id: `recall${Date.now()}`, ms: e.ms, hits: e.hits }]);
        } else if (e.type === "phase") {
          setPhase({ label: e.phase === "thinking" ? t("Thinking") : e.phase === "writing" ? t("Writing") : t("Running @tool", { "@tool": e.tool ?? t("a tool") }), since: Date.now() });
        } else if (e.type === "thinking_delta") {
          thinking += e.text;
          setItems((it) => {
            const last = it[it.length - 1];
            if (last?.kind === "thinking" && last.live) return [...it.slice(0, -1), { ...last, text: thinking }];
            return [...it, { kind: "thinking", id: `think${Date.now()}`, text: thinking, live: true }];
          });
        } else if (e.type === "delta") {
          live += e.text;
          setItems((it) => {
            const last = it[it.length - 1];
            if (last?.kind === "assistant" && last.live) return [...it.slice(0, -1), { ...last, text: live }];
            return [...it, { kind: "assistant", id: `live${Date.now()}`, text: live, live: true }];
          });
        } else if (e.type === "assistant" || e.type === "user") {
          live = "";
          if (e.type === "assistant" && e.blocks.some((b) => b.type === "thinking")) thinking = "";
          // the finished message replaces the live previews of the same text and thinking
          setItems((it) =>
            addBlocks(
              it.filter((x) => !(x.kind === "assistant" && x.live) && !(x.kind === "thinking" && x.live && e.blocks.some((b) => b.type === "thinking"))),
              e.type,
              e.blocks,
            ),
          );
          if (e.type === "user") setPhase({ label: t("Reading the result"), since: Date.now() });
        } else if (e.type === "result") {
          // the line is parts joined by " · ": the time, the turns, then the tools that were refused, when there are any
          const parts = [`${(e.ms / 1000).toFixed(1)} s`, e.turns === 1 ? t("1 turn") : t("@n turns", { "@n": e.turns })];
          if (e.denied?.length) parts.push(t("denied: @tools", { "@tools": [...new Set(e.denied)].join(", ") }));
          setItems((it) => [
            ...it,
            { kind: "meta", id: `r${Date.now()}`, text: parts.join(" · ") },
          ]);
          if (route.page === "new") setRoute({ page: "session", id: e.sessionId });
        } else if (e.type === "error") {
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: e.message, tone: "error" }]);
        }
      };
      try {
        await runTurn(
          { prompt, cwd, sessionId, auth, model: modelChoice || undefined, args, debug: claudeDebug, attachments, workspace: wsBot ? wsId : undefined, bot: wsBot?.id, turnId: turn.current.id, permissionMode: permission, origin: "human", via: "web" },
          onEvent,
          ctrl.signal,
        );
      } catch (err) {
        if ((err as Error).name !== "AbortError")
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (err as Error).message, tone: "error" }]);
        else setItems((it) => [...it, { kind: "meta", id: `s${Date.now()}`, text: t("Stopped") }]);
      } finally {
        setPhase(null);
        setBusy(false);
        busyRef.current = false;
        abort.current = null;
        refreshList();
      }
    },
    [view, route, cwd, sessionId, auth, modelChoice, args, refreshList, liveWriter, claudeDebug],
  );
  return send;
}
