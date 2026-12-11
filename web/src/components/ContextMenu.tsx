// Right-click menus and a small ask-for-text dialog, shared by the whole page.
// Components call useMenu().open(event, items); what a session or a bot offers comes from useActions().
import { t } from "../lib/i18n";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { SessionInfo, WsBot } from "../lib/api";

export type MenuItem = { label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean; hint?: string } | "sep";
type Ask = { title: string; value: string; resolve: (v: string | null) => void };
type MenuCtx = { open: (e: React.MouseEvent, items: MenuItem[]) => void; ask: (title: string, value: string) => Promise<string | null> };
type ActionsCtx = { forSession: (s: SessionInfo) => MenuItem[]; forBot: (b: WsBot) => MenuItem[] };

const Menu = createContext<MenuCtx>({ open: () => {}, ask: async () => null });
const Actions = createContext<ActionsCtx>({ forSession: () => [], forBot: () => [] });
export const useMenu = () => useContext(Menu);
export const useActions = () => useContext(Actions);
export const ActionsProvider = Actions.Provider;

export function ContextMenuProvider({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && box.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    addEventListener("mousedown", close);
    addEventListener("keydown", close);
    addEventListener("blur", close);
    addEventListener("resize", close);
    return () => {
      removeEventListener("mousedown", close);
      removeEventListener("keydown", close);
      removeEventListener("blur", close);
      removeEventListener("resize", close);
    };
  }, [menu]);

  // keep the menu inside the window
  useEffect(() => {
    const el = box.current;
    if (!menu || !el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(menu.x, innerWidth - r.width - 8);
    const y = Math.min(menu.y, innerHeight - r.height - 8);
    if (x !== menu.x || y !== menu.y) setMenu({ ...menu, x, y });
  }, [menu]);

  const value: MenuCtx = {
    open: (e, items) => {
      if (!items.length) return;
      e.preventDefault();
      e.stopPropagation();
      setMenu({ x: e.clientX, y: e.clientY, items });
    },
    ask: (title, v) => new Promise((resolve) => setAsk({ title, value: v, resolve })),
  };

  return (
    <Menu.Provider value={value}>
      {children}
      {menu && (
        <div
          ref={box}
          role="menu"
          className="fixed z-50 min-w-[210px] rounded-xl border border-line bg-bg p-1 text-[13.5px] shadow-[0_14px_36px_-12px_rgb(0_0_0/0.35)]"
          style={{ left: menu.x, top: menu.y }}
        >
          {menu.items.map((it, i) =>
            it === "sep" ? (
              <div key={i} className="my-1 border-t border-line" />
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  it.onSelect();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-raise ${it.danger ? "text-danger" : ""}`}
              >
                <span className={`grid size-4 place-items-center ${it.danger ? "" : "text-soft"}`}>{it.icon}</span>
                <span className="flex-1">{it.label}</span>
                {it.hint && <span className="text-[11.5px] text-faint">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
      {ask && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/20" onMouseDown={() => (ask.resolve(null), setAsk(null))}>
          <form
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              ask.resolve(ask.value.trim() || null);
              setAsk(null);
            }}
            className="w-[380px] rounded-2xl border border-line bg-bg p-5 shadow-[0_20px_50px_-15px_rgb(0_0_0/0.4)]"
          >
            <p className="text-[15px] font-semibold">{ask.title}</p>
            <input
              autoFocus
              value={ask.value}
              onChange={(e) => setAsk({ ...ask, value: e.target.value })}
              onKeyDown={(e) => e.key === "Escape" && (ask.resolve(null), setAsk(null))}
              className="mt-3 w-full rounded-lg border border-line bg-bg px-3 py-2 text-[14px] outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => (ask.resolve(null), setAsk(null))} className="rounded-full px-4 py-1.5 text-[13.5px] text-soft hover:bg-side">
                {t("Cancel")}
              </button>
              <button type="submit" className="rounded-full bg-ginger-fill px-4 py-1.5 text-[13.5px] font-semibold text-ginger-ink hover:bg-ginger-hover">
                {t("Save")}
              </button>
            </div>
          </form>
        </div>
      )}
    </Menu.Provider>
  );
}
