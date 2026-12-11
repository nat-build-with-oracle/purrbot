// The bell: what the chime was for (Nat 2026-11-29: "มันมีเสียง Noti แต่ว่าไม่รู้ว่า Noti อยู่ไหน"). A session that
// starts waiting for the human (an approval card) and a session whose turn just ended each leave a note here; a click
// opens that session. Kept in localStorage (the last 50), so a reload does not lose them.
import { Bell, Check, Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { BotAvatar } from "./identity";
import { ago } from "../lib/util";

export type Note = { id: string; kind: "waiting" | "done"; sessionId: string; title: string; cwd: string; at: number; read: boolean };
const KEY = "purrbot-notes";

export function loadNotes(): Note[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Note[];
  } catch {
    return [];
  }
}
export const saveNotes = (n: Note[]) => localStorage.setItem(KEY, JSON.stringify(n.slice(0, 50)));

// compact: the small button in the b/c sidebar's brand row (SiteSidebar); its list opens to the right
export function NotificationBell({ notes, waiting, onChange, compact = false }: { notes: Note[]; waiting: string[]; onChange: (n: Note[]) => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const unread = notes.filter((n) => !n.read).length;
  const still = new Set(waiting);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => (window.removeEventListener("mousedown", off), window.removeEventListener("keydown", esc));
  }, [open]);
  const go = (n: Note) => {
    onChange(notes.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    setOpen(false);
    location.hash = `#/s/${n.sessionId}`;
  };
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={unread ? t("Notifications, @n unread", { "@n": unread }) : t("Notifications")}
        aria-expanded={open}
        title={t("Notifications: approvals waiting and turns that finished")}
        onClick={() => setOpen(!open)}
        className={
          compact
            ? `relative grid h-[26px] w-[30px] place-items-center rounded-[7px] hover:bg-select ${open ? "bg-select text-ink" : "text-soft hover:text-ink"}`
            : `relative grid size-9 place-items-center rounded-lg hover:bg-side ${open ? "bg-side text-ink" : "text-soft hover:text-ink"}`
        }
      >
        <Bell size={compact ? 16 : 17} className={waiting.length ? "text-ginger" : ""} />
        {unread > 0 && (
          <span
            className={`absolute grid place-items-center rounded-full bg-[#e5484d] font-bold text-white tabular ring-2 ring-bg ${compact ? "-top-1 -right-1 h-[15px] min-w-[15px] px-0.5 text-[9.5px]" : "-top-0.5 -right-0.5 h-[18px] min-w-[18px] px-1 text-[10.5px]"}`}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className={`absolute top-full z-50 mt-2 w-[380px] animate-[pop_140ms_ease-out] ${compact ? "left-0 origin-top-left" : "right-0 origin-top-right"} overflow-hidden rounded-2xl border border-line bg-bg shadow-[0_18px_44px_-14px_rgb(0_0_0/0.35)]`}>
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <p className="flex-1 text-[14px] font-semibold">{t("Notifications")}</p>
            {unread > 0 && (
              <button type="button" onClick={() => onChange(notes.map((n) => ({ ...n, read: true })))} className="text-[12.5px] text-soft hover:text-ink">
                {t("Mark all read")}
              </button>
            )}
            {notes.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="text-[12.5px] text-faint hover:text-ink">
                {t("Clear")}
              </button>
            )}
          </div>
          <div className="max-h-[min(460px,65vh)] overflow-y-auto p-1.5">
            {notes.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-faint">{t("Nothing yet. A chime and a note here when a bot needs your OK or finishes a turn.")}</p>}
            {notes.map((n) => {
              const live = n.kind === "waiting" && still.has(n.sessionId);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => go(n)}
                  className={`flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-side ${n.read ? "opacity-70" : ""}`}
                >
                  <span className="relative mt-0.5 shrink-0">
                    <BotAvatar of={n.cwd} size={30} />
                    <span className={`absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full ring-2 ring-bg ${n.kind === "waiting" ? "bg-ginger-fill text-ginger-ink" : "bg-[#3f9a5a] text-white"}`}>
                      {n.kind === "waiting" ? <Lock size={9} strokeWidth={3} /> : <Check size={10} strokeWidth={3} />}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{n.title}</span>
                    <span className={`block text-[12px] ${live ? "font-semibold text-ginger" : "text-faint"}`}>
                      {n.kind === "waiting" ? (live ? t("Needs your OK · waiting now") : t("Asked for your OK")) : t("Finished its turn")} · {ago(n.at)}
                    </span>
                  </span>
                  {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-[#e5484d]" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Like Facebook's: the chime also pops a card at the top right, so a sound is never the only sign (Nat 2026-11-29:
// "no notification like facebook menu? only heard sound"). A click opens the session; it fades after 8 s.
export function Toasts({ toasts, onOpen, onClose }: { toasts: Note[]; onOpen: (n: Note) => void; onClose: (id: string) => void }) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed top-16 right-4 z-[90] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((n) => (
        <div key={n.id} className="pointer-events-auto flex animate-[pop_160ms_ease-out] items-start gap-3 rounded-2xl border border-line bg-bg p-3 shadow-[0_18px_44px_-14px_rgb(0_0_0/0.4)]">
          <button type="button" onClick={() => onOpen(n)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
            <span className="relative mt-0.5 shrink-0">
              <BotAvatar of={n.cwd} size={34} />
              <span className={`absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full ring-2 ring-bg ${n.kind === "waiting" ? "bg-ginger-fill text-ginger-ink" : "bg-[#3f9a5a] text-white"}`}>
                {n.kind === "waiting" ? <Lock size={9} strokeWidth={3} /> : <Check size={10} strokeWidth={3} />}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[12px] font-semibold ${n.kind === "waiting" ? "text-ginger" : "text-[#3f9a5a]"}`}>{n.kind === "waiting" ? t("Needs your OK") : t("Finished its turn")}</span>
              <span className="block truncate text-[13.5px] font-medium">{n.title}</span>
            </span>
          </button>
          <button type="button" aria-label={t("Close")} onClick={() => onClose(n.id)} className="shrink-0 px-1 text-[16px] leading-none text-faint hover:text-ink">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
