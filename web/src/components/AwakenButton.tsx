// Kept apart from Awaken.tsx so the button does not pull Three.js into the main bundle.
import { Sparkle } from "lucide-react";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

// The button that starts it: gold, breathing, with a sheen that runs across it. The newer looks (Paper bot page)
// draw it quieter: an outlined button with a ✦ in the Claude look, a lilac pill in Purple.
export function AwakenButton({ disabled, onClick, label = t("Awaken") }: { disabled?: boolean; onClick: () => void; label?: string }) {
  return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={
          LOOK === "purple"
            ? "flex shrink-0 items-center gap-2 rounded-[22px] bg-select px-4 py-[9px] text-[13px] leading-4 font-bold whitespace-nowrap text-ginger hover:bg-ginger/15 disabled:opacity-50"
            : "flex h-8 shrink-0 items-center gap-2 rounded-lg border border-select px-[13px] text-[13.5px] leading-4 font-medium whitespace-nowrap hover:bg-raise disabled:opacity-35"
        }
      >
        {LOOK === "purple" ? <Sparkle size={15} fill="currentColor" strokeWidth={0} /> : <span className={LOOK === "claude" ? "text-ginger" : ""}>✦</span>}
        {label}
      </button>
    );
}
