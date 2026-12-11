// The plugin library on a page of its own (#/plugins, also in Settings): for the command palette and a link to send.
import { PluginList } from "../settings/Plugins";
import { t } from "../lib/i18n";

export function PluginsPage() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[820px] px-5 pt-10 pb-24 sm:px-8 sm:pt-12">
        <h2 className="page-title text-[30px] leading-[1.1] font-bold tracking-[-0.03em] sm:text-[36px]">{t("Plugins")}</h2>
        <p className="mt-2 text-soft">{t("Extra pieces purrbot runs beside itself, each in its own process. Off means not running at all.")}</p>
        <div className="@container mt-6 rounded-xl border border-line px-5">
          <PluginList />
        </div>
        <p className="mt-4 text-[12.5px] text-faint">
          {t("Also in")} <a href="#/settings" className="hit underline-offset-2 hover:underline">{t("Settings")}</a>{t(", and in a terminal:")} <span className="font-mono">purrbot plugins</span>
        </p>
      </div>
    </div>
  );
}
