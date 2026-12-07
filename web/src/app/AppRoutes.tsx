// The page under App's top bar for each route; a session or New chat is the Terminal view or the chat with its composer.
import { type Dispatch, type SetStateAction, Suspense, lazy, useEffect, useState } from "react";
import { GitFork, Info as InfoIcon, Lock, SquareTerminal } from "lucide-react";
import { type SessionInfo, type WsBot, openInHerdr, stopTurn } from "../api";
import { SleepPicker } from "../chat/SleepPicker";
import { NewChatPick, SEARCH_ID } from "../chat/NewChatPick";
import { LOOK, NEW_FRAME } from "../look";
import { botKeyOf } from "../bots";
import { type Route, type View, botsFrom, titleOf } from "../lib";
import { ConfirmButton } from "../ui";
import { Home } from "../Home";
import { BotPage } from "../BotPage";
import { BotPick, Composer, type PickBot, Transcript, SessionStatus } from "../Chat";
import { BotAvatar } from "../identity";
import { SettingsPage } from "../SettingsPage";
import { ProofPage } from "../ProofPage";
import { NewBotPage } from "../NewBot";
import { TeamPage } from "../TeamPage";
import { HerdrPage } from "../HerdrPage";
import { RoomsPage } from "../RoomsPage";
import { TasksPage } from "../TasksPage";
import { DataPage } from "../DataPage";
import { PluginsPage } from "../PluginsPage";
import { WorkspaceHome, WorkspacesPage, WsBotPage, type useWorkspace } from "../workspace";
import { AwakenAll, AwakenPreview } from "./AwakenPages";
import { Empty, Skeleton } from "./AppBits";
import { type AppState } from "./useAppState";
import { type useSessionLive } from "./useSessionLive";
import { type useTurnSettings } from "./useTurnSettings";
import { type useSendTurn } from "./useSendTurn";

// ghostty-web (WASM) loads only when someone opens the Terminal view
// If this tab's build is gone (rebuilt and pruned), load the current build once rather than show a blank view.
const TerminalView = lazy(() =>
  import("../TerminalView")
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
  // New chat in the newer looks picks a bot (its folder) instead of typing a path: the workspace's bots, else every
  // folder with sessions here, oracles and pinned ones first
  const pickBots: PickBot[] = !siteLook
    ? []
    : ws
      ? ws.bots.map((b) => ({ id: b.id, name: b.name, cwd: b.cwd, live: herdr.some((a) => a.cwd === b.cwd) }))
      : [...botsFrom(visible ?? [], herdr).values()]
          .filter((b) => b.folder)
          .sort((a, b) => Number(prefs.pinnedFolders.includes(b.key)) - Number(prefs.pinnedFolders.includes(a.key)) || Number(b.kind === "oracle") - Number(a.kind === "oracle") || b.last - a.last)
          .slice(0, 40)
          .map((b) => ({ name: b.name, cwd: b.folder, live: b.live.length > 0 }));
  // the lock pill over the composer (a pane or another turn holds the session) carries Focus and Fork itself: the line
  // under the composer then leaves them out, so neither shows twice (2026-12-07)
  const locked = Boolean(sessionId && (remoteTurn || liveWriter));
  const pickBot = (b: PickBot) => (location.hash = `#/new?cwd=${encodeURIComponent(b.cwd)}${b.id ? `&bot=${encodeURIComponent(b.id)}` : ""}${view === "terminal" ? "&view=terminal" : ""}`);
  const picked = pickBots.find((b) => b.cwd === cwd);
  // Classic New chat picks its folder above the composer (chat/NewChatPick.tsx); Change reopens the picker
  const classicNew = route.page === "new" && LOOK === "classic";
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [cwd, route.page]);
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
          <div className="grid flex-1 place-items-center text-soft">This bot is not in the current workspace.</div>
        )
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
              placeholder="Draft here, then send it into the terminal"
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
            <Transcript items={items} busy={busy || remoteTurn} phase={remoteTurn ? { label: "Still answering (it kept going while you were away)", since: remoteSince.current } : phase} />
          ) : classicNew ? (
            <NewChatPick sessions={visible} herdr={herdr} folder={cwd} picking={picking} onPick={pickFolder} onChange={changeFolder} onCancel={() => setPicking(false)} />
          ) : (
            <Empty route={route} />
          )}
          {sessionId && (remoteTurn || liveWriter) && (
            // a small floating pill, centred over the composer: why it is locked, and the way out
            <div className="mb-2.5 flex justify-center px-3 sm:px-6">
              {/* on a phone the row scrolls sideways instead of running off the screen */}
              <div className="flex max-w-full items-center gap-2 overflow-x-auto rounded-full border border-line bg-bg py-1 pr-1 pl-3.5 text-[12.5px] text-soft shadow-[0_6px_20px_-10px_rgb(0_0_0/0.25)] [scrollbar-width:none]">
                <Lock size={12} className="shrink-0 text-faint" />
                <span className="truncate">
                  {remoteTurn ? "A turn is still writing this session" : `${liveWriter?.by === "herdr" ? `herdr pane ${liveWriter.pane}` : "The Terminal view"} is writing this session`}
                </span>
                {liveWriter?.by === "herdr" && (
                  <button
                    type="button"
                    onClick={() => openInHerdr(sessionId).catch((e) => alert((e as Error).message))}
                    title="Focus that herdr pane and bring its WezTerm window to the front"
                    className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                  >
                    <SquareTerminal size={13} /> Focus
                  </button>
                )}
                {liveWriter?.by === "herdr" && (
                  <ConfirmButton
                    onConfirm={() =>
                      fetch(`/api/sessions/${sessionId}/release`, { method: "POST" })
                        .then((r) => r.json())
                        .then((d: { error?: string }) => (d.error ? alert(d.error) : setTimeout(() => location.reload(), 800)))
                    }
                    confirm="Put it to sleep? click again"
                    title="Sleep: close the herdr pane (the transcript stays); from then on each message here wakes it for one turn"
                    className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                    armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                  >
                    Sleep · chat here
                  </ConfirmButton>
                )}
                <ConfirmButton
                  onConfirm={() => forkHere(sessionId)}
                  confirm="Fork → new session? click again"
                  title="Copy this conversation into a new session that continues here"
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-ginger-fill px-3 py-1 text-[12.5px] font-semibold text-ginger-ink hover:bg-ginger-hover"
                  armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                >
                  <GitFork size={13} /> Fork
                </ConfirmButton>
              </div>
            </div>
          )}
          {LOOK === "purple" && route.page === "new" && (
            <p className="flex shrink-0 items-center justify-center gap-2 px-6 pb-3.5 text-[12px] leading-4 text-soft">
              <InfoIcon size={14} strokeWidth={2} className="shrink-0" /> New chat starts a new Claude session in the bot's folder.
            </p>
          )}
          <Composer
            status={sessionId ? <SessionStatus id={sessionId} /> : undefined}
            head={
              route.page === "new" && siteLook ? (
                <BotPick key={pickBots.length ? "bots" : "none"} bots={pickBots} folder={cwd} onPick={pickBot} onFolder={setNewCwd} />
              ) : LOOK === "claude" && cwd ? (
                <span className="flex h-8 min-w-0 items-center gap-2 rounded-[9px] border border-select pr-2.5 pl-2 text-[13.5px] leading-4 font-medium text-ink" title={cwd}>
                  <BotAvatar of={cwd} size={18} />
                  <span className="truncate">{wsBot?.name ?? botKeyOf(cwd).name}</span>
                </span>
              ) : undefined
            }
            aside={
              LOOK === "claude" && route.page === "new" && cwd ? (
                <button type="button" onClick={() => onView("terminal")} disabled={!canTerminal} title="Start the new session in a terminal instead (claude in this folder)" className="-my-0.5 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] leading-4 text-faint hover:bg-select hover:text-ink disabled:opacity-50">
                  <SquareTerminal size={12} /> Open in a terminal
                </button>
              ) : undefined
            }
            headNote={route.page === "new" && LOOK === "purple" ? (picked?.live ? "live in herdr" : picked ? "new session" : "New session folder") : undefined}
            machine={info?.machine ?? null}
            folder={cwd}
            folderEditable={route.page === "new"}
            onFolder={setNewCwd}
            onChangeFolder={classicNew ? changeFolder : undefined}
            model={model}
            busy={busy}
            footer={
              sessionId ? (
                <>
                {!locked && (
                <ConfirmButton
                  onConfirm={() => forkHere(sessionId)}
                  confirm="Fork → new session? click again"
                  title="Fork: copy this conversation into a new session that continues here (works even when this one is locked elsewhere)"
                  className={footBtn}
                  armedClassName={footArmed}
                >
                  <GitFork size={12} /> Fork
                </ConfirmButton>
                )}
                {/* Sleep (Nat 2026-12-07): ad hoc / short / long run, in place of Summon (long run = the old Summon,
                    now kept awake across restarts) */}
                {current?.engine !== "omp" && <SleepPicker sessionId={sessionId} cwd={cwd} buttonClass={footBtn} />}
                {!(locked && liveWriter?.by === "herdr") && (
                <button
                  type="button"
                  onClick={() =>
                    live
                      ? openInHerdr(sessionId).catch((e) => alert((e as Error).message))
                      : setHerdrPick({ id: sessionId, title: current ? titleOf(current) : sessionId.slice(0, 8) })
                  }
                  title={live ? `Focus this session's herdr pane (${live.hsession} › ${live.pane}) and bring its WezTerm window to the front` : "Fork this session into a new herdr workspace (long run, stays open); this one stays here"}
                  className={footBtn}
                >
                  <SquareTerminal size={12} /> {live ? "Focus in herdr" : "Run in herdr"}
                </button>
                )}
                </>
              ) : LOOK === "purple" && route.page === "new" && cwd ? (
                <button type="button" onClick={() => onView("terminal")} disabled={!canTerminal} title="Start the new session in a terminal instead (claude in this folder)" className={`${footBtn} disabled:opacity-50`}>
                  <SquareTerminal size={12} /> Open in a terminal
                </button>
              ) : undefined
            }
            disabledReason={remoteTurn ? "Still answering: new messages appear here as they land. Send again when it is done." : undefined}
            placeholder={
              liveWriter
                ? `Runs in ${liveWriter.by === "herdr" ? `herdr pane ${liveWriter.pane}` : "the Terminal view"}: your message is typed there`
                : route.page === "new"
                  ? "Start a new session"
                  : "Reply to this session"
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
            engine={current?.engine === "omp" ? "omp" : engineChoice}
            onEngine={current?.engine === "omp" || liveWriter ? undefined : setEngine}
            onStop={() => {
              const t = turn.current;
              if (t) stopTurn({ turnId: t.id, sessionId: t.sessionId }).catch(() => {});
              abort.current?.abort();
            }}
          />
          {/* c: New chat keeps the greeting and the box in the middle of the page, as on claude.ai */}
          {LOOK === "claude" && route.page === "new" && !loading && !items.length && (
            <>
              <div className="min-h-6 flex-1" />
              <div className="h-[42px] shrink-1" />
            </>
          )}
        </>
      )}
    </>
  );
}
