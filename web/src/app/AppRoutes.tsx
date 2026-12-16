// The page under App's top bar for each route; a session or New chat is the Terminal view or the chat with its composer.
import { type Dispatch, type SetStateAction, Suspense, lazy, useEffect, useState } from "react";
import { GitFork, Lock, SquareTerminal } from "lucide-react";
import { type SessionInfo, type WsBot, openInHerdr, stopTurn } from "../lib/api";
import { t } from "../lib/i18n";
import { SleepPicker } from "../chat/SleepPicker";
import { NewChatPick, SEARCH_ID } from "../chat/NewChatPick";
import { LOOK, NEW_FRAME } from "../lib/look";
import { type Route, type View, titleOf } from "../lib/lib";
import { ConfirmButton } from "../components/ui";
import { Home } from "../components/Home";
import { CalmHome } from "../components/CalmHome";
import { BotPage } from "../components/BotPage";
import { Composer, Transcript, SessionStatus } from "../components/Chat";
import { SettingsPage } from "../components/SettingsPage";
import { ProofPage } from "../components/ProofPage";
import { SessionsPage } from "../sessions/SessionsPage";
import { NewBotPage } from "../components/NewBot";
import { TeamPage } from "../components/TeamPage";
import { HerdrPage } from "../components/HerdrPage";
import { RoomsPage } from "../components/RoomsPage";
import { TasksPage } from "../components/TasksPage";
import { DataPage } from "../components/DataPage";
import { PluginsPage } from "../components/PluginsPage";
import { WorkspaceHome, WorkspacesPage, WsBotPage, type useWorkspace } from "../components/workspace";
import { AwakenAll, AwakenPreview } from "./AwakenPages";
import { Empty, Skeleton } from "./AppBits";
import { type AppState } from "./useAppState";
import { type useSessionLive } from "./useSessionLive";
import { type useTurnSettings } from "./useTurnSettings";
import { type useSendTurn } from "./useSendTurn";

// ghostty-web (WASM) loads only when someone opens the Terminal view
// If this tab's build is gone (rebuilt and pruned), load the current build once rather than show a blank view.
const TerminalView = lazy(() =>
  import("../components/TerminalView")
    .then((m) => ({ default: m.TerminalView }))
    .catch((err) => {
      if (sessionStorage.getItem("purrbot-reloaded") === location.href) throw err;
      sessionStorage.setItem("purrbot-reloaded", location.href);
      location.reload();
      return new Promise<never>(() => {});
    }),
);

// Office 3D (three.js) loads only when someone opens #/office; a pruned build reloads once, as above
const OfficePage = lazy(() =>
  import("../office/OfficePage")
    .then((m) => ({ default: m.OfficePage }))
    .catch((err) => {
      if (sessionStorage.getItem("purrbot-reloaded") === location.href) throw err;
      sessionStorage.setItem("purrbot-reloaded", location.href);
      location.reload();
      return new Promise<never>(() => {});
    }),
);

type Props = Pick<AppState, "dark" | "setDark" | "view" | "inject" | "clearInject" | "setNewCwd" | "model" | "info" | "loading" | "items" | "busy" | "phase" | "authOpts" | "models" | "queue" | "setQueue" | "turn" | "abort" | "herdr" | "prefs" | "listError"> &
  Pick<ReturnType<typeof useSessionLive>, "live" | "liveWriter" | "remoteTurn" | "remoteSince" | "forkHere"> &
  Pick<ReturnType<typeof useTurnSettings>, "auth" | "setAuth" | "modelChoice" | "args" | "permission" | "engineChoice" | "setEngine" | "setPermission" | "setModelChoice" | "setArgs"> & {
    route: Route;
    ws: ReturnType<typeof useWorkspace>["ws"];
    wsId: string;
    wsBot: WsBot | undefined;
    wsSessions: SessionInfo[] | null;
    visible: SessionInfo[] | null;
    working: string[];
    waiting: string[];
    togglePin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
    sessionId: string | null;
    cwd: string;
    current: SessionInfo | undefined;
    send: ReturnType<typeof useSendTurn>;
    setHerdrPick: Dispatch<SetStateAction<{ id: string; title: string } | null>>;
    onView: (v: View) => void;
    canTerminal: boolean;
  };

export function AppRoutes(p: Props) {
  const { route, ws, wsId, wsBot, wsSessions, visible, listError, prefs, herdr, togglePin, dark, setDark, view, sessionId, cwd, inject, clearInject, live, auth, modelChoice, args, setNewCwd, model, info, send } = p;
  const { loading, items, busy, remoteTurn, remoteSince, phase, liveWriter, forkHere, current, setHerdrPick, onView, canTerminal, authOpts, setAuth, models, setModelChoice, setArgs, queue, setQueue, permission, setPermission, engineChoice, setEngine, turn, abort } = p;
  const siteLook = NEW_FRAME;
  const footBtn =
    LOOK === "purple"
      ? "flex shrink-0 items-center gap-1 text-[11px] leading-[14px] text-soft hover:text-ink"
      : siteLook
        ? "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-faint hover:bg-select hover:text-ink"
        : "flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink";
  const footArmed = siteLook
    ? "flex shrink-0 items-center gap-1 rounded-md bg-ginger-fill px-1.5 py-0.5 text-[11.5px] font-semibold text-ginger-ink"
    : "flex shrink-0 items-center gap-1 rounded-md bg-ginger-fill px-1.5 py-0.5 text-[11.5px] font-semibold text-ginger-ink";
  // the lock pill over the composer (a pane or another turn holds the session) carries Focus and Fork itself: the line
  // under the composer then leaves them out, so neither shows twice (2026-12-07)
  const locked = Boolean(sessionId && (remoteTurn || liveWriter));
  // New chat picks its folder above the composer in every look (chat/NewChatPick.tsx: your bots and every ghq repo);
  // Change reopens the picker. The looks used to have three New chat pages (Nat 2026-12-08: one UX in every look).
  const newChat = route.page === "new";
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    setPicking(false);
  }, [cwd, route.page]);
  const pickFolder = (f: string) => {
    if (f === cwd) setPicking(false);
    else location.hash = `#/new?cwd=${encodeURIComponent(f)}`;
    // then the message: the composer's box takes the keys (not on a phone, where it would raise the keyboard)
    if (!matchMedia("(pointer: coarse)").matches) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea")?.focus());
  };
  const changeFolder = () => {
    setPicking(true);
    requestAnimationFrame(() => document.getElementById(SEARCH_ID)?.focus());
  };
  return (
    <>
      {route.page === "awaken" ? (
        <Suspense fallback={<div className="fixed inset-0 z-[100] bg-[#05040a]" />}>
          {route.all && (ws?.bots ?? []).length ? <AwakenAll bots={ws!.bots} ws={wsId && wsId !== "local" ? wsId : undefined} /> : <AwakenPreview route={route} bots={ws?.bots ?? []} />}
        </Suspense>
      ) : route.page === "newbot" ? (
        <NewBotPage />
      ) : route.page === "settings" ? (
        <SettingsPage dark={dark} setDark={setDark} />
      ) : route.page === "proof" ? (
        <ProofPage />
      ) : route.page === "sessions" ? (
        <SessionsPage />
      ) : route.page === "workspaces" ? (
        <WorkspacesPage />
      ) : route.page === "team" ? (
        <TeamPage />
      ) : route.page === "herdr" ? (
        <HerdrPage />
      ) : route.page === "rooms" ? (
        <RoomsPage roomId={route.room} />
      ) : route.page === "tasks" ? (
        <TasksPage />
      ) : route.page === "plugins" ? (
        <PluginsPage />
      ) : route.page === "data" ? (
        <DataPage />
      ) : route.page === "office" ? (
        <Suspense fallback={<div className="flex-1 bg-bg" />}>
          <OfficePage sessions={wsSessions} herdr={herdr} working={p.working} waiting={p.waiting} ws={ws} pinned={prefs.pinnedFolders} machine={info?.machine ?? null} demo={route.demo} />
        </Suspense>
      ) : route.page === "wbot" ? (
        wsBot ? (
          <WsBotPage bot={wsBot} sessions={wsSessions} prefs={prefs} herdr={herdr} onPin={togglePin} />
        ) : (
          <div className="grid flex-1 place-items-center text-soft">{t("This bot is not in the current workspace.")}</div>
        )
      ) : route.page === "home" && !ws ? (
        // Home: what needs you and your own chats (CalmHome); every bot is #/bots
        <CalmHome sessions={visible} error={listError} herdr={herdr} />
      ) : route.page === "home" || route.page === "bots" ? (
        ws ? (
          <WorkspaceHome sessions={wsSessions} />
        ) : (
          <Home sessions={visible} error={listError} prefs={prefs} herdr={herdr} onPin={togglePin} />
        )
      ) : route.page === "bot" ? (
        <BotPage botKey={route.key} sessions={visible} prefs={prefs} herdr={herdr} onPin={togglePin} />
      ) : view === "terminal" ? (
        <>
          <Suspense fallback={<div className="flex-1 bg-term" />}>
          <TerminalView
            key={sessionId ?? `new:${cwd}`}
            sessionId={sessionId}
            cwd={cwd}
            dark={dark}
            inject={inject}
            onInjected={clearInject}
            pane={live?.pane ?? null}
            workspace={wsBot ? wsId : undefined}
            bot={wsBot?.id}
            auth={auth}
            model={modelChoice}
            args={args}
          />
          </Suspense>
          <div className={`bg-bg ${LOOK === "claude" ? "" : "pt-4"}`}>
            <Composer
              folder={cwd}
              folderEditable={false}
              onFolder={setNewCwd}
              model={model}
              busy={false}
              placeholder={t("Draft here, then send it into the terminal")}
              attach="path"
              terminal
              machine={info?.machine ?? null}
              onSend={send}
              onStop={() => {}}
            />
          </div>
        </>
      ) : (
        <>
          {loading ? (
            <Skeleton />
          ) : items.length ? (
            <Transcript items={items} busy={busy || remoteTurn} phase={remoteTurn ? { label: t("Still answering (it kept going while you were away)"), since: remoteSince.current } : phase} />
          ) : newChat ? (
            <NewChatPick sessions={visible} herdr={herdr} folder={cwd} picking={picking} onPick={pickFolder} onChange={changeFolder} onCancel={() => setPicking(false)} />
          ) : (
            <Empty />
          )}
          {sessionId && (remoteTurn || liveWriter) && (
            // a small floating pill, centred over the composer: why it is locked, and the way out
            <div className="mb-2.5 flex justify-center px-3 sm:px-6">
              {/* on a phone the row scrolls sideways instead of running off the screen */}
              <div className="flex max-w-full items-center gap-2 overflow-x-auto rounded-full border border-line bg-bg py-1 pr-1 pl-3.5 text-[12.5px] text-soft shadow-[0_6px_20px_-10px_rgb(0_0_0/0.25)] [scrollbar-width:none]">
                <Lock size={12} className="shrink-0 text-faint" />
                <span className="truncate">
                  {remoteTurn
                    ? t("A turn is still writing this session")
                    : t("@where is writing this session", { "@where": liveWriter?.by === "herdr" ? t("herdr pane @pane", { "@pane": liveWriter.pane ?? "" }) : t("The Terminal view") })}
                </span>
                {liveWriter?.by === "herdr" && (
                  <button
                    type="button"
                    onClick={() => openInHerdr(sessionId).catch((e) => alert((e as Error).message))}
                    title={t("Focus that herdr pane and bring its WezTerm window to the front")}
                    className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                  >
                    <SquareTerminal size={13} /> {t("Focus")}
                  </button>
                )}
                {liveWriter?.by === "herdr" && (
                  <ConfirmButton
                    onConfirm={() =>
                      fetch(`/api/sessions/${sessionId}/release`, { method: "POST" })
                        .then((r) => r.json())
                        .then((d: { error?: string }) => (d.error ? alert(d.error) : setTimeout(() => location.reload(), 800)))
                    }
                    confirm={t("Put it to sleep? click again")}
                    title={t("Sleep: close the herdr pane (the transcript stays); from then on each message here wakes it for one turn")}
                    className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                    armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                  >
                    {t("Sleep · chat here")}
                  </ConfirmButton>
                )}
                <ConfirmButton
                  onConfirm={() => forkHere(sessionId)}
                  confirm={t("Fork → new session? click again")}
                  title={t("Copy this conversation into a new session that continues here")}
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-ginger-fill px-3 py-1 text-[12.5px] font-semibold text-ginger-ink hover:bg-ginger-hover"
                  armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                >
                  <GitFork size={13} /> {t("Fork")}
                </ConfirmButton>
              </div>
            </div>
          )}
          <Composer
            status={sessionId ? <SessionStatus id={sessionId} /> : undefined}
            machine={info?.machine ?? null}
            folder={cwd}
            folderEditable={route.page === "new"}
            onFolder={setNewCwd}
            onChangeFolder={newChat ? changeFolder : undefined}
            model={model}
            busy={busy}
            footer={
              sessionId ? (
                <>
                {!locked && !current?.engine && (
                <ConfirmButton
                  onConfirm={() => forkHere(sessionId)}
                  confirm={t("Fork → new session? click again")}
                  title={t("Fork: copy this conversation into a new session that continues here (works even when this one is locked elsewhere)")}
                  className={footBtn}
                  armedClassName={footArmed}
                >
                  <GitFork size={12} /> {t("Fork")}
                </ConfirmButton>
                )}
                {/* Sleep (Nat 2026-12-07): ad hoc / short / long run, in place of Summon (long run = the old Summon,
                    now kept awake across restarts) */}
                {/* an omp or engine-plugin session (current.engine) continues in chat only: no sleep, no herdr, no fork */}
                {!current?.engine && <SleepPicker sessionId={sessionId} cwd={cwd} buttonClass={footBtn} />}
                {!current?.engine && !(locked && liveWriter?.by === "herdr") && (
                <button
                  type="button"
                  onClick={() =>
                    live
                      ? openInHerdr(sessionId).catch((e) => alert((e as Error).message))
                      : setHerdrPick({ id: sessionId, title: current ? titleOf(current) : sessionId.slice(0, 8) })
                  }
                  title={live ? t("Focus this session's herdr pane (@session › @pane) and bring its WezTerm window to the front", { "@session": live.hsession ?? "", "@pane": live.pane }) : t("Fork this session into a new herdr workspace (long run, stays open); this one stays here")}
                  className={footBtn}
                >
                  <SquareTerminal size={12} /> {live ? t("Focus in herdr") : t("Run in herdr")}
                </button>
                )}
                </>
              ) : route.page === "new" && cwd ? (
                <button type="button" onClick={() => onView("terminal")} disabled={!canTerminal} title={t("Start the new session in a terminal instead (claude in this folder)")} className={`${footBtn} disabled:opacity-50`}>
                  <SquareTerminal size={12} /> {t("Open in a terminal")}
                </button>
              ) : undefined
            }
            disabledReason={remoteTurn ? t("Still answering: new messages appear here as they land. Send again when it is done.") : undefined}
            placeholder={
              liveWriter
                ? t("Runs in @where: your message is typed there", { "@where": liveWriter.by === "herdr" ? t("herdr pane @pane", { "@pane": liveWriter.pane ?? "" }) : t("the Terminal view") })
                : route.page === "new"
                  ? t("Start a new session")
                  : t("Reply to this session")
            }
            auth={auth}
            // a pane or the Terminal view holds the session: the message is typed there, so credentials / engine / model
            // pickers would not apply; the status line under the composer shows what really runs it
            authOptions={liveWriter ? undefined : authOpts}
            onAuth={liveWriter ? undefined : setAuth}
            models={models}
            modelChoice={modelChoice}
            onModel={liveWriter ? undefined : setModelChoice}
            args={args}
            onArgs={setArgs}
            onSend={send}
            queued={queue.map((q) => q.prompt)}
            onUnqueue={(i) => setQueue((q) => q.filter((_, j) => j !== i))}
            permission={permission}
            onPermission={setPermission}
            // a session that belongs to an engine (omp, an engine plugin) continues on it: shown, not picked
            engine={current?.engine || engineChoice}
            onEngine={current?.engine || liveWriter ? undefined : setEngine}
            onStop={() => {
              const cur = turn.current;
              if (cur) stopTurn({ turnId: cur.id, sessionId: cur.sessionId }).catch(() => {});
              abort.current?.abort();
            }}
          />
        </>
      )}
    </>
  );
}
