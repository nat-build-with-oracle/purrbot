// The bot's first questions to its human during the awaken scene, with quick choices and an answer box.
import { useState } from "react";
import { coatFor } from "../components/cat";
import { t } from "../lib/i18n";

// The bot talks first: its greeting and questions, and a box to answer (or let it decide).
export function AwakenAsk({ name, icon, folder, text, choices, onAnswer }: { name: string; icon?: string; folder: string; text: string; choices?: string[]; onAnswer: (a: string | null) => void }) {
  const [answer, setAnswer] = useState("");
  const [sent, setSent] = useState(false);
  const send = (a: string | null) => {
    if (sent) return;
    setSent(true);
    onAnswer(a);
  };
  return (
    <div className="pointer-events-auto absolute top-6 left-6 w-[min(460px,38vw)] animate-[aw-fade_500ms_ease-out_both] rounded-3xl border border-[#ffcf4a]/30 bg-[#120e08]/90 p-5 text-[#fff6dc] shadow-[0_24px_70px_-20px_rgb(255_190_60/0.35)] [transform:translateZ(0)]">
      <div className="flex items-center gap-2.5">
        {icon ? <img src={icon} alt="" className="size-8 rounded-[28%] object-cover" /> : <span className="grid size-8 place-items-center rounded-[28%] text-[15px] font-bold text-[#1c1107]" style={{ background: coatFor(folder) }}>{name.slice(0, 1)}</span>}
        <p className="text-[13px] font-semibold tracking-[0.04em] text-[#ffcf4a]">{name}</p>
        <span className="ml-auto text-[11.5px] text-white/45">{t("asks you")}</span>
      </div>
      <p className="mt-3 max-h-[30vh] overflow-y-auto text-[15px] leading-relaxed whitespace-pre-wrap">{text}</p>
      {choices?.length ? (
        // quick select: one click answers (the first is the default)
        <div className="mt-4 flex flex-wrap gap-2">
          {choices.map((c, i) => (
            <button
              key={c}
              type="button"
              disabled={sent}
              onClick={() => send(c)}
              className={`rounded-full border px-4 py-2 text-[14px] font-semibold transition-colors disabled:opacity-40 ${
                i === 0 ? "border-[#ffcf4a] bg-[#ffcf4a]/15 text-[#ffe9a8] hover:bg-[#ffcf4a]/25" : "border-white/20 text-white/85 hover:border-[#ffcf4a]/60 hover:text-white"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        autoFocus
        value={answer}
        disabled={sent}
        onChange={(e) => setAnswer(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing here never skips or finishes the scene
          if (e.key === "Enter" && !e.shiftKey && answer.trim()) (e.preventDefault(), send(answer.trim()));
        }}
        placeholder={choices?.length ? t("…or type another") : t("Answer here. Enter sends, Shift + Enter for a new line")}
        className={`mt-4 ${choices?.length ? "min-h-[44px]" : "min-h-[86px]"} w-full resize-none rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-[#ffcf4a]/60`}
      />
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" disabled={sent} onClick={() => send(null)} className="rounded-full px-4 py-2 text-[13px] text-white/65 hover:bg-white/10 hover:text-white">
          {t("Decide yourself")}
        </button>
        <button
          type="button"
          disabled={sent || !answer.trim()}
          onClick={() => send(answer.trim())}
          className="rounded-full bg-[linear-gradient(135deg,#ffe27a,#f5a524)] px-5 py-2 text-[13.5px] font-bold text-[#3a2004] disabled:opacity-40"
        >
          {sent ? t("Sent") : t("Answer")}
        </button>
      </div>
    </div>
  );
}
