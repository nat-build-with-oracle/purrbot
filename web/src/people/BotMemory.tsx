// What a team bot remembers from its chats with everyone (server/sessions/bot-memory.ts): one line per turn, a gist of
// the bot's own answer, never a person's raw words. Admins only (the server refuses users); Clear forgets it all.
import { useEffect, useState } from "react";
import { botMemory, clearBotMemory } from "../lib/people";
import { BotBlock } from "../workspace/siteParts";
import { t } from "../lib/i18n";

type Line = { at: number; login: string; name: string; session: string; gist: string };

export function BotMemoryBlock({ ws, bot }: { ws: string; bot: string }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    setLines(null);
    botMemory(ws, bot).then((l) => setLines(l as Line[])).catch((e: Error) => setErr(e.message));
  }, [ws, bot]);
  const clear = () => {
    if (!confirm(t("Forget everything this bot remembers from its chats?"))) return;
    clearBotMemory(ws, bot).then(() => setLines([])).catch((e: Error) => setErr(e.message));
  };
  if (err) return null;
  const shown = open ? [...(lines ?? [])].reverse() : [...(lines ?? [])].reverse().slice(0, 5);
  return (
    <BotBlock
      title={t("Memory")}
      className="gap-2.5"
      action={
        lines && lines.length > 0 ? (
          <button type="button" onClick={clear} className="text-[13px] leading-4 text-danger hover:underline">
            {t("Clear")}
          </button>
        ) : undefined
      }
    >
      <p className="text-[12.5px] leading-4 text-faint">{t("What it remembers from talks with everyone: a gist of its own answers, never people's words.")}</p>
      {lines === null ? (
        <p className="text-[13px] text-soft">…</p>
      ) : lines.length === 0 ? (
        <p className="text-[13px] text-soft">{t("Nothing yet.")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((l) => (
            <li key={`${l.at}-${l.session}`} className="text-[13px] leading-[18px]">
              <span className="font-medium">{l.name}</span> <span className="text-faint">{new Date(l.at).toLocaleString()}</span>
              <br />
              <span className="text-soft">{l.gist}</span>
            </li>
          ))}
        </ul>
      )}
      {lines && lines.length > 5 && (
        <button type="button" onClick={() => setOpen(!open)} className="self-start text-[13px] text-mute hover:text-ink">
          {open ? t("Show less") : t("Show all @n", { "@n": String(lines.length) })}
        </button>
      )}
    </BotBlock>
  );
}
