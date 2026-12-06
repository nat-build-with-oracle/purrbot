// Kept apart from Awaken.tsx so the button does not pull Three.js into the main bundle.
import { Sparkle } from "lucide-react";
import { LOOK, NEW_FRAME } from "./look";

// The button that starts it: gold, breathing, with a sheen that runs across it. The newer looks (Paper bot page)
// draw it quieter: an outlined button with a ✦ in the Claude look, a lilac pill in Purple.
export function AwakenButton({ disabled, onClick, label = "Awaken" }: { disabled?: boolean; onClick: () => void; label?: string }) {
  if (NEW_FRAME)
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
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group relative shrink-0 overflow-hidden rounded-full bg-[linear-gradient(135deg,#ffe27a,#f5a524_55%,#e8722b)] px-4 py-2 text-[13.5px] font-semibold whitespace-nowrap text-[#3a2004] shadow-[0_6px_20px_-8px_rgb(245_165_36/0.8)] transition-transform hover:scale-[1.03] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-none disabled:bg-raise disabled:text-faint disabled:shadow-none"
    >
      <span className="relative z-10 flex items-center gap-1.5">✦ {label}</span>
      {!disabled && <span className="absolute inset-y-0 left-0 w-1/3 bg-white/45 blur-md [animation:aw-sheen_2.4s_ease-in-out_infinite]" />}
    </button>
  );
}
