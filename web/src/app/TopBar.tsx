// App's top bar, on every page of every look (Nat 2026-12-08: "make ux menu consistency of each theme"): the sidebar
// button, the title, then Chat / Terminal on a chat, the bell, Debug and the Theme pill, in that order. Each look draws
// them in its own sizes and colours; which controls there are, and where, is the same everywhere.
import { t } from "../i18n";
import { NAV } from "../nav";
import { type Dispatch, type SetStateAction } from "react";
import { Bug, ChevronLeft, PanelLeft } from "lucide-react";
import { LOOK, NEW_FRAME } from "../look";
import { type Route, type View } from "../lib";
import { ClaudeViewSwitch, PurpleViewTabs, ViewSwitch } from "../Header";
import { NotificationBell, type Note } from "../Notifications";
import { BarTitle } from "./BarTitle";
import { LookButton } from "./ThemeMenu";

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
  debugOpen: boolean;
  setDebugOpen: Dispatch<SetStateAction<boolean>>;
};

export function TopBar({ route, view, onView, canTerminal, sideOpen, setSideOpen, waiting, notes, setNotes, debugOpen, setDebugOpen, ...title }: Props) {
  const { purpleSession } = title;
  // a chat on a phone: a back arrow to Chats instead of the sidebar button (the tab bar's More opens the sidebar)
  const chatPage = route.page === "session" || route.page === "new";
  const ViewControl = LOOK === "purple" ? PurpleViewTabs : NEW_FRAME ? ClaudeViewSwitch : ViewSwitch;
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
        <a href="#/chats" aria-label={t("Back to chats")} title={NAV.chats.label} className="-my-1.5 -ml-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-ink sm:hidden">
          <ChevronLeft size={24} strokeWidth={2} />
        </a>
      )}
      <button
        type="button"
        onClick={() => setSideOpen(!sideOpen)}
        aria-label={sideOpen ? t("Hide sidebar") : t("Show sidebar")}
        aria-pressed={sideOpen}
        title={sideOpen ? t("Hide sidebar") : t("Show sidebar")}
        className={`-m-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-soft hover:bg-select hover:text-ink ${purpleSession ? "mt-[-2px]" : ""} ${chatPage ? "max-sm:hidden" : ""}`}
      >
        <PanelLeft size={LOOK === "purple" ? 20 : 18} strokeWidth={1.8} />
      </button>
      <div className={`flex w-full min-w-0 gap-3 ${purpleSession ? "items-start pl-[22px] max-sm:pl-2.5" : LOOK === "purple" ? "items-center pl-[22px] max-sm:pl-2.5" : LOOK === "claude" ? "items-center pl-3" : "mx-auto max-w-[1100px] items-center pl-3"}`}>
          <BarTitle route={route} {...title} />
      <div className="ml-auto flex items-center gap-2">
        {chatPage && <ViewControl view={view} onChange={onView} canTerminal={canTerminal} />}
        <NotificationBell notes={notes} waiting={waiting} onChange={setNotes} />
        <button
          type="button"
          aria-pressed={debugOpen}
          aria-label={t("Debug: what happens behind the page")}
          title={t("Debug: what happens behind the page")}
          onClick={() => setDebugOpen(!debugOpen)}
          className={`grid size-8 shrink-0 place-items-center rounded-lg hover:bg-select max-sm:hidden ${debugOpen ? "bg-select text-ginger" : "text-soft hover:text-ink"}`}
        >
          <Bug size={18} strokeWidth={1.8} />
        </button>
        {/* the Theme pill: last, in the corner, the same in every look (app/ThemeMenu.tsx) */}
        <LookButton />
      </div>
      </div>
    </header>
  );
}
