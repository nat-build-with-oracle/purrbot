// A bottom sheet (Paper M3): slides up over the page, a grabber, a title, Close. Escape or a tap on the scrim closes it.
import { useEffect, type ReactNode } from "react";
import { t } from "../lib/i18n";

export function Sheet({ title, sub, onClose, children }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label={t("Close")} onClick={onClose} className="sheet-scrim absolute inset-0 bg-[rgb(28_27_46/0.38)]" />
      <div className="sheet-panel absolute inset-x-0 bottom-0 flex max-h-[calc(100dvh-max(env(safe-area-inset-top),20px)-44px)] flex-col rounded-t-[30px] bg-card shadow-[0_-10px_40px_-12px_rgb(28_27_46/0.4)] sm:inset-x-auto sm:left-1/2 sm:w-[560px] sm:-translate-x-1/2">
        <div className="mx-auto mt-2 h-[5px] w-[38px] shrink-0 rounded-full bg-line" />
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-3">
          <div className="min-w-0">
            <h2 className="truncate text-[22px] leading-7 font-extrabold tracking-[-0.01em] text-ink">{title}</h2>
            {sub && <div className="truncate font-mono text-[12px] leading-4 text-soft">{sub}</div>}
          </div>
          <button type="button" onClick={onClose} className="shrink-0 rounded-full bg-raise px-3.5 py-2 text-[14px] leading-[18px] font-semibold text-ink">
            {t("Close")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">{children}</div>
      </div>
    </div>
  );
}
