// The page a person with role user gets (Nat 2026-12-11: "normal user can talk / the bot team same but only user see
// themself"): their own chats, a new chat with one of the team's bots, the chat itself, and their account. Nothing of
// the admin's app (Settings, Live, Office, Workspaces, the terminal): the server refuses those calls anyway
// (server/http/roles.ts); this page just does not offer them.
//   #/            my chats (on a phone: the list; on a wide screen: the list beside an empty chat)
//   #/new?ws=&bot= a new chat with that bot
//   #/s/<id>      one of my chats
//   #/account     password, API tokens, passkeys, language, theme
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { ArrowLeft, Moon, Plus, Send, Square, Sun, UserRound } from "lucide-react";
import { t } from "../lib/i18n";
import { getWorkspace, getWorkspaces, listSessions, loadSession, runTurn, stopTurn, type SessionInfo, type TurnEvent, type WsBot } from "../lib/api";
import { addBlocks, fromHistory, type Item } from "../lib/transcript";
import { Transcript } from "../chat/Transcript";
import { Lightbox } from "../components/Lightbox";
import { AccountSettings } from "../settings/People";
import { LanguagePicker } from "../settings/LanguagePicker";
import { useSize } from "../mobile/useSize";
import { signOut, type Me } from "../lib/people";

type Bot = WsBot & { ws: string; wsName: string };
type Where = { page: "list" } | { page: "new"; ws: string; bot: string } | { page: "chat"; id: string } | { page: "account" };
function readWhere(): Where {
  const h = location.hash.slice(1);
  const m = h.match(/^\/s\/([0-9a-f-]{36})/);
  if (m) return { page: "chat", id: m[1] };
  if (h.startsWith("/account")) return { page: "account" };
  if (h.startsWith("/new")) {
    const q = new URLSearchParams(h.split("?")[1] ?? "");
    return { page: "new", ws: q.get("ws") ?? "", bot: q.get("bot") ?? "" };
  }
  return { page: "list" };
}
const go = (hash: string) => (location.hash = hash);

function useBots() {
  const [bots, setBots] = useState<Bot[] | null>(null);
  useEffect(() => {
    (async () => {
      const out: Bot[] = [];
      for (const w of await getWorkspaces().catch(() => [])) {
        if (w.id === "local") continue;
        const d = await getWorkspace(w.id).catch(() => null);
        for (const b of d?.bots ?? []) out.push({ ...b, ws: w.id, wsName: w.name });
      }
      setBots(out);
    })();
  }, []);
  return bots;
}

const CHAT_EVENTS: BusEventType[] = ["sessions.changed", "turn.ended"];

export function UserApp({ me }: { me: Me }) {
  const [where, setWhere] = useState<Where>(readWhere);
  const [chats, setChats] = useState<SessionInfo[] | null>(null);
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  const bots = useBots();
  const phone = useSize() === "phone";
  useEffect(() => {
    const on = () => setWhere(readWhere());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const refresh = useCallback(() => void listSessions(100).then(setChats).catch(() => setChats([])), []);
  // the person's own chats: again when one of theirs is written (the bus tells a user only about their own), on focus
  useLive(CHAT_EVENTS, refresh);
  const theme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("purrbot-theme", next ? "dark" : "light");
  };
  // a user's chat runs in <bot>/.purrbot-users/<login>, under its real path (macOS: /private/var/... for /var/...)
  const botOf = (cwd?: string | null) => (cwd ? bots?.find((b) => cwd === b.cwd || cwd.endsWith(b.cwd) || cwd.includes(`${b.cwd}/.purrbot-users/`)) : undefined);
  const list = (
    <aside className={`flex min-h-0 flex-col border-line ${phone ? "flex-1" : "w-[300px] shrink-0 border-r"}`}>
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h2 className="text-[15px] font-semibold">{t("My chats")}</h2>
        <button type="button" onClick={() => go("#/new")} className="flex h-8 items-center gap-1.5 rounded-[9px] bg-ginger-fill px-3 text-[13px] font-medium text-ginger-ink hover:bg-ginger-hover">
          <Plus size={14} /> {t("New chat")}
        </button>
      </div>
      <nav aria-label={t("My chats")} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {chats === null ? (
          <p className="px-2 py-3 text-[13px] text-mute">…</p>
        ) : chats.length === 0 ? (
          <p className="px-2 py-3 text-[13px] leading-[18px] text-mute">{t("No chats yet. Start one with a bot of the team.")}</p>
        ) : (
          chats.map((c) => (
            <a
              key={c.sessionId}
              href={`#/s/${c.sessionId}`}
              aria-current={where.page === "chat" && where.id === c.sessionId ? "page" : undefined}
              className={`flex flex-col gap-0.5 rounded-lg px-2.5 py-2 ${where.page === "chat" && where.id === c.sessionId ? "bg-raise" : "hover:bg-raise/60"}`}
            >
              <span className="truncate text-[13.5px] leading-[18px]">{c.summary || t("(untitled)")}</span>
              <span className="truncate text-[12px] leading-4 text-faint">
                {[botOf(c.cwd)?.name, new Date(c.lastModified).toLocaleString()].filter(Boolean).join(" · ")}
              </span>
            </a>
          ))
        )}
      </nav>
    </aside>
  );
  const main =
    where.page === "account" ? (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-5 px-5 py-6">
          <h2 className="page-title text-[28px] leading-9">{t("Account")}</h2>
          <AccountSettings />
          <div className="flex flex-col gap-2">
            <h3 className="text-[15px] font-semibold">{t("Language")}</h3>
            <LanguagePicker />
          </div>
        </div>
      </div>
    ) : where.page === "new" ? (
      <NewChat bots={bots} ws={where.ws} bot={where.bot} onStarted={refresh} />
    ) : where.page === "chat" ? (
      <Chat key={where.id} id={where.id} bot={botOf(chats?.find((c) => c.sessionId === where.id)?.cwd)} onTurn={refresh} />
    ) : (
      <div className="grid flex-1 place-items-center px-6 text-center text-[14px] leading-5 text-mute">{t("Pick a chat, or start a new one with a bot of the team.")}</div>
    );
  return (
    <div className="mx-auto flex h-full max-w-[1360px] flex-col bg-bg">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        {phone && where.page !== "list" ? (
          <button type="button" aria-label={t("Back")} onClick={() => go("#/")} className="grid size-8 place-items-center rounded-lg hover:bg-raise">
            <ArrowLeft size={17} />
          </button>
        ) : (
          <a href="#/" className="px-1 text-[15px] font-semibold">
            purrbot
          </a>
        )}
        <span className="min-w-0 flex-1" />
        <button type="button" aria-label={dark ? t("Light theme") : t("Dark theme")} onClick={theme} className="grid size-8 place-items-center rounded-lg hover:bg-raise">
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <a href="#/account" className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] hover:bg-raise" title={t("Account")}>
          <UserRound size={15} /> <span className="max-w-[140px] truncate">{me.name}</span>
        </a>
        <button type="button" onClick={() => void signOut()} className="h-8 rounded-lg px-2 text-[13px] text-soft hover:bg-raise hover:text-ink">
          {t("Sign out")}
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        {phone ? (where.page === "list" ? list : <main className="flex min-w-0 flex-1 flex-col">{main}</main>) : (
          <>
            {list}
            <main className="flex min-w-0 flex-1 flex-col">{main}</main>
          </>
        )}
      </div>
      <Lightbox />
    </div>
  );
}

function NewChat({ bots, ws, bot, onStarted }: { bots: Bot[] | null; ws: string; bot: string; onStarted: () => void }) {
  const picked = bots?.find((b) => b.ws === ws && b.id === bot);
  if (picked) return <Chat bot={picked} onTurn={onStarted} />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-5 py-6">
        <h2 className="page-title text-[24px] leading-8">{t("Talk with")}</h2>
        {bots === null ? (
          <p className="text-[13px] text-mute">…</p>
        ) : bots.length === 0 ? (
          <p className="text-[13px] leading-[18px] text-mute">{t("No team bots here yet. Ask the admin to add one.")}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {bots.map((b) => (
              <a key={`${b.ws}/${b.id}`} href={`#/new?ws=${encodeURIComponent(b.ws)}&bot=${encodeURIComponent(b.id)}`} className="flex flex-col gap-0.5 rounded-xl border border-line px-3.5 py-3 hover:bg-raise/60">
                <span className="text-[14px] font-medium">{b.name}</span>
                <span className="truncate text-[12.5px] text-faint">{b.title || b.wsName}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// one chat: its history, then turns streamed as they run (the same events the admin's chat reads)
function Chat({ id, bot, onTurn }: { id?: string; bot?: Bot; onTurn: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<{ label: string; since: number } | null>(null);
  const sid = useRef<string | null>(id ?? null);
  const turnId = useRef<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    if (id) loadSession(id).then((m) => setItems(fromHistory(m))).catch((e: Error) => setItems([{ kind: "meta", id: "e", text: e.message, tone: "error" }]));
  }, [id]);
  const send = async () => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setText("");
    setBusy(true);
    setPhase({ label: t("Starting Claude Code"), since: Date.now() });
    setItems((it) => [...it, { kind: "user", id: `u${Date.now()}`, text: prompt }]);
    const ctrl = new AbortController();
    stop.current = ctrl;
    turnId.current = crypto.randomUUID();
    let live = "";
    const onEvent = (e: TurnEvent) => {
      if (e.type === "init") {
        sid.current = e.sessionId;
        if (!id) history.replaceState(null, "", `#/s/${e.sessionId}`);
      } else if (e.type === "delta") {
        live += e.text;
        setItems((it) => {
          const last = it[it.length - 1];
          return last?.kind === "assistant" && last.live ? [...it.slice(0, -1), { ...last, text: live }] : [...it, { kind: "assistant", id: `live${Date.now()}`, text: live, live: true }];
        });
      } else if (e.type === "phase") setPhase({ label: e.phase === "thinking" ? t("Thinking") : e.phase === "writing" ? t("Writing") : t("Running @tool", { "@tool": e.tool ?? t("a tool") }), since: Date.now() });
      else if (e.type === "assistant" || e.type === "user") {
        live = "";
        setItems((it) => addBlocks(it.filter((x) => !(x.kind === "assistant" && x.live)), e.type, e.blocks));
      } else if (e.type === "approval") setItems((it) => [...it, { kind: "approval", id: e.id, tool: e.tool, input: e.input, state: "waiting", forAdmin: e.forAdmin }]);
      else if (e.type === "approval_done") setItems((it) => it.map((x) => (x.kind === "approval" && x.id === e.id ? { ...x, state: e.allow ? "allowed" : "denied" } : x)));
      else if (e.type === "error") setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: e.message, tone: "error" }]);
    };
    try {
      await runTurn({ prompt, sessionId: sid.current, workspace: sid.current ? undefined : bot?.ws, bot: sid.current ? undefined : bot?.id, turnId: turnId.current, origin: "human", via: "web" }, onEvent, ctrl.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (e as Error).message, tone: "error" }]);
    } finally {
      setBusy(false);
      setPhase(null);
      stop.current = null;
      onTurn();
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {bot && <div className="shrink-0 border-b border-line px-5 py-2 text-[13px] text-soft">{t("Talking with @bot", { "@bot": bot.name })}</div>}
      <Transcript items={items} busy={busy} phase={phase} />
      <form className="flex shrink-0 items-end gap-2 border-t border-line px-3 py-3 pb-[calc(env(safe-area-inset-bottom)+12px)]" onSubmit={(e) => (e.preventDefault(), void send())}>
        <textarea
          aria-label={t("Message")}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), void send())}
          placeholder={t("Write to @bot", { "@bot": bot?.name ?? t("the bot") })}
          className="min-h-[44px] flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px] leading-5 outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]"
        />
        {busy ? (
          <button type="button" aria-label={t("Stop")} onClick={() => (stopTurn({ turnId: turnId.current ?? undefined, sessionId: sid.current }).catch(() => {}), stop.current?.abort())} className="grid size-11 place-items-center rounded-xl border border-line hover:bg-raise">
            <Square size={15} />
          </button>
        ) : (
          <button type="submit" aria-label={t("Send")} disabled={!text.trim()} className="grid size-11 place-items-center rounded-xl bg-ginger-fill text-ginger-ink hover:bg-ginger-hover disabled:opacity-40">
            <Send size={16} />
          </button>
        )}
      </form>
    </div>
  );
}
