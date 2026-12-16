// Loading a session's transcript: on a route change (or a reset for a new one), and back from the terminal.
import { useCallback, useEffect } from "react";
import { cachedHistory, loadSession } from "../lib/api";
import { type Route, type View } from "../lib/lib";
import { t } from "../lib/i18n";
import { fromHistory, lastModel } from "../lib/transcript";
import { viewOf } from "./routing";
import { type AppState } from "./useAppState";

type Deps = Pick<AppState, "setLoading" | "setItems" | "setModel" | "abort" | "setBusy" | "setNewCwd" | "setView" | "refreshInfo"> & {
  route: Route;
  view: View;
  sessionId: string | null;
};

export function useRouteHistory({ setLoading, setItems, setModel, abort, setBusy, route, setNewCwd, setView, view, sessionId, refreshInfo }: Deps) {
  const loadHistory = useCallback(async (id: string) => {
    // what this page already has of it is shown at once; the load below replaces it with the latest
    const cached = cachedHistory(id);
    if (cached) {
      setItems(fromHistory(cached));
      setModel(lastModel(cached));
    } else setLoading(true);
    try {
      const msgs = await loadSession(id);
      setItems(fromHistory(msgs));
      setModel(lastModel(msgs));
    } catch (e) {
      setItems([{ kind: "meta", id: "err", text: t("Could not load this session: @error", { "@error": (e as Error).message }), tone: "error" }]);
    } finally {
      setLoading(false);
    }
  }, []);

  // route changes: load the session, or reset for a new one
  useEffect(() => {
    abort.current?.abort();
    setBusy(false);
    if (route.page === "session") loadHistory(route.id);
    else {
      setItems([]);
      setModel(undefined);
    }
    if (route.page === "new") setNewCwd(route.cwd || "");
    setView(route.page === "session" || route.page === "new" ? viewOf() : "chat");
  }, [route, loadHistory]);

  // coming back from the terminal: the TUI may have added turns
  useEffect(() => {
    refreshInfo();
    if (view === "chat" && sessionId) loadHistory(sessionId);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
}
