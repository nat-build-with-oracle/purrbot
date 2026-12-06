// The account-style workspace switcher at the top of the sidebar.
import { Check, ChevronDown, Download, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BRAND } from "../look";
import { useWorkspace } from "./context";

// The account-style switcher in the sidebar's top.
export function WorkspaceSwitcher() {
  const { id, list, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, []);
  const current = list.find((w) => w.id === id) ?? { id: "local", name: "This computer", kind: "local" as const };
  return (
    <div ref={box} className="relative px-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-[60px] w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-raise"
      >
        <img src={BRAND} alt="" width={26} height={26} className="shrink-0 rounded-[24%]" />
        <span className="min-w-0 flex-1">
          <span className="brand-name block text-[15px] leading-tight font-semibold"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
          <span className="block truncate text-[12px] leading-tight text-faint">{current.name}</span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-faint" />
      </button>
      {open && (
        <div className="absolute right-3 left-3 z-30 mt-1 rounded-xl border border-line bg-bg p-1.5 text-[13.5px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)]">
          <p className="px-2 pt-1 pb-1.5 text-[12px] text-faint">Switch workspace</p>
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                setOpen(false);
                switchTo(w.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block truncate text-[11.5px] text-faint">
                  {w.kind === "local" ? "every Claude Code session on this computer" : `${w.bots} bots · ${w.source?.type === "charter" ? "team charter" : w.source?.type === "openbot" ? "OpenBot import" : "team file"}`}
                </span>
              </span>
              {w.id === id && <Check size={15} className="shrink-0 text-ginger" />}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Download size={14} className="text-soft" /> Import a team…
          </a>
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Settings2 size={14} className="text-soft" /> Manage workspaces
          </a>
        </div>
      )}
    </div>
  );
}
