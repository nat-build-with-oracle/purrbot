// Small pieces of the App frame: Purple's bar crumb, the empty chat, the loading skeleton.
import { t } from "../lib/i18n";
import { BRAND } from "../lib/look";

// b · 06 / 07: the start of Purple's bar crumb, "Bots ›" (Bots in the soft colour, the arrow lighter still)
export function PurpleCrumb() {
  return (
    <>
      <a href="#/" className="font-medium text-soft hover:text-ink hover:underline">
        {t("Bots")}
      </a>
      <span className="px-2.5 font-medium text-[#b9b8cc] dark:text-hint">›</span>
    </>
  );
}

// A session with nothing in it yet (New chat has its folder picker instead, in every look)
export function Empty() {
  return (
    <div className="grid min-h-0 flex-1 place-items-center px-6">
      <div className="max-w-[420px] text-center">
        <img src={BRAND} alt="" width={56} height={56} className="mx-auto shrink-0 rounded-[24%]" />
        <h2 className="mt-4 text-[22px] font-semibold tracking-[-0.01em]">{t("Nothing in this session yet")}</h2>
        <p className="mt-2 text-soft">{t("Send a message to continue it, or open the Terminal view.")}</p>
      </div>
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] flex-1 space-y-5 px-6 pt-8">
      {[70, 92, 60, 85].map((w, i) => (
        <div key={i} className={`h-4 animate-pulse rounded bg-side ${i % 2 ? "" : "ml-auto"}`} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
