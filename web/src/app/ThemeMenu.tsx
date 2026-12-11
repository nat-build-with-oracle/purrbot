// The Theme menu (Nat 2026-12-07: "can change theme easy around this?"): light or dark, and every look, one click away.
// Picking a look reloads the page, like Settings > Look.
//
// LookButton is the ONE way in, the same pill in the same place in every look (Nat 2026-12-07, /ux-navbar: "theme สีม่วง
// มันมี switch theme ได้ แต่พอ switch theme ไป theme อื่น มัน switch กลับมาไม่ได้ ... Navbar มัน switching menu มันไม่เหมือนกัน").
// Before, Purple had a Theme pill (hidden on phones), Classic a sun/moon icon, and the Claude and Oracle looks only a
// palette icon in the sidebar footer, gone with the sidebar closed: a look you could enter but not leave. Now the
// top-right corner of every page holds this pill: the top bar's last item, a floating corner on the pages that have
// no top bar (Claude and Oracle looks), and the phone's own Today / Chats header.
import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { LOOK, LOOKS, setLook } from "../lib/look";
import { t } from "../lib/i18n";

export function ThemeMenu({ dark, setDark, children, label, className, align = "right", up = false }: {
  dark: boolean;
  setDark: Dispatch<SetStateAction<boolean>>;
  children: ReactNode; // what the button shows
  label: string;
  className: string;
  align?: "left" | "right";
  up?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const mode = (d: boolean, icon: ReactNode, text: string) => (
    <button
      type="button"
      onClick={() => setDark(d)}
      aria-pressed={dark === d}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] leading-4 font-semibold ${dark === d ? "bg-card text-ink shadow-sm" : "text-soft hover:text-ink"}`}
    >
      {icon} {text}
    </button>
  );
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)} className={className}>
        {children}
      </button>
      {open && (
        <div role="menu" className={`absolute z-50 w-[248px] rounded-2xl border border-line bg-card p-2 shadow-xl ${align === "right" ? "right-0" : "left-0"} ${up ? "bottom-full mb-2" : "top-full mt-2"}`}>
          <div className="flex gap-1 rounded-[10px] bg-raise p-1">
            {mode(false, <Sun size={14} />, t("Light"))}
            {mode(true, <Moon size={14} />, t("Dark"))}
          </div>
          <p className="px-2 pt-3 pb-1.5 text-[11.5px] leading-[14px] font-semibold tracking-[0.06em] text-faint uppercase">{t("Look")}</p>
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="menuitemradio"
              aria-checked={LOOK === l.id}
              onClick={() => (LOOK === l.id ? setOpen(false) : setLook(l.id))}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-[7px] text-left hover:bg-raise"
            >
              <span className="flex shrink-0 overflow-hidden rounded-full border border-line">
                {l.swatch.map((c) => (
                  <span key={c} className="size-[9px]" style={{ background: c }} />
                ))}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] leading-[18px] font-medium">{l.name}</span>
              {LOOK === l.id && <Check size={15} className="shrink-0 text-ginger" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Theme = { dark: boolean; setDark: Dispatch<SetStateAction<boolean>> };
const ThemeCtx = createContext<Theme | null>(null);
export const ThemeProvider = ThemeCtx.Provider;

// the swatch of the look in use + "Theme" (on a phone, or with `compact`, the swatch alone, same round button)
export function LookButton({ compact = false }: { compact?: boolean }) {
  const theme = useContext(ThemeCtx);
  if (!theme) return null;
  const look = LOOKS.find((l) => l.id === LOOK) ?? LOOKS[0];
  return (
    <ThemeMenu
      dark={theme.dark}
      setDark={theme.setDark}
      label={t("Theme: @look, @mode. Change the look, or light and dark", { "@look": look.name, "@mode": theme.dark ? t("dark") : t("light") })}
      className={`flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-card text-[13.5px] leading-4 font-semibold text-ink hover:bg-raise ${
        compact ? "w-9 justify-center" : "pr-3.5 pl-3 max-sm:w-9 max-sm:justify-center max-sm:px-0"
      }`}
    >
      <span data-look-button={look.id} className="flex shrink-0 overflow-hidden rounded-full border border-line">
        {look.swatch.map((c) => (
          <span key={c} className="size-[9px]" style={{ background: c }} />
        ))}
      </span>
      <span className={compact ? "sr-only" : "max-sm:sr-only"}>{t("Theme")}</span>
    </ThemeMenu>
  );
}
