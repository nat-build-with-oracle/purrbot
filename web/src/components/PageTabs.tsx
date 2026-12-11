// The tabs over a page that groups several (nav.ts GROUPS, Nat 2026-12-11: 11 sidebar rows became 5): Live = Board,
// Office, Team; Workspaces = Workspaces, Rooms, Tasks; Settings = Settings, Your data, Plugins, Proof, Pair a phone.
// Each tab is the page's own address, so old links and bookmarks still open the same page.
import { NAV, groupOf, tabSegment } from "../lib/nav";
import { t } from "../lib/i18n";

export function PageTabs({ segment }: { segment: string }) {
  const g = groupOf(segment);
  if (!g) return null;
  return (
    <nav aria-label={t("Views of @page", { "@page": NAV[g.of].label })} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-6 [scrollbar-width:none] max-sm:px-3">
      {g.tabs.map((x) => {
        const on = tabSegment(x.id) === segment;
        return (
          <a
            key={x.id}
            href={`#${NAV[x.id].route}`}
            aria-current={on ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[14px] leading-[18px] ${on ? "border-ginger font-medium text-ink" : "border-transparent text-mute hover:text-ink"}`}
          >
            {x.label}
          </a>
        );
      })}
    </nav>
  );
}
