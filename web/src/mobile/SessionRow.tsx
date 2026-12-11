// One session as a row on the phone screens (Today, Chats, the Live sheet): the bot's cat, who and how long ago,
// the title, and an optional action on the right. A session that asks you sits on an amber wash.
import type { ReactNode } from "react";
import type { SessionInfo } from "../lib/api";
import { BotAvatar } from "../components/identity";
import { botKeyOf } from "../lib/bots";
import { titleOf } from "../lib/lib";
import { ago } from "../lib/util";
import { TONE, type Tone } from "./tone";
import { t } from "../lib/i18n";

export function SessionRow({ s, tone, action, size = 42, plain = false }: { s: SessionInfo; tone: Tone; action?: ReactNode; size?: number; plain?: boolean }) {
  const colors = TONE[tone];
  const who = botKeyOf(s.cwd ?? "").name;
  const state = tone === "waiting" ? ` · ${t("asks you")}` : tone === "working" ? ` · ${t("working")}` : "";
  return (
    <a
      href={`#/s/${s.sessionId}`}
      className={`flex items-center gap-3 rounded-[18px] p-2.5 transition-colors ${tone === "waiting" && !plain ? colors.row : "hover:bg-raise active:bg-raise"}`}
    >
      <BotAvatar of={s.cwd ?? ""} size={size} live={tone === "working"} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`flex items-baseline justify-between gap-2 font-mono text-[12px] leading-4 ${tone === "idle" ? "text-soft" : colors.text}`}>
          <span className="truncate">
            {who}
            {state}
          </span>
          <span className="shrink-0 text-faint">{ago(s.lastModified)}</span>
        </span>
        <span className="line-clamp-2 text-[15px] leading-5 font-semibold text-ink">{titleOf(s)}</span>
      </span>
      {action}
    </a>
  );
}
