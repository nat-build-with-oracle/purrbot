// Kept apart from Awaken.tsx so the button does not pull Three.js into the main bundle.
// The button that starts it: gold, breathing, with a sheen that runs across it.
export function AwakenButton({ disabled, onClick, label = "Awaken" }: { disabled?: boolean; onClick: () => void; label?: string }) {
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
