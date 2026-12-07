// How this session lives between messages (Nat 2026-12-07: "our app should wake and set sleep short adhoc or longrun").
// One picker, three answers: ad hoc (wakes for each message), short (stays warm a few minutes after each answer), long
// run (awake in herdr; purrbot wakes it again after a restart; optionally falls asleep after quiet hours). The server
// keeps the choice (keep.ts), so a phone, the CLI and Discord see the same one.
import { useEffect, useState } from "react";
import { Loader2, Moon, Sun, Timer, TriangleAlert } from "lucide-react";
import { type KeepView, type Sleep, getKeep, setKeepApi } from "../api";
import { Picker } from "../ui";

const NAME: Record<Sleep, string> = { adhoc: "Ad hoc", short: "Short", longrun: "Long run" };

export function SleepPicker({ sessionId, cwd, buttonClass }: { sessionId: string; cwd: string | null; buttonClass?: string }) {
  const [k, setK] = useState<KeepView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = () =>
      getKeep(sessionId, cwd)
        .then((v) => !stop && setK(v))
        .catch(() => {});
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [sessionId, cwd]);
  if (!k) return null;
  const quiet = k.keep?.sleep === "longrun" ? k.keep.quietMin : undefined;
  const value = k.sleep === "longrun" && quiet ? `longrun:${quiet}` : k.sleep;
  const state = k.sleep === "longrun" ? (k.live ? "awake" : (k.keep?.state ?? "waking")) : null;
  const pick = (v: string) => {
    const [sleep, q] = v.split(":") as [Sleep, string | undefined];
    setBusy(sleep === "longrun" ? "Waking…" : k.live ? "Closing its pane…" : "Saving…");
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
  const label =
    busy ??
    (k.sleep === "longrun"
      ? `Long run${quiet ? ` · ${quiet >= 60 ? `${quiet / 60} h` : `${quiet} min`}` : ""}${state === "awake" ? " · awake" : state === "failed" ? " · could not wake" : " · waking"}`
      : `${NAME[k.sleep]}${k.chosen ? "" : k.team?.sleep ? " (team)" : " (default)"}`);
  const title = [
    k.sleep === "longrun"
      ? k.live
        ? `Awake in herdr ${k.live.hsession} ${k.live.pane}. purrbot wakes it again if a restart takes the pane away.`
        : (k.keep?.note ?? "Waking in herdr")
      : k.sleep === "short"
        ? "Wakes for each message and stays warm a few minutes after it, then sleeps."
        : "Wakes for each message and sleeps once it has answered: nothing runs between messages.",
    k.chosen
      ? ""
      : k.team?.sleep
        ? `Nothing chosen for this session: ${k.team.member} in team ${k.team.name} has sleep: ${k.team.sleep} in its team file.`
        : `Nothing chosen for this session: its folder's / Settings' engine gives ${NAME[k.fallback]}.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Picker
      ariaLabel="Sleep: how this session lives between messages"
      title={title}
      icon={icon}
      label={label}
      value={value}
      onChange={pick}
      width={340}
      buttonClass={buttonClass}
      chevron={false}
      options={[
        { group: "Wakes for each message", value: "adhoc", label: "Ad hoc", note: "Asleep again once it answers. Nothing runs between messages" },
        { group: "Wakes for each message", value: "short", label: "Short", note: "Stays warm 5 min after each answer: follow-ups start in about 2 s" },
        { group: "Stays awake in herdr", value: "longrun", label: "Long run", note: "Until you put it to sleep. Woken again after a restart" },
        { group: "Stays awake in herdr", value: "longrun:60", label: "Long run · 1 h", note: "Falls asleep after 1 quiet hour" },
        { group: "Stays awake in herdr", value: "longrun:240", label: "Long run · 4 h", note: "Falls asleep after 4 quiet hours" },
      ]}
    />
  );
}
