// The sidebar of every look (Nat 2026-12-08: "make ux menu consistency of each theme"; the designs are the Paper ones of
// 2026-12-06): the brand row, the main rows, History (recent sessions) and a footer with the machine and Settings.
// Purple draws it in its own sizes; Classic, the Claude look and Build with Oracle share the other sizes, each in its own
// colours. Classic had a sidebar of its own (Sidebar.tsx, with a Bots / Folders / Sessions tree) until then.
// Media, Artifacts and Scheduled are in the designs as planned features; their rows come with the features.
import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, Download, type LucideIcon, Plus, Search, Settings, Smartphone, Settings2 } from "lucide-react";
import { NAV, type NavId, SEARCH, SETTINGS_ON, SIDEBAR_MAIN, SIDEBAR_REST, isOn, segmentOfHash } from "../lib/nav";
import { type HerdrAgent, type Prefs, type SessionInfo } from "../lib/api";
import { go } from "../lib/lib";
import { useWorkspace } from "./workspace";
import { History } from "../sidebar/History";
import { backendLabel, changeMachine, hosted, machineWhere } from "../lib/host";
import { BRAND, LOOK } from "../lib/look";

type Row = { Icon: LucideIcon; label: string; hint?: string; active?: boolean; onClick: () => void; add?: { label: string; active: boolean; onClick: () => void } };

// Sizes and colours from the Paper designs (Nat 2026-12-06, "perfect pixel"): the Purple sidebar (272 px, a top group of
// big rows, then Bots / Team / Rooms / Tasks / Workspaces smaller, History with avatars, the server line) and the Claude
// look's (260 px, one list of rows, the bell and Debug in a small pill beside the wordmark). Build with Oracle uses the
// Claude look's frame.
const P = LOOK === "purple";

export function SiteSidebar({
  sessions,
  error,
  activeId,
  prefs,
  herdr,
  working = [],
  waiting = [],
  machine,
  onSearch,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  working?: string[];
  waiting?: string[];
  machine: string | null; // the server's machine name (/api/info), when it sends one
  onSearch: () => void;
}) {
  const [page, setPage] = useState(() => segmentOfHash(location.hash));
  useEffect(() => {
    const f = () => setPage(segmentOfHash(location.hash));
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);

  // rows from the one menu (nav.ts); Search opens the palette, so it is this sidebar's own row
  const navRow = (id: NavId): Row => {
    const plus = NAV[id].add;
    return {
      Icon: NAV[id].Icon,
      label: NAV[id].label,
      hint: NAV[id].hint,
      active: isOn(id, page) || Boolean(plus && isOn(plus, page)),
      onClick: () => go(NAV[id].route),
      // Bots: New bot as the row's "+" (nav.ts)
      add: plus ? { label: NAV[plus].label, active: isOn(plus, page), onClick: () => go(NAV[plus].route) } : undefined,
    };
  };
  const [newChat, ...watch] = SIDEBAR_MAIN.map(navRow);
  const top: Row[] = [newChat, { Icon: Search, label: SEARCH.label, hint: SEARCH.hint, onClick: onSearch }];
  // Team, Rooms and Tasks are always listed, as in the designs; outside a workspace their page says how to get one
  const rest: Row[] = SIDEBAR_REST.map(navRow);

  const name = machine ?? backendLabel();
  const where = machineWhere();
  const machineTitle = hosted ? t("Connected to @host. Click to change machine.", { "@host": backendLabel() }) : t("purrbot on this computer");

  const row = (r: Row, small = false) => {
    const main = (
      <button
        key={r.label}
        type="button"
        onClick={r.onClick}
        aria-current={r.active ? "page" : undefined}
        className={
          (P
            ? `flex w-full shrink-0 items-center gap-3 rounded-[10px] text-left ${small ? "row-side px-4 row-text-14" : "px-3.5 row-y-9 row-text-15"} leading-[18px] ${r.active ? "site-active bg-select font-semibold text-ginger" : "font-medium text-soft hover:bg-select/60"}`
            : `flex w-full items-center gap-3 rounded-[9px] px-2.5 row-y-7 text-left row-text-15 leading-[18px] ${r.active ? "site-active bg-select text-ink" : "text-ink hover:bg-raise"}`) + (r.add ? " pr-10" : "")
        }
      >
        <r.Icon size={P && small ? 16 : 18} strokeWidth={P && !small ? 1.9 : 2} className={`shrink-0 ${P ? "" : "text-ink/95"}`} />
        <span className="min-w-0 flex-1 truncate">{r.label}</span>
        {r.hint && <span className={`shrink-0 ${P ? "text-[12px] leading-4 tracking-[0.04em]" : "text-[12.5px] leading-4"} font-normal text-hint`}>{r.hint}</span>}
      </button>
    );
    if (!r.add) return main;
    return (
      <div key={r.label} className="relative shrink-0">
        {main}
        <button
          type="button"
          onClick={r.add.onClick}
          aria-label={r.add.label}
          title={r.add.label}
          aria-current={r.add.active ? "page" : undefined}
          className={`absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md ${r.add.active ? "bg-select text-ginger" : "text-faint hover:bg-bg hover:text-ink"}`}
        >
          <Plus size={15} />
        </button>
      </div>
    );
  };

  const historyRows = <History sessions={sessions} error={error} activeId={activeId} prefs={prefs} herdr={herdr} working={working} waiting={waiting} />;



  return (
    <aside className="site-sidebar flex w-[260px] shrink-0 flex-col border-r border-line bg-side px-2.5 pt-3.5 pb-3">
      {/* the sidebar button, the bell and Debug are in the top bar, as in every look */}
      <div className="flex h-9 shrink-0 items-center pr-1.5 pb-4 pl-2">
        <WorkspaceBrand />
      </div>

      <nav className="flex shrink-0 flex-col gap-0.5">
        {/* the same groups as every look (nav.ts): New chat, Search, Live board, Office, a rule, the rest */}
        {[...top, ...watch].map((r) => row(r))}
        <div className="px-2.5 py-[5px]">
          <div className="h-px bg-line" />
        </div>
        {rest.map((r) => row(r))}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto pt-[18px]">
        {historyRows}
        </div>
        <footer className="flex shrink-0 flex-col gap-1.5 border-t border-select px-5 pt-3.5 pb-[18px]">
          <div className="flex items-center justify-between gap-2">
            <button type="button" disabled={!hosted} onClick={changeMachine} title={machineTitle} className="-m-1 flex min-w-0 items-center gap-[9px] rounded-md p-1 text-left enabled:hover:bg-select/60">
              <span className="size-2 shrink-0 rounded-full bg-[#198154]" />
              <span className="truncate text-[14px] leading-[18px] font-medium">
                <span className="font-semibold">{name}</span>
                <span className="text-soft"> · {where}</span>
              </span>
            </button>
            <a href="#/pair" aria-label={NAV.pair.label} title={t("Pair a phone: scan a QR code")} aria-current={page === "pair" ? "page" : undefined} className={`-m-1.5 grid size-[30px] shrink-0 place-items-center rounded-full hover:bg-select/60 ${page === "pair" ? "bg-select text-ginger" : "text-soft"}`}>
              <Smartphone size={17} strokeWidth={1.8} />
            </a>
            <a href="#/settings" aria-label={NAV.settings.label} title={NAV.settings.label} aria-current={SETTINGS_ON.includes(page) ? "page" : undefined} className={`-m-1.5 grid size-[30px] shrink-0 place-items-center rounded-full hover:bg-select/60 ${SETTINGS_ON.includes(page) ? "bg-select text-ginger" : "text-soft"}`}>
              <Settings size={18} strokeWidth={1.8} />
            </a>
          </div>
          <p className="truncate text-[12px] leading-4 text-soft">
            {t("Server")} <span className="font-mono text-[11px] leading-[14px] text-ink">{hosted ? backendLabel() : t("same origin")}</span>
          </p>
        </footer>
      </aside>
    );

  return (
    <aside className="site-sidebar flex w-[260px] shrink-0 flex-col border-r border-line bg-side px-2.5 pt-3.5 pb-3">
      {/* the sidebar button, the bell and Debug are in the top bar, as in every look */}
      <div className="flex h-9 shrink-0 items-center pr-1.5 pb-4 pl-2">
        <WorkspaceBrand />
      </div>

      <nav className="flex shrink-0 flex-col gap-0.5">
        {/* the same groups as every look (nav.ts): New chat, Search, Live board, Office, a rule, the rest */}
        {[...top, ...watch].map((r) => row(r))}
        <div className="px-2.5 py-[5px]">
          <div className="h-px bg-line" />
        </div>
        {rest.map((r) => row(r))}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto pt-[18px]">
        <div className="flex shrink-0 items-center justify-between px-2.5 pb-2">
          <p className="text-[13px] leading-4 text-mute">{t("History")}</p>
          <a href="#/chats" className="text-[12.5px] leading-4 text-soft hover:text-ink hover:underline">
            {t("All chats")}
          </a>
        </div>
        {historyRows}
      </div>

      <footer className="flex shrink-0 items-center gap-2.5 border-t border-line pt-3 pr-1 pb-0.5 pl-2.5">
        <button type="button" disabled={!hosted} onClick={changeMachine} title={machineTitle} className="-my-1 -ml-1.5 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pl-1.5 text-left enabled:hover:bg-raise">
          <span className="size-[9px] shrink-0 rounded-full bg-[#5fc48a]" />
          <span className="shrink-0 text-[14.5px] leading-[18px] font-medium">{name}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] leading-4 text-mute">{where}</span>
          {hosted && <ChevronsUpDown size={14} className="shrink-0 text-mute" />}
        </button>
        <span className="h-[18px] w-px shrink-0 bg-line" />
        <a href="#/pair" aria-label={NAV.pair.label} title={t("Pair a phone: scan a QR code")} aria-current={page === "pair" ? "page" : undefined} className={`grid size-7 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${page === "pair" ? "bg-select text-ink" : "text-soft"}`}>
          <Smartphone size={16} strokeWidth={1.9} />
        </a>
        <a href="#/settings" aria-label={NAV.settings.label} title={NAV.settings.label} aria-current={SETTINGS_ON.includes(page) ? "page" : undefined} className={`grid size-7 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${SETTINGS_ON.includes(page) ? "bg-select text-ink" : "text-soft"}`}>
          <Settings size={17} strokeWidth={1.9} />
        </a>
      </footer>
    </aside>
  );
}

// The cat and the wordmark; a click opens the workspace switcher (the same choices as Classic's switcher)
function WorkspaceBrand() {
  const { id, list, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, []);
  const current = list.find((w) => w.id === id);
  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={t("Workspace: @name", { "@name": current?.name ?? t("This computer") })}
        className={`-mx-1.5 flex w-[calc(100%+12px)] min-w-0 items-center rounded-lg px-1.5 text-left hover:bg-raise ${P ? "gap-2.5" : "gap-[9px]"}`}
      >
        <img src={BRAND} alt="" width={22} height={22} className="shrink-0 rounded-md" />
        <span className="min-w-0">
          <span className={`brand-name block truncate ${P ? "text-[21px] leading-[26px] font-semibold tracking-[-0.02em]" : "text-[25px] leading-[30px] font-medium tracking-[-0.01em]"}`}><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
          {current && current.kind !== "local" && <span className="block truncate text-[11px] leading-tight text-faint">{current.name}</span>}
        </span>
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-1 w-[236px] rounded-xl border border-line bg-bg p-1.5 text-[13.5px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)]">
          <p className="px-2 pt-1 pb-1.5 text-[12px] text-faint">{t("Switch workspace")}</p>
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => (setOpen(false), switchTo(w.id))}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block truncate text-[11.5px] text-faint">{w.kind === "local" ? t("every Claude Code session here") : t("@n bots", { "@n": w.bots ?? 0 })}</span>
              </span>
              {w.id === id && <Check size={15} className="shrink-0 text-ginger" />}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Download size={14} className="text-soft" /> {t("Import a team…")}
          </a>
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Settings2 size={14} className="text-soft" /> {t("Manage workspaces")}
          </a>
        </div>
      )}
    </div>
  );
}
