// One live agent on the Live board: its bot, state, folder, branch and pane, and a way into its chat or terminal.
import { BotAvatar, useIdentity } from "../identity";
import { shortPath } from "../util";
import { go } from "../lib";
import { LOOK } from "../look";
import { botKeyOf } from "../bots";
import { Pill } from "../Home";
import { cmdOf, toneOf, stateWord, WORD, WORD_DOT, SERIF, topicOf, type Live } from "./model";

export function LiveCard({ c, note, onPane, onCopy }: { c: Live; note: string; onPane: () => void; onCopy: () => void }) {
  const { s, w, a, bot } = c;
  const P = LOOK === "purple";
  const of = bot?.cwd ?? a.cwd;
  const id = useIdentity(of);
  const name = bot?.name ?? id?.name ?? botKeyOf(a.cwd).name;
  const tone = toneOf(a.status);
  const folder = a.cwd.split("/").filter(Boolean).pop() ?? "";
  const topic = topicOf(a.title);
  const said = topic && ![name, folder].some((x) => x.toLowerCase() === topic.toLowerCase()) ? topic : "";
  const local = !s.via;
  const nameEl = bot ? (
    <button type="button" title="Open this bot" onClick={() => go(`/wbot/${bot.id}`)} className="min-w-0 truncate text-left hover:underline">
      {name}
    </button>
  ) : (
    <span className="min-w-0 truncate">{name}</span>
  );
  // the pane: one click raises it in WezTerm on this machine; a remote one gives its herdr command instead
  const pane = local ? (
    <button type="button" title="Open this pane in WezTerm" onClick={onPane} className="min-w-0 truncate text-left hover:text-ink hover:underline">
      {note || `pane ${a.pane}`}
    </button>
  ) : (
    <span className="min-w-0 truncate">pane {a.pane}</span>
  );
  const action =
    local && a.sessionId ? (
      <a
        href={`#/s/${a.sessionId}`}
        className={`shrink-0 text-[13px] leading-4 hover:underline ${
          P ? (tone === "need" ? "font-bold text-[#965010] dark:text-[#f0b35a]" : "font-bold text-ginger") : tone === "need" ? "font-medium text-[#b7791f] dark:text-[#f0b35a]" : "text-soft dark:text-[#d6d6d6]"
        }`}
      >
        {tone === "need" ? "Answer →" : "Open chat →"}
      </a>
    ) : !local ? (
      <button type="button" title={cmdOf(s)} onClick={onCopy} className={`shrink-0 text-[13px] leading-4 hover:underline ${P ? "font-bold text-ginger" : "text-soft hover:text-ink"}`}>
        {note || "Copy command"}
      </button>
    ) : null;

  if (P)
    return (
      <div className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-line bg-card px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <BotAvatar of={of} size={30} />
          <div className="flex min-w-0 grow flex-col">
            <p className="flex min-w-0 text-[15px] leading-[19px] font-semibold">{nameEl}</p>
            <p className="truncate font-mono text-[11px] leading-[15px] text-soft">
              {s.machine} · {w.label}
            </p>
          </div>
          <span className="shrink-0">
            <Pill tone={tone} label={stateWord(a.status)} />
          </span>
        </div>
        <div className="flex flex-col rounded-[10px] bg-[#f8f7fd] px-2.5 py-2 font-mono text-[11.5px] leading-[17px] text-soft dark:bg-raise">
          <p title={a.cwd} className="truncate">
            <span className="text-hint">dir </span>
            {shortPath(a.cwd)}
          </p>
          {w.branch && (
            <p className="truncate">
              <span className="text-hint">git </span>
              {w.branch}
            </p>
          )}
          {said && <p className="truncate font-bold text-ink">{said}</p>}
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 text-[12px] leading-4 text-faint">
          {pane}
          {action}
        </div>
      </div>
    );

  return (
    <div className={`flex min-w-0 flex-col gap-2.5 rounded-[14px] border bg-card px-4 py-3.5 ${tone === "need" ? "border-[#b7791f]/30 dark:border-[#f0b35a]/15" : "border-raise"}`}>
      <div className="flex items-center gap-2.5">
        <BotAvatar of={of} size={22} />
        <p className="flex min-w-0 text-[14.5px] leading-[18px] font-medium">{nameEl}</p>
        <span className="grow" />
        <span className={`flex shrink-0 items-center gap-[5px] text-[12.5px] leading-4 ${WORD[tone]}`}>
          <span className={`size-1.5 rounded-[3px] ${WORD_DOT[tone]}`} />
          {stateWord(a.status)}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-[3px] font-mono text-[11.5px] leading-4">
        <p title={a.cwd} className="truncate text-mute">
          {shortPath(a.cwd)}
        </p>
        <p className="truncate text-faint">
          {s.name} › {w.label}
          {w.branch ? ` · ${w.branch}` : ""}
        </p>
      </div>
      {said && (
        <p className="line-clamp-2 text-[15px] leading-[22px]" style={SERIF}>
          {said}
        </p>
      )}
      <div className="mt-auto flex items-center gap-3 text-[12.5px] leading-4 text-faint">
        {pane}
        <span className="grow" />
        {action}
      </div>
    </div>
  );
}
