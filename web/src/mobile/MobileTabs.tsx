// The phone's tab bar (Paper M1): a floating pill at the bottom. The open tab is a dark pill with its name; the
// others are icons. Chats carries how many sessions ask you. More opens the sidebar (settings, team, workspaces...).
import { Menu } from "lucide-react";
import type { Route } from "../lib/lib";
import { NAV, PHONE_TABS, isOn, segmentOfRoute } from "../lib/nav";
import { t } from "../lib/i18n";

const TABS = PHONE_TABS.map((id) => ({ id, href: "#" + NAV[id].route, label: NAV[id].short ?? NAV[id].label, Icon: NAV[id].Icon }));

export function MobileTabs({ route, waiting, onMore }: { route: Route; waiting: number; onMore: () => void }) {
  return (
    <nav
      aria-label={t("Sections")}
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+8px)] z-30 flex items-center justify-between rounded-full border border-line bg-card/95 p-1.5 shadow-[0_14px_30px_-12px_rgb(37_36_59/0.3)] backdrop-blur-md"
    >
      {TABS.map(({ id, href, label, Icon }) => {
        const on = isOn(id, segmentOfRoute(route));
        return (
          <a
            key={id}
            href={href}
            aria-label={label}
            aria-current={on ? "page" : undefined}
            className={`relative flex h-11 items-center justify-center gap-1.5 rounded-full ${on ? "bg-ink px-4 text-bg" : "w-12 text-soft active:bg-raise"}`}
          >
            <Icon size={on ? 18 : 22} strokeWidth={2} />
            {on && <span className="text-[14px] leading-[18px] font-bold">{label}</span>}
            {id === "chats" && waiting > 0 && (
              <span className="absolute top-0.5 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#b7791f] px-1 text-[10px] leading-4 font-bold text-white">
                {waiting}
              </span>
            )}
          </a>
        );
      })}
      <button type="button" aria-label={t("More: bots, team, rooms, tasks, workspaces, settings")} onClick={onMore} className="flex h-11 w-12 items-center justify-center rounded-full text-soft active:bg-raise">
        <Menu size={22} strokeWidth={2} />
      </button>
    </nav>
  );
}
