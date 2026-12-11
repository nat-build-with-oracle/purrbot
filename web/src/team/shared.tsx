// Types, texts and small marks the Team page's parts share.
import { t } from "../lib/i18n";


export type Live = { git?: boolean; branch?: string | null; worktree?: string | null; ws?: string | null; bot: string; name: string; machine: string; local: boolean; awake: boolean; pane: string | null; status: string | null; session: string | null; herdr: string | null; peer?: string | null; liveSession?: string | null; did?: string;
  // its team file's sleep, and for a long-run member what the keeper did last (keep.ts)
  sleep?: "adhoc" | "short" | "longrun" | null;
  keep?: { state?: "awake" | "waking" | "stopped" | "failed" | "slept"; note?: string; pane?: string; hsession?: string; at?: string } | null;
};
// Team sleep (Nat 2026-12-07, "what if we start with team charter?"): each member's line in the team file says how it
// lives between messages. Long run = kept running in herdr and woken again after restarts; short = a warm pool;
// ad hoc = started for each message.
export const SLEEP_WORD = { adhoc: t("ad hoc"), short: t("short"), longrun: t("long run") } as const;
export function SleepChip({ sleep, keep }: { sleep?: Live["sleep"]; keep?: Live["keep"] }) {
  if (!sleep) return null;
  const st = sleep === "longrun" ? keep?.state : undefined;
  const tone = st === "failed" ? "text-[#c4600e]" : st === "stopped" || st === "slept" ? "text-faint" : "text-soft";
  // the long-run tip is sentences joined by a space
  const tip =
    sleep === "longrun"
      ? [
          t("Long run: kept running in herdr and woken again after a restart."),
          keep?.note ? t("Last: @note", { "@note": keep.note }) : "",
          st === "stopped" || st === "slept" ? t("Put to sleep: stays asleep until Wake or Start team.") : "",
        ]
          .filter(Boolean)
          .join(" ")
      : sleep === "short"
        ? t("Short: runs in the warm pool, stops after a quiet while")
        : t("Ad hoc: starts for each message, nothing kept running");
  return (
    <span title={tip} className={`inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      {SLEEP_WORD[sleep]}{st ? ` · ${st}` : ""}
    </span>
  );
}
// Start team: wake every long-run member, leave ad hoc / short ones to wake per message. Shown only when the team file
// gives a sleep to someone.
export const hasSleep = (bots: { sleep?: string }[]) => bots.some((b) => Boolean(b.sleep));

export type Act = (what: string, path: string) => Promise<void>;
export type ChatTo = (cwd: string, session: string | null, peer?: string | null) => Promise<void>;

export type Prefill = { name: string; body: string; machine: string };

export const HOW = t("Chat works whether a member is awake or asleep. Open keeps it running in herdr for long work; Close puts it back to sleep, so nothing sits in RAM. Worktrees are yours: this page works per session only.");
export const MANUAL = t("Made by hand: no charter repo. A team charter in git (Workspaces → Import → Team charter) gives it one.");
export const NO_SESSION = (
  <>
    {t("No herdr session in this team file: add")} <span className="font-mono">{t("session: <name>")}</span> {t("to it, then Open puts members there.")}
  </>
);


export const repoLabel = (url: string) => url.replace("https://github.com/", "").replace(/\/(tree|blob)\/[^/]+/, " /");

// GitHub's mark as the Purple design draws it (an outline); lucide no longer ships brand icons
export const GithubOutline = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
    <path d="M9 18c-4.51 2-5-2-7-2" />
  </svg>
);

// the Purple lead badge's crown, filled as in the design
export const CrownFill = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path d="M2 18 4 7l5 4 3-7 3 7 5-4 2 11Z" fill="currentColor" />
  </svg>
);
