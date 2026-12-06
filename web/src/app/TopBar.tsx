// App's top bar: the sidebar button, the bar title, and the view switch, bell, theme and debug buttons, per look.
import { type Dispatch, type SetStateAction } from "react";
import { Bug, ChevronLeft, Info as InfoIcon, Moon, PanelLeft, Sun } from "lucide-react";
import { LOOK, NEW_FRAME } from "../look";
import { type Route, type View } from "../lib";
import { IconButton } from "../ui";
import { ClaudeViewSwitch, PanelButton, ViewSwitch } from "../Header";
import { NotificationBell, type Note } from "../Notifications";
import { BarTitle } from "./BarTitle";
import { ThemeMenu } from "./ThemeMenu";

type Props = Omit<Parameters<typeof BarTitle>[0], "route"> & {
  route: Route;
  view: View;
  onView: (v: View) => void;
  canTerminal: boolean;
  sideOpen: boolean;
  setSideOpen: Dispatch<SetStateAction<boolean>>;
  waiting: string[];
  notes: Note[];
  setNotes: (n: Note[]) => void;
  dark: boolean;
  setDark: Dispatch<SetStateAction<boolean>>;
  debugOpen: boolean;
  setDebugOpen: Dispatch<SetStateAction<boolean>>;
};

export function TopBar({ route, view, onView, canTerminal, sideOpen, setSideOpen, waiting, notes, setNotes, dark, setDark, debugOpen, setDebugOpen, ...title }: Props) {
  const siteLook = NEW_FRAME;
  const { purpleSession } = title;
  // a chat on a phone: a back arrow to Chats instead of the sidebar button (the tab bar's More opens the sidebar)
  const chatPage = route.page === "session" || route.page === "new";
  return (
    <header
      className={`@container flex shrink-0 ${
        purpleSession
          ? "items-start border-b border-line pt-4 pr-[22px] pb-3.5 pl-[26px] max-sm:pt-3 max-sm:pr-3 max-sm:pb-3 max-sm:pl-3.5"
          : LOOK === "purple"
            ? "h-[72px] items-center pr-[22px] pl-[26px] max-sm:h-[60px] max-sm:pr-3 max-sm:pl-3.5"
            : LOOK === "claude"
              ? "h-14 items-center pr-[18px] pl-[22px]"
              : "h-[60px] items-center border-b border-line px-4"
      }`}
    >
      {/* the content is capped and centred: on a wide screen the title and the tabs stay near the chat column.
          Purple (its Paper design): no rule under the bar, the sidebar button always here, then the title */}
      {chatPage && (
        <a href="#/chats" aria-label="Back to chats" title="Chats" className="-my-1.5 -ml-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-ink sm:hidden">
          <ChevronLeft size={24} strokeWidth={2} />
        </a>
      )}
      {LOOK === "purple" ? (
        <button type="button" onClick={() => setSideOpen(!sideOpen)} aria-label={sideOpen ? "Hide sidebar" : "Show sidebar"} title={sideOpen ? "Hide sidebar" : "Show sidebar"} className={`-m-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-soft hover:bg-select hover:text-ink ${purpleSession ? "mt-[-2px]" : ""} ${chatPage ? "max-sm:hidden" : ""}`}>
          <PanelLeft size={20} strokeWidth={1.8} />
        </button>
      ) : !(siteLook && sideOpen) && (
        <span className={chatPage ? "max-sm:hidden" : "contents"}>
          <IconButton label={sideOpen ? "Hide sidebar" : "Show sidebar"} onClick={() => setSideOpen(!sideOpen)}>
            <PanelLeft size={18} />
          </IconButton>
        </span>
      )}
      <div className={`flex w-full min-w-0 gap-3 ${purpleSession ? "items-start pl-[22px] max-sm:pl-2.5" : LOOK === "purple" ? "items-center pl-[22px] max-sm:pl-2.5" : LOOK === "claude" ? "items-center" : "mx-auto max-w-[1100px] items-center pl-3"}`}>
          <BarTitle route={route} {...title} />
      <div className="ml-auto flex items-center gap-2">
        {(route.page === "session" || (route.page === "new" && view === "terminal")) && LOOK === "claude" && <ClaudeViewSwitch view={view} onChange={onView} canTerminal={canTerminal} />}
        {(route.page === "session" || route.page === "new") && !siteLook && <ViewSwitch view={view} onChange={onView} canTerminal={canTerminal} />}
        {(!siteLook || (LOOK === "purple" && (waiting.length > 0 || notes.some((n) => !n.read)))) && <NotificationBell notes={notes} waiting={waiting} onChange={setNotes} />}
        {LOOK === "purple" && (
          <>
            <ThemeMenu dark={dark} setDark={setDark} label="Theme: light or dark, and the look" className="flex shrink-0 items-center gap-2 rounded-full bg-[#e7e1fa] px-[15px] py-[9px] text-[14px] leading-[18px] font-semibold hover:bg-[#ddd5f8] max-sm:hidden dark:bg-select dark:hover:bg-raise">
              <span className="size-[11px] shrink-0 rounded-full bg-ginger" /> Theme
            </ThemeMenu>
            <button
              type="button"
              aria-pressed={debugOpen}
              aria-label="Debug: what happens behind the page"
              title="Debug: what happens behind the page"
              onClick={() => setDebugOpen(!debugOpen)}
              className={`-mr-1.5 grid size-8 shrink-0 place-items-center rounded-lg hover:bg-select ${debugOpen ? "bg-select text-ginger" : "text-soft hover:text-ink"}`}
            >
              <InfoIcon size={20} strokeWidth={1.8} />
            </button>
          </>
        )}
        {!siteLook && (
        <button
          type="button"
          aria-pressed={debugOpen}
          title="Debug: what happens behind the page"
          onClick={() => setDebugOpen(!debugOpen)}
          className={`grid size-9 place-items-center rounded-lg hover:bg-side ${debugOpen ? "bg-ginger-wash text-ginger" : "text-soft hover:text-ink"}`}
        >
          <Bug size={17} />
        </button>
        )}
        {LOOK !== "claude" && LOOK !== "purple" && (
        <ThemeMenu dark={dark} setDark={setDark} label="Theme: light or dark, and the look" className="grid size-9 place-items-center rounded-lg text-soft hover:bg-side hover:text-ink">
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </ThemeMenu>
        )}
        {LOOK === "claude" && (route.page === "session" || route.page === "new") && (
          <>
            <span className="w-1 shrink-0" />
            <PanelButton open={debugOpen} onClick={() => setDebugOpen(!debugOpen)} />
          </>
        )}
      </div>
      </div>
    </header>
  );
}
