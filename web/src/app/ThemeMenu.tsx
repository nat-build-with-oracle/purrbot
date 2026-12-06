// The Theme menu (Nat 2026-12-07: "can change theme easy around this?"): light or dark, and every look, one click from
// the top bar (or the Claude look's sidebar). Picking a look reloads the page, like Settings > Look.
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { LOOK, LOOKS, setLook } from "../look";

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
            {mode(false, <Sun size={14} />, "Light")}
            {mode(true, <Moon size={14} />, "Dark")}
          </div>
          <p className="px-2 pt-3 pb-1.5 text-[11.5px] leading-[14px] font-semibold tracking-[0.06em] text-faint uppercase">Look</p>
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
