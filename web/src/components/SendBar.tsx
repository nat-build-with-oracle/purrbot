// ⌘J: one line to a bot's main session, to all of it (main + every worktree), or to one session, from any page.
// The web twin of herdr's ⌘J / ⌘L (herdr-ask, herdr-wtcast): ←/→ picks the target (main > all > each worktree),
// ↑/↓ switches the bot, Enter sends, Esc closes. Idle sessions get a one-shot turn; live ones are typed into.
import { Crown, Send, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTree, type OrchNode, sendOrchestra, type WsBot } from "../lib/api";
import { t } from "../lib/i18n";
import { BotAvatar } from "./identity";

type Target = { key: string; label: string; sub: string; live?: boolean };
type Result = Awaited<ReturnType<typeof sendOrchestra>>["sent"];

export function SendBar({ ws, bots, start, onClose }: { ws: string; bots: WsBot[]; start?: string; onClose: () => void }) {
  const [botIdx, setBotIdx] = useState(() => Math.max(0, bots.findIndex((b) => b.id === start)));
  const bot = bots[botIdx];
  const [tree, setTree] = useState<{ main: string | null; nodes: OrchNode[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState(0);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // a send to "all" is a sync: follow it live (who answered, then the hand-off to main)
  type SyncState = { id: string; main: string | null; reports: { session: string; branch: string | null; via: string; at: number | null }[]; delivered: null | { to?: string; error?: string } };
  const [sync, setSync] = useState<SyncState | null>(null);
  useEffect(() => {
    if (!sync || sync.delivered) return;
    const timer = setInterval(() => {
      fetch(`/api/orchestra/sync/${sync.id}`).then((r) => r.json()).then((x: SyncState) => setSync(x)).catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [sync?.id, sync?.delivered]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!bot) return;
    setTree(null);
    setError(null);
    setPick(0);
    getTree(ws, bot.id).then(setTree).catch((e) => setError((e as Error).message));
  }, [ws, bot?.id]);
  useEffect(() => {
    input.current?.focus();
  }, [botIdx]);

  const worktrees = (tree?.nodes ?? []).filter((n) => !n.main);
  const targets: Target[] = [
    { key: "main", label: t("main"), sub: tree?.main ? tree.main.slice(0, 8) : t("no main yet") },
    { key: "all", label: t("all @n", { "@n": worktrees.length }), sub: t("every worktree answers; purrbot hands the answers to main, main sums up and sends next steps") },
    ...worktrees.map((n) => ({ key: n.sessions[0].id, label: n.branch ?? n.cwd.split("/").pop() ?? "?", sub: n.sessions[0].title, live: Boolean(n.sessions[0].writer) })),
  ];
  const cur = targets[Math.min(pick, targets.length - 1)];

  const send = useCallback(async () => {
    const line = text.trim();
    if (!line || !bot || sending) return;
    setSending(true);
    setError(null);
    try {
      const r = (await sendOrchestra({ ws, bot: bot.id, to: cur.key, text: line })) as Awaited<ReturnType<typeof sendOrchestra>> & { sync?: string };
      setResult(r.sent);
      if (r.sync) fetch(`/api/orchestra/sync/${r.sync}`).then((x) => x.json()).then(setSync).catch(() => {});
      else setSync(null);
      setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }, [text, bot, sending, ws, cur?.key]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return e.preventDefault(), onClose();
    if (e.key === "Enter" && !e.shiftKey) return e.preventDefault(), void send();
    if (e.key === "ArrowRight" && !text) return e.preventDefault(), setPick((p) => (p + 1) % targets.length);
    if (e.key === "ArrowLeft" && !text) return e.preventDefault(), setPick((p) => (p - 1 + targets.length) % targets.length);
    if (e.key === "ArrowDown") return e.preventDefault(), setBotIdx((i) => (i + 1) % bots.length), setResult(null);
    if (e.key === "ArrowUp") return e.preventDefault(), setBotIdx((i) => (i - 1 + bots.length) % bots.length), setResult(null);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") return e.preventDefault(), e.stopPropagation(), setPick((p) => (p + 1) % targets.length);
  };

  if (!bot) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/25 pt-[14vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-[min(640px,92vw)] overflow-hidden rounded-2xl border border-line bg-bg shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]">
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <BotAvatar of={bot.cwd} size={22} />
          <span className="truncate text-[14px] font-semibold">{bot.name}</span>
          {bots.length > 1 && <span className="text-[11.5px] text-faint">{t("↑↓ bot")}</span>}
          <button type="button" onClick={onClose} aria-label={t("Close")} className="ml-auto grid size-7 place-items-center rounded-md text-faint hover:bg-side hover:text-ink">
            <X size={15} />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 px-4 pt-3">
          {targets.map((tg, i) => (
            <button
              key={tg.key}
              type="button"
              onClick={() => (setPick(i), input.current?.focus())}
              title={tg.sub}
              className={`flex max-w-[220px] items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] ${
                i === pick ? "border-ginger-fill bg-ginger-fill text-ginger-ink" : "border-line text-soft hover:border-ink/30 hover:text-ink"
              }`}
            >
              {tg.key === "main" && <Crown size={12} className="shrink-0" />}
              {tg.live !== undefined && <span className={`size-1.5 shrink-0 rounded-full ${tg.live ? "bg-[#3fae5f]" : "border border-current opacity-60"}`} />}
              <span className="truncate">{tg.label}</span>
            </button>
          ))}
          {!tree && !error && <span className="py-1 text-[12.5px] text-faint">{t("reading its sessions…")}</span>}
        </div>
        <p className="truncate px-4 pt-2 text-[12px] text-faint">→ {cur?.sub}</p>
        <div className="flex items-center gap-2 px-4 pt-2 pb-3">
          <input
            ref={input}
            value={text}
            onChange={(e) => (setText(e.target.value), setResult(null))}
            onKeyDown={onKey}
            placeholder={cur?.key === "all" ? t("Tell all of @bot…", { "@bot": bot.name }) : cur?.key === "main" ? t("Tell @bot's main…", { "@bot": bot.name }) : t("Tell @target…", { "@target": cur?.label })}
            className="min-w-0 flex-1 rounded-xl border border-line bg-bg px-3.5 py-2.5 text-[14px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={!text.trim() || sending || !tree}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-ginger-fill text-ginger-ink hover:bg-ginger-hover disabled:bg-raise disabled:text-faint"
            aria-label={t("Send")}
          >
            <Send size={16} />
          </button>
        </div>
        {sync && (
          <div className="border-t border-line px-4 py-2.5 text-[12.5px]">
            <p className="mb-1 font-medium text-soft">{t("sync @id · @done/@total answered", { "@id": sync.id, "@done": sync.reports.filter((r) => r.at).length, "@total": sync.reports.length })}</p>
            {sync.reports.map((r) => (
              <p key={r.session} className="flex items-center gap-2 text-soft">
                {r.at ? <span className="text-[#3fae5f]">✓</span> : <span className="size-2.5 animate-spin rounded-full border-[1.5px] border-ginger border-t-transparent" />}
                <span className="truncate">{r.branch ?? r.session.slice(0, 8)}</span>
              </p>
            ))}
            <p className="mt-1.5 flex items-center gap-2">
              {sync.delivered ? (
                "error" in sync.delivered && sync.delivered.error ? (
                  <span className="text-danger">{t("not handed to main: @error", { "@error": sync.delivered.error })}</span>
                ) : (
                  <a href={`#/s/${sync.main}`} onClick={onClose} className="font-semibold text-ginger hover:underline">
                    → {t("handed to main · open it to see the summary and next steps")}
                  </a>
                )
              ) : (
                <span className="text-faint">{t("waiting for every answer, then main gets them all")}</span>
              )}
            </p>
          </div>
        )}
        {!sync && (result || error) && (
          <div className="border-t border-line px-4 py-2.5 text-[12.5px]">
            {error && <p className="text-danger">{error}</p>}
            {result?.map((r) => (
              <p key={r.session} className="flex gap-2 text-soft">
                <span className={r.how === "busy" || r.how === "error" ? "text-danger" : "text-[#3fae5f]"}>{r.how === "busy" || r.how === "error" ? "✕" : "✓"}</span>
                <span className="truncate">
                  {r.branch ?? r.session.slice(0, 8)} · {r.how === "turn" ? t("answering in a one-shot turn") : r.how === "live" ? t("typed into @where", { "@where": r.note ?? "" }) : r.note}
                </span>
              </p>
            ))}
          </div>
        )}
        <p className="border-t border-line bg-side/60 px-4 py-1.5 text-[11.5px] text-faint">{t("←→ target · ↑↓ bot · Enter send · Esc close")}</p>
      </div>
    </div>
  );
}
