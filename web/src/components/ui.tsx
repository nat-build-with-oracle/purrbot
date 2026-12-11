import { Check, ChevronDown, ChevronRight, Plus, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type HerdrAgent } from "../lib/api";
import { t } from "../lib/i18n";

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-soft hover:bg-side hover:text-ink"
    >
      {children}
    </button>
  );
}

export function NavItem({ icon, label, hint, onClick, active = false, add }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void; active?: boolean; add?: { label: string; onClick: () => void; active?: boolean } }) {
  const main = (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-[14.5px] font-medium ${add ? "pr-10" : ""} ${active ? "bg-raise text-ink" : "hover:bg-raise"}`}
    >
      <span className={active ? "text-ginger" : "text-soft"}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {/* the keyboard shortcut, as every look's sidebar shows it */}
      {hint && <span className="shrink-0 text-[12px] font-normal text-faint">{hint}</span>}
    </button>
  );
  if (!add) return main;
  // the row's own "+" (Bots: New bot), a button beside the row's button, not inside it
  return (
    <div className="relative">
      {main}
      <button
        type="button"
        onClick={add.onClick}
        aria-label={add.label}
        title={add.label}
        aria-current={add.active ? "page" : undefined}
        className={`absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md ${add.active ? "bg-ginger-wash text-ginger" : "text-faint hover:bg-bg hover:text-ink"}`}
      >
        <Plus size={15} />
      </button>
    </div>
  );
}

// Archive in one click, next to the pin (Nat 2026-11-29: "ควรมีปุ่ม archive ซ่อนไปง่ายๆ"). The App listens for the event and
// saves it to prefs.archivedSessions, the same list the context menu's Archive uses (the eye toggle shows them again).
export function ArchiveButton({ id }: { id: string }) {
  return (
    <button
      type="button"
      aria-label={t("Archive session")}
      title={t("Archive (hide). The eye at the top shows archived sessions again.")}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("purrbot:archive", { detail: id }));
      }}
      className="grid size-6 shrink-0 place-items-center rounded-md text-faint opacity-0 group-hover:opacity-100 hover:bg-raise hover:text-ink focus-visible:opacity-100"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><path d="M10 12h4" /></svg>
    </button>
  );
}

export function PinButton({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={on ? t("Unpin @label", { "@label": label }) : t("Pin @label", { "@label": label })}
      title={on ? t("Unpin") : t("Pin")}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={`grid size-6 shrink-0 place-items-center rounded-md hover:bg-raise ${on ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
    >
      <Star size={13} className={on ? "fill-ginger-fill text-ginger-fill" : "text-faint"} />
    </button>
  );
}

export function Crumb({ href, label, className = "" }: { href: string; label: string; className?: string }) {
  return (
    <a
      href={href}
      className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-soft hover:bg-side hover:text-ink ${className}`}
      title={t("Back to @label", { "@label": label })}
    >
      <ChevronRight size={14} className="rotate-180" />
      <span className="max-w-[140px] truncate @max-3xl:hidden">{label}</span>
    </a>
  );
}

export function HerdrBadge({ agent }: { agent: HerdrAgent }) {
  const tone =
    agent.status === "working"
      ? "bg-[#e8f3ea] text-[#24683a] dark:bg-[#1f3424] dark:text-[#9ad7a8]"
      : agent.status === "blocked"
        ? "bg-ginger-wash text-ginger"
        : "bg-side text-soft";
  return (
    <span
      className={`inline-flex max-w-[180px] shrink-0 items-center gap-1 truncate whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium tabular ${tone}`}
      // for people: herdr session › workspace; for agents (hover): the exact ids to address it
      title={`${t("herdr session @s · workspace @w", { "@s": agent.hsession ?? t("default"), "@w": agent.workspace ?? "?" })}${agent.branch ? ` (${agent.branch})` : ""} · ${t("pane @p", { "@p": agent.pane })}${agent.name ? ` · ${agent.name}` : ""}\nherdr --session ${agent.hsession ?? "default"} agent prompt ${agent.pane} "…"`}
    >
      {/* short on screen (one line, never wraps the header); session › workspace › pane in the tooltip */}
      <span className={`size-1.5 shrink-0 rounded-full ${agent.status === "working" ? "bg-[#2f8a4c]" : agent.status === "blocked" ? "bg-ginger" : "bg-faint"}`} />
      <span className="truncate">herdr · {t(agent.status)}</span>
    </span>
  );
}

export function Section({ title, note, wide = false, children }: { title: string; note?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <div className="flex items-baseline gap-3">
        <h3 className="text-[13px] font-semibold text-soft">{title}</h3>
        {note && <span className="text-[12.5px] text-faint">{note}</span>}
      </div>
      <div className={`mt-4 grid ${wide ? "grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4" : "grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3"}`}>{children}</div>
    </section>
  );
}

// One segmented control for every either/or switch: sidebar grouping, Chat | Terminal, Events | Calls.
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
  labelClass = "",
}: {
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  labelClass?: string; // e.g. "max-sm:sr-only": icons only on a phone, the words still read out
}) {
  const pad = size === "sm" ? "h-6 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]";
  return (
    <div role="tablist" aria-label={label} className={`flex shrink-0 rounded-[10px] bg-raise ${size === "sm" ? "p-0.5" : "p-1"}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={`flex items-center gap-1.5 rounded-lg font-medium transition-colors duration-150 ${pad} ${
            value === o.value ? "bg-bg text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]" : "text-soft hover:text-ink"
          } disabled:opacity-40`}
        >
          {o.icon}
          {labelClass ? <span className={labelClass}>{o.label}</span> : o.label}
        </button>
      ))}
    </div>
  );
}

// Our own dropdown (the native <select> popup cannot be styled): a trigger chip and a card of options
// that opens above or below, with a check on the current one, groups, a second line per option, and keys.
export type PickOption = { value: string; label: string; hint?: string; note?: string; disabled?: boolean; group?: string };

export function Picker({
  value,
  options,
  onChange,
  icon,
  label,
  ariaLabel,
  title,
  up = true,
  width = 300,
  align,
  className = "",
  buttonClass,
  labelClass = "",
  chevron = 12,
}: {
  value: string;
  options: PickOption[];
  onChange: (v: string) => void;
  icon?: React.ReactNode;
  label: string;
  ariaLabel: string;
  title?: string;
  up?: boolean;
  width?: number;
  // Which edge of the trigger the card hangs from. Unset = right, unless that would push the card past the
  // left edge of the scroll area it lives in (a picker near the left of a page), then left.
  align?: "left" | "right";
  className?: string;
  buttonClass?: string; // a look's own trigger style (the newer looks' composer), replacing the default
  // e.g. "@max-md:hidden": in a narrow container the trigger shows its icon only. A label cut to "E…" or "D…" (the
  // phone composer, 2026-12-07) says nothing; the icon and the open card still say what it is.
  labelClass?: string;
  chevron?: number | false; // the chevron's size, or none
}) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"left" | "right">(align ?? "right");
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const enabled = options.filter((o) => !o.disabled);
  useEffect(() => {
    if (!open) return;
    setHi(Math.max(0, enabled.findIndex((o) => o.value === value)));
    if (align) setSide(align);
    else if (root.current) {
      const r = root.current.getBoundingClientRect();
      let edge = 0;
      for (let el = root.current.parentElement; el; el = el.parentElement) {
        const st = getComputedStyle(el);
        if (/(auto|scroll|hidden|clip)/.test(st.overflowX + st.overflowY)) {
          edge = el.getBoundingClientRect().left;
          break;
        }
      }
      setSide(r.right - width < edge + 8 ? "left" : "right");
    }
    const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", away);
    return () => removeEventListener("mousedown", away);
  }, [open]);
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowUp", "ArrowDown", "Enter", " "].includes(e.key)) (e.preventDefault(), setOpen(true));
      return;
    }
    if (e.key === "Escape") (e.preventDefault(), setOpen(false));
    else if (e.key === "ArrowDown") (e.preventDefault(), setHi((h) => (h + 1) % enabled.length));
    else if (e.key === "ArrowUp") (e.preventDefault(), setHi((h) => (h - 1 + enabled.length) % enabled.length));
    else if (e.key === "Enter" || e.key === " ") (e.preventDefault(), enabled[hi] && pick(enabled[hi].value));
  };
  let lastGroup: string | undefined;
  return (
    <div ref={root} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        className={buttonClass ?? `flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[12.5px] text-soft hover:bg-side ${open ? "bg-side text-ink" : ""}`}
      >
        {icon && <span className="shrink-0">{icon}</span>}
        {label && <span className={`min-w-0 truncate ${labelClass}`}>{label}</span>}
        {chevron !== false && <ChevronDown size={chevron} className={`shrink-0 text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`} />}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          style={{ width }}
          className={`absolute ${side === "left" ? "left-0" : "right-0"} z-40 max-h-[min(420px,60vh)] overflow-y-auto rounded-2xl border border-line bg-bg p-1.5 shadow-[0_18px_44px_-14px_rgb(0_0_0/0.35)] ${
            up ? (side === "left" ? "bottom-full mb-2 origin-bottom-left" : "bottom-full mb-2 origin-bottom-right") : side === "left" ? "top-full mt-2 origin-top-left" : "top-full mt-2 origin-top-right"
          } animate-[pop_140ms_ease-out]`}
        >
          {options.map((o) => {
            const head = o.group && o.group !== lastGroup ? o.group : null;
            lastGroup = o.group;
            const on = o.value === value;
            const isHi = enabled[hi]?.value === o.value;
            return (
              <div key={o.value}>
                {head && <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">{head}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  disabled={o.disabled}
                  onMouseEnter={() => !o.disabled && setHi(enabled.findIndex((x) => x.value === o.value))}
                  onClick={() => pick(o.value)}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left disabled:opacity-45 ${isHi ? "bg-raise" : ""}`}
                >
                  <span className={`mt-[3px] grid size-4 shrink-0 place-items-center rounded-full ${on ? "bg-ginger-fill text-ginger-ink" : ""}`}>
                    {on && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={`truncate text-[13.5px] ${on ? "font-semibold" : "font-medium"}`}>{o.label}</span>
                      {o.hint && <span className="ml-auto shrink-0 font-mono text-[11px] text-faint">{o.hint}</span>}
                    </span>
                    {o.note && <span className="mt-0.5 block text-[12px] leading-snug text-faint">{o.note}</span>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// A popover closes on Esc and on a click outside it (box = the element holding the button and the popover)
export function useDismiss(box: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), close());
    const down = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && close();
    window.addEventListener("keydown", key, true);
    window.addEventListener("mousedown", down);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("mousedown", down);
    };
  }, [open, close, box]);
}

// a button that asks once: the first click turns it into "<confirm>?" for 4 s, the second click runs it.
// stop: the click does not reach a clickable row around it (a workspace row switches on click).
export function ConfirmButton({ onConfirm, confirm, className, armedClassName, title, ariaLabel, stop = false, children }: { onConfirm: () => void; confirm: string; className: string; armedClassName: string; title?: string; ariaLabel?: string; stop?: boolean; children: React.ReactNode }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      title={title}
      aria-label={armed ? confirm : ariaLabel}
      onClick={(e) => {
        if (stop) e.stopPropagation();
        if (armed) (setArmed(false), onConfirm());
        else setArmed(true);
      }}
      onBlur={() => setArmed(false)}
      className={armed ? armedClassName : className}
    >
      {armed ? confirm : children}
    </button>
  );
}

// where a session or member stands: git branch (or "no git"), the worktree when it is not the main checkout, herdr
// workspace. "wt main" beside "⎇ main" said the same thing twice on most rows, so the main checkout shows no chip.
// nowrap: one line that gives way (chips truncate) instead of pushing the row wider than the page; the session
// list's long worktree names did that, and the Bots page grew a sideways scrollbar (2026-12-07).
export type Where = { git?: boolean; branch?: string | null; worktree?: string | null; ws?: string | null };
export function WhereLine({ w, className = "", nowrap = false }: { w: Where; className?: string; nowrap?: boolean }) {
  const chip = `rounded bg-side px-1.5 py-px ${nowrap ? "min-w-0 truncate" : ""}`;
  return (
    <span className={`inline-flex items-center gap-1 font-mono text-[11px] text-faint ${nowrap ? "min-w-0 overflow-hidden whitespace-nowrap" : "flex-wrap"} ${className}`}>
      <span className={chip} title={t("git branch")}>{w.git === false ? t("no git") : `⎇ ${w.branch ?? "?"}`}</span>
      {w.git !== false && w.worktree && <span className={chip} title={t("git worktree")}>wt {w.worktree}</span>}
      {w.ws && <span className={chip} title={t("herdr workspace")}>ws {w.ws}</span>}
    </span>
  );
}

// branch + worktree for a set of folders, from the server (cached there 30 s)
const whereMemo = new Map<string, Where>();
export function useWhere(cwds: (string | null | undefined)[]) {
  const key = [...new Set(cwds.filter(Boolean) as string[])].sort().join("\n");
  const [m, setM] = useState<Record<string, Where>>(() => Object.fromEntries(key.split("\n").filter((c) => whereMemo.has(c)).map((c) => [c, whereMemo.get(c)!])));
  useEffect(() => {
    if (!key) return;
    const q = key.split("\n").map((c) => `cwd=${encodeURIComponent(c)}`).join("&");
    fetch(`/api/where?${q}`).then((r) => (r.ok ? r.json() : {})).then((d: Record<string, Where>) => {
      for (const [c, w] of Object.entries(d)) whereMemo.set(c, w);
      setM(d);
    }).catch(() => {});
  }, [key]);
  return m;
}
