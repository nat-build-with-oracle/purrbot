// Team, Rooms and Tasks belong to a workspace with bots. The menu lists them in every look (nav.ts), so on This computer
// the page says what they are and lists the workspaces you have right here: one click opens one and stays on this page.
// Before, all three pages ended in the same "Open Workspaces" button, a detour for something one click could do
// (2026-12-07).
import { useWorkspace } from "./context";
import { t } from "../lib/i18n";

export function NeedsWorkspace({ title, what }: { title: string; what: string }) {
  const { list, switchTo } = useWorkspace();
  const teams = list.filter((w) => w.kind !== "local");
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-8">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-3 text-center">
        <h2 className="text-[20px] leading-7 font-semibold text-ink">{title}</h2>
        <p className="text-[14px] leading-5 text-soft">
          {what} {teams.length ? t("Open one of your workspaces:") : t("This computer has none yet: make one, or import a team file or charter.")}
        </p>
        {teams.length > 0 && (
          <ul className="mt-1 flex w-full flex-col gap-1.5 text-left">
            {teams.slice(0, 8).map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  onClick={() => switchTo(w.id, { stay: true })}
                  className="group flex w-full items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-left hover:border-[color-mix(in_oklab,var(--ink)_35%,var(--line))] hover:bg-side"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raise text-[13px] font-bold tabular">{w.bots ?? 0}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{w.name}</span>
                  <span className="shrink-0 text-[12.5px] text-soft group-hover:text-ink">{t("Open →")}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <a
          href="#/workspaces"
          className={
            teams.length
              ? "hit mt-1 text-[13px] font-medium text-soft hover:text-ink hover:underline"
              : "mt-1 rounded-full bg-ink px-4 py-2 text-[14px] leading-5 font-semibold text-bg hover:opacity-90"
          }
        >
          {teams.length > 8 ? t("All @n workspaces", { "@n": teams.length }) : teams.length ? t("Manage workspaces") : t("Open Workspaces")}
        </a>
      </div>
    </div>
  );
}
