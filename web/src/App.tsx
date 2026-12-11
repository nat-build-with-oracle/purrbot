import { t } from "./lib/i18n";
import { useEffect, useState } from "react";
import { getConfig, type Config } from "./lib/api";
import { botKeyOf } from "./lib/bots";
import { type Route, type View, setHashParam } from "./lib/lib";
import { ThemeProvider } from "./app/ThemeMenu";
import { SiteSidebar } from "./components/SiteSidebar";
import { PageTabs } from "./components/PageTabs";
import { segmentOfRoute } from "./lib/nav";
import { markOpened } from "./lib/mine";
import { DebugPanel } from "./components/DebugPanel";
import { IdentityProvider } from "./components/identity";
import { Lightbox } from "./components/Lightbox";
import { ActionsProvider, useMenu } from "./components/ContextMenu";
import { SendBar } from "./components/SendBar";
import { CommandPalette } from "./components/CommandPalette";
import { HerdrPicker } from "./components/HerdrPicker";
import { Toasts } from "./components/Notifications";
import { getHerdr } from "./lib/api";
import { botOfSession, sessionsOf, useWorkspace } from "./components/workspace";
import { readRoute } from "./app/routing";
import { useShortcuts } from "./app/useShortcuts";
import { useAppState } from "./app/useAppState";
import { useLiveStatus } from "./app/useLiveStatus";
import { usePrefsActions } from "./app/usePrefsActions";
import { useSessionLive } from "./app/useSessionLive";
import { useTurnSettings } from "./app/useTurnSettings";
import { useRouteHistory } from "./app/useRouteHistory";
import { useSendTurn } from "./app/useSendTurn";
import { sessionActions } from "./app/sessionActions";
import { TopBar } from "./app/TopBar";
import { AppRoutes } from "./app/AppRoutes";
import { useSize } from "./mobile/useSize";
import { MobileTabs } from "./mobile/MobileTabs";
import { MobileToday } from "./mobile/MobileToday";
import { MobileChats } from "./mobile/MobileChats";
import { LiveSheet } from "./mobile/LiveSheet";
import { withPanes } from "./mobile/tone";
import { PairPage } from "./pair/PairPage";

// The app: state and effects live in the hooks under app/, the frame here, the top bar and the pages in app/ too.
export function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const { id: wsId, ws, reload: reloadWs } = useWorkspace();
  const { sendBar, setSendBar, palette, setPalette, paletteNote, setPaletteNote, herdrPick, setHerdrPick } = useShortcuts();
  const menu = useMenu();
  const [config, setConfig] = useState<Config>({});
  useEffect(() => {
    getConfig().then(setConfig).catch(() => {});
  }, [route]);
  const {
    view, setView, sessions, listError, items, setItems, loading, setLoading, busy, setBusy, queue, setQueue, model, setModel,
    newCwd, setNewCwd, info, dark, setDark, narrow, sideOpen, setSideOpen, inject, setInject, prefs, setPrefs, herdr, setHerdr,
    authOpts, setAuthOpts, models, setModels, writer, setWriter, phase, setPhase, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug,
    abort, turn, busyRef, sendRef, hadWriter, clearInject, refreshList, refreshInfo,
  } = useAppState(setRoute);
  const { working, waiting, notes, setNotes, toasts, setToasts } = useLiveStatus({ sessions, setHerdr });
  const { savePrefs, togglePin } = usePrefsActions({ prefs, setPrefs });

  const current = route.page === "session" ? sessions?.find((s) => s.sessionId === route.id) : undefined;
  // the workspace this page belongs to: on a team workspace only its tagged sessions exist, and a turn carries its bot
  const hidden = new Set(prefs.hiddenSessions ?? []);
  const visible = sessions ? sessions.filter((s) => !hidden.has(s.sessionId)) : null;
  const wsSessions = sessionsOf(visible, wsId);
  // Today and Chats count a session working or asking in its herdr pane, as the Office and the Live sheet do
  const phoneLive = withPanes(wsSessions ?? [], working, waiting, herdr);
  const wsBot = ws
    ? route.page === "new" && route.bot
      ? ws.bots.find((b) => b.id === route.bot)
      : route.page === "wbot"
        ? ws.bots.find((b) => b.id === route.bot)
        : botOfSession(current, ws)
    : undefined;
  const sessionId = route.page === "session" ? route.id : null;
  // a session opened in this browser counts as yours (lib/mine.ts): Home and History list it
  useEffect(() => markOpened(sessionId), [sessionId]);
  const cwd = route.page === "session" ? (current?.cwd ?? "") : route.page === "new" ? newCwd : "";
  const termLive = Boolean(sessionId && info?.terminals.some((t) => t.key === sessionId && t.running));
  const { liveWriter, forkHere, remoteTurn, remoteSince, live } = useSessionLive({ sessionId, view, busy, setWriter, hadWriter, setItems, setModel, writer, refreshList, queue, setQueue, sendRef, herdr });
  const { auth, setAuth, modelChoice, args, permission, engineChoice, setEngine, setPermission, setModelChoice, setArgs } = useTurnSettings({ cwd, route, wsBot, config, authOpts, setAuthOpts, prefs, savePrefs, current, setModels });
  useRouteHistory({ setLoading, setItems, setModel, abort, setBusy, route, setNewCwd, setView, view, sessionId, refreshInfo });
  const send = useSendTurn({ view, setInject, busyRef, setQueue, sessionId, liveWriter, setItems, abort, turn, setBusy, setPhase, setModel, route, setRoute, cwd, auth, modelChoice, args, claudeDebug, wsBot, wsId, permission, refreshList });
  sendRef.current = send;

  const actions = sessionActions({ prefs, herdr, setHerdr, refreshList, setHerdrPick, ws, reloadWs, togglePin, sessions, savePrefs, menu });

  // every look keeps the top bar on every page (one place for the sidebar button, the bell, Debug and Theme: Nat
  // 2026-12-08, "make ux menu consistency of each theme")
  const onView = (v: View) => setHashParam("view", v === "chat" ? null : v);
  const canTerminal = Boolean(sessionId || cwd) && !busy && writer?.by !== "chat";
  // phone (Paper page "m · Mobile", Nat 2026-12-07): Today and Chats carry their own header; the top-level pages get
  // the tab bar at the bottom; a chat keeps the whole screen for itself and its composer
  const phone = useSize() === "phone";
  const [liveSheet, setLiveSheet] = useState(false);
  // ...?live=1 in the address opens the Live board sheet (a link from a notification or the iOS app); moving anywhere
  // else (a row in the sheet, a tab, Back) closes it, so it never stays over the next page
  useEffect(() => {
    const on = () => setLiveSheet(/[?&]live=1\b/.test(location.hash));
    on();
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const closeLive = () => {
    setLiveSheet(false);
    // drop ?live=1 so a reload does not open it again (replaceState fires no hashchange: the page stays as it is)
    if (/[?&]live=1\b/.test(location.hash)) history.replaceState(history.state, "", location.hash.replace(/([?&])live=1\b&?/, "$1").replace(/[?&]$/, ""));
  };
  // ?inapp=1 in the hash: a page shown inside the iOS app's own tab (its Office tab), so the app's tab bar is the only one
  const inAppTab = /[?&]inapp=1\b/.test(location.hash);
  const tabs = phone && !inAppTab && route.page !== "session" && route.page !== "new" && route.page !== "awaken" && !(route.page === "rooms" && route.room);
  const ownHead = phone && (route.page === "home" || route.page === "chats");

  return (
    <ThemeProvider value={{ dark, setDark }}>
    <ActionsProvider value={actions}>
    <IdentityProvider sessions={sessions} extra={(ws?.bots ?? []).map((b) => ({ key: botKeyOf(b.cwd).key, folder: b.cwd }))}>
    {/* the whole app has a max width, centred: on a wide screen it does not stretch edge to edge (Nat 2026-11-29) */}
    <div className="mx-auto flex h-full max-w-[1360px] bg-bg min-[1361px]:border-x min-[1361px]:border-line">
      {sideOpen && narrow && <button type="button" aria-label={t("Close menu")} onClick={() => setSideOpen(false)} className="fixed inset-0 z-40 bg-black/40" />}
      {sideOpen && (
        <div className={narrow ? "fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[320px] shadow-2xl [&>aside]:w-full" : "contents"}>
        {/* one sidebar in every look (Nat 2026-12-08); each look draws it in its own sizes and colours */}
          <SiteSidebar
            sessions={wsSessions}
            error={listError}
            activeId={sessionId}
            prefs={prefs}
            herdr={herdr}
            working={working}
            waiting={waiting}
            machine={info?.machine ?? null}
            onSearch={() => setPalette(true)}
          />
        </div>
      )}
      <main className={`flex min-w-0 flex-1 flex-col ${tabs ? "pb-[calc(env(safe-area-inset-bottom)+68px)]" : ""}`}>
        {!ownHead && (
          <TopBar
            route={route}
            view={view}
            onView={onView}
            canTerminal={canTerminal}
            sideOpen={sideOpen}
            setSideOpen={setSideOpen}
            waiting={waiting}
            notes={notes}
            setNotes={setNotes}
            debugOpen={debugOpen}
            setDebugOpen={setDebugOpen}
            ws={ws}
            wsBot={wsBot}
            sessionId={sessionId}
            current={current}
            cwd={cwd}
            live={live}
            prefs={prefs}
            togglePin={togglePin}
          />
        )}
        <Toasts
          toasts={toasts}
          onClose={(id) => setToasts((list) => list.filter((x) => x.id !== id))}
          onOpen={(n) => (setToasts((list) => list.filter((x) => x.id !== n.id)), setNotes(notes.map((x) => (x.id === n.id ? { ...x, read: true } : x))), (location.hash = `#/s/${n.sessionId}`))}
        />

        {/* a page that is one view of a group (Live: Board / Office / Team ...) shows the group's tabs */}
        {!ownHead && <PageTabs segment={segmentOfRoute(route)} />}
        {route.page === "pair" ? (
          <PairPage />
        ) : route.page === "chats" ? (
          <MobileChats sessions={wsSessions} working={phoneLive.working} waiting={phoneLive.waiting} onSearch={() => setPalette(true)} />
        ) : phone && route.page === "home" ? (
          <MobileToday sessions={wsSessions} working={phoneLive.working} waiting={phoneLive.waiting} machine={info?.machine ?? null} onSearch={() => setPalette(true)} onLive={() => setLiveSheet(true)} />
        ) : (
        <AppRoutes
          route={route}
          ws={ws}
          wsId={wsId}
          wsBot={wsBot}
          wsSessions={wsSessions}
          visible={visible}
          listError={listError}
          prefs={prefs}
          herdr={herdr}
          working={working}
          waiting={waiting}
          togglePin={togglePin}
          dark={dark}
          setDark={setDark}
          view={view}
          sessionId={sessionId}
          cwd={cwd}
          inject={inject}
          clearInject={clearInject}
          live={live}
          auth={auth}
          modelChoice={modelChoice}
          args={args}
          setNewCwd={setNewCwd}
          model={model}
          info={info}
          send={send}
          loading={loading}
          items={items}
          busy={busy}
          remoteTurn={remoteTurn}
          remoteSince={remoteSince}
          phase={phase}
          liveWriter={liveWriter}
          forkHere={forkHere}
          current={current}
          setHerdrPick={setHerdrPick}
          onView={onView}
          canTerminal={canTerminal}
          authOpts={authOpts}
          setAuth={setAuth}
          models={models}
          setModelChoice={setModelChoice}
          setArgs={setArgs}
          queue={queue}
          setQueue={setQueue}
          permission={permission}
          setPermission={setPermission}
          engineChoice={engineChoice}
          setEngine={setEngine}
          turn={turn}
          abort={abort}
        />
        )}
      </main>
      {debugOpen && (
        <DebugPanel sessionId={sessionId} claudeDebug={claudeDebug} onClaudeDebug={setClaudeDebug} onClose={() => setDebugOpen(false)} />
      )}
    </div>
      <Lightbox />
      {tabs && <MobileTabs route={route} waiting={waiting.length} onMore={() => setSideOpen(true)} />}
      {liveSheet && <LiveSheet sessions={wsSessions} working={working} waiting={waiting} herdr={herdr} machine={info?.machine ?? null} onClose={closeLive} />}
      {herdrPick && (
        <HerdrPicker
          sessionId={herdrPick.id}
          title={herdrPick.title}
          onClose={() => setHerdrPick(null)}
          onDone={() => (refreshList(), getHerdr().then(setHerdr).catch(() => {}))}
        />
      )}
      {palette && <CommandPalette sessions={sessions} onClose={() => setPalette(false)} onSendBar={() => setSendBar(true)} onNote={(n) => (setPaletteNote(n), setTimeout(() => setPaletteNote((x) => (x === n ? null : x)), 8000))} />}
      {paletteNote && <div className="fixed bottom-5 left-1/2 z-50 max-w-[80vw] -translate-x-1/2 truncate rounded-full border border-line bg-bg px-4 py-2 text-[13px] text-soft shadow-lg">{paletteNote}</div>}
      {sendBar && ws && ws.bots.length > 0 && <SendBar ws={ws.id} bots={ws.bots} start={wsBot?.id} onClose={() => setSendBar(false)} />}
    </IdentityProvider>
    </ActionsProvider>
    </ThemeProvider>
  );
}
