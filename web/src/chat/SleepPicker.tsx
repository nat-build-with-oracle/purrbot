// How this session lives between messages (Nat 2026-12-07: "our app should wake and set sleep short adhoc or longrun").
// One picker, three answers: ad hoc (wakes for each message), short (stays warm a few minutes after each answer), long
// run (awake in herdr; purrbot wakes it again after a restart; optionally falls asleep after quiet hours). The server
// keeps the choice (keep.ts), so a phone, the CLI and Discord see the same one.
import { useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { Loader2, Moon, Sun, Timer, TriangleAlert } from "lucide-react";
import { type KeepView, type Sleep, getKeep, setKeepApi } from "../lib/api";
import { t } from "../lib/i18n";
import { Picker } from "../components/ui";

// keyed by string: KeepView.sleep / fallback come from the server as plain strings (adhoc, short, longrun)
const NAME: Record<string, string> = { adhoc: t("Ad hoc"), short: t("Short"), longrun: t("Long run") };

const EVENTS: BusEventType[] = ["agents.changed", "sessions.changed"];

export function SleepPicker({ sessionId, cwd, buttonClass }: { sessionId: string; cwd: string | null; buttonClass?: string }) {
  const [k, setK] = useState<KeepView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shown = useRef(sessionId);
  shown.current = sessionId;
  // again when this session's pane moves or its transcript is written (bus), on focus and a slow safety poll
  useLive(
    EVENTS,
    () => {
      const want = sessionId;
      void getKeep(want, cwd)
        .then((v) => shown.current === want && setK(v))
        .catch(() => {});
    },
    { key: `${sessionId}|${cwd}`, match: (e) => e.type === "agents.changed" || ("ids" in e && e.ids.includes(sessionId)) },
  );
  if (!k) return null;
  const quiet = k.keep?.sleep === "longrun" ? k.keep.quietMin : undefined;
  const value = k.sleep === "longrun" && quiet ? `longrun:${quiet}` : k.sleep;
  const state = k.sleep === "longrun" ? (k.live ? "awake" : (k.keep?.state ?? "waking")) : null;
  const pick = (v: string) => {
    const [sleep, q] = v.split(":") as [Sleep, string | undefined];
    setBusy(sleep === "longrun" ? t("Waking…") : k.live ? t("Closing its pane…") : t("Saving…"));
    setKeepApi(sessionId, { sleep, quietMin: q ? Number(q) : undefined, cwd })
      .then(setK)
      .catch((e) => alert((e as Error).message))
      .finally(() => setBusy(null));
  };
  const icon = busy || state === "waking" ? (
    <Loader2 size={12} className="animate-spin" />
  ) : state === "failed" ? (
    <TriangleAlert size={12} className="text-ginger" />
  ) : k.sleep === "longrun" ? (
    <Sun size={12} />
  ) : k.sleep === "short" ? (
    <Timer size={12} />
  ) : (
    <Moon size={12} />
  );
  // the label is parts joined by " · ": the mode, then for a long run its quiet hours and how it is now
  const label =
    busy ??
    (k.sleep === "longrun"
      ? [NAME.longrun, quiet ? (quiet >= 60 ? t("@n h", { "@n": quiet / 60 }) : t("@n min", { "@n": quiet })) : "", state === "awake" ? t("awake") : state === "failed" ? t("could not wake") : t("waking")].filter(Boolean).join(" · ")
      : k.chosen ? NAME[k.sleep] : k.team?.sleep ? t("@name (team)", { "@name": NAME[k.sleep] }) : t("@name (default)", { "@name": NAME[k.sleep] }));
  const title = [
    k.sleep === "longrun"
      ? k.live
        ? t("Awake in herdr @session @pane. purrbot wakes it again if a restart takes the pane away.", { "@session": k.live.hsession, "@pane": k.live.pane })
        : (k.keep?.note ?? t("Waking in herdr"))
      : k.sleep === "short"
        ? t("Wakes for each message and stays warm a few minutes after it, then sleeps.")
        : t("Wakes for each message and sleeps once it has answered: nothing runs between messages."),
    k.chosen
      ? ""
      : k.team?.sleep
        ? t("Nothing chosen for this session: @member in team @team has sleep: @sleep in its team file.", { "@member": k.team.member, "@team": k.team.name, "@sleep": k.team.sleep })
        : t("Nothing chosen for this session: its folder's / Settings' engine gives @sleep.", { "@sleep": NAME[k.fallback] }),
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Picker
      ariaLabel={t("Sleep: how this session lives between messages")}
      title={title}
      icon={icon}
      label={label}
      value={value}
      onChange={pick}
      width={340}
      buttonClass={buttonClass}
      chevron={false}
      options={[
        { group: t("Wakes for each message"), value: "adhoc", label: NAME.adhoc, note: t("Asleep again once it answers. Nothing runs between messages") },
        { group: t("Wakes for each message"), value: "short", label: NAME.short, note: t("Stays warm 5 min after each answer: follow-ups start in about 2 s") },
        { group: t("Stays awake in herdr"), value: "longrun", label: NAME.longrun, note: t("Until you put it to sleep. Woken again after a restart") },
        { group: t("Stays awake in herdr"), value: "longrun:60", label: t("Long run · 1 h"), note: t("Falls asleep after 1 quiet hour") },
        { group: t("Stays awake in herdr"), value: "longrun:240", label: t("Long run · 4 h"), note: t("Falls asleep after 4 quiet hours") },
      ]}
    />
  );
}
