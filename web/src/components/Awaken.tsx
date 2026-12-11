// Awaken: a full-screen scene for a bot's birth, like a hero crossing into the world in a game cutscene.
//   0.0s  warp: the camera is thrown through streaks of light pouring out of a rift in the sky
//   1.3s  the rift hangs open over a sigil circle that draws itself on the ground
//   1.6s  a pillar of light drops from the rift onto the circle
//   2.2s  the bot's body comes through in pieces (its own face, cut 8x8) that spiral down and lock together
//   3.9s  the body charges: lightning, the circle burns brighter, the camera shakes
//   4.5s  burst: white flash, shockwaves along the ground, sparks; the rift closes; the bot stands whole
//         inside a rising aura, embers drifting up, and its name is written under it
// Three.js with bloom. Click or Enter continues once the bot exists; Esc skips at any time.
// The parts live in ./awaken/: the timeline, the score, the face texture, the scene's world, bodies and run, and the
// terminal and question boxes over it. This file keeps the component and every name other files import from here.
import { useEffect, useRef, useState } from "react";
import { AwakenAsk } from "../awaken/AwakenAsk";
import { type AwakenLine, AwakenTerminal } from "../awaken/AwakenTerminal";
import { runAwakenScene } from "../awaken/runScene";
import { type Score, randomLoopKey } from "../awaken/score";
import { t } from "../lib/i18n";

export { randomLoopKey, scoreWav } from "../awaken/score";
export type { AwakenLine } from "../awaken/AwakenTerminal";

export function AwakenScene({
  name,
  title,
  folder,
  icon,
  canFinish,
  onFinish,
  onSkip,
  at,
  log,
  awake = true,
  progress,
  ask,
  bodies,
}: {
  name: string;
  title?: string;
  folder: string;
  icon?: string;
  canFinish: boolean; // the bot exists on disk (the create request came back)
  onFinish: () => void;
  onSkip: () => void;
  at?: number; // freeze the scene at this second (for screenshots of a frame)
  log?: AwakenLine[]; // the real Claude Code run, when there is one
  awake?: boolean; // that run has finished
  progress?: number; // 0..1 of the real run; when given, the assembly follows it and the burst waits for awake
  ask?: { text: string; choices?: string[]; onAnswer: (answer: string | null) => void }; // the bot's questions to its human (choices = quick select)
  bodies?: { icon?: string; folder: string }[]; // Awaken all: one body per bot, on a ring around the beam (Nat: "5 bots should 5 circle")
}) {
  const bodiesKey = (bodies ?? []).map((b) => `${b.folder}|${b.icon ?? ""}`).join(",");
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<"run" | "title" | "ready">("run");
  const flashEl = useRef<HTMLDivElement>(null);
  const shadeEl = useRef<HTMLDivElement>(null);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const skip = useRef(onSkip);
  skip.current = onSkip;
  const dragged = useRef(false); // a drag that spun the ring is not a click that finishes the scene
  const prog = useRef(progress);
  prog.current = progress;
  const doneRef = useRef(awake);
  doneRef.current = awake;
  const ok = useRef(canFinish);
  ok.current = canFinish;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  // the waiting loop's key: random at the start, the person watching can move it
  const [loopKey, setLoopKey] = useState(randomLoopKey);
  const keyRef = useRef(loopKey);
  const scoreRef = useRef<Score | null>(null);
  const moveKey = (d: number) =>
    setLoopKey((k) => {
      const n = Math.max(-6, Math.min(6, k + d));
      keyRef.current = n;
      scoreRef.current?.setKey(n);
      return n;
    });

  // the three.js scene: built, animated and disposed by runAwakenScene (one owner for all its state)
  useEffect(
    () => runAwakenScene({ el: host.current!, folder, icon, at, bodies, prog, doneRef, keyRef, scoreRef, dragged, stageRef, setStage, flashEl, shadeEl }),
    [folder, icon, at, bodiesKey],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip.current();
      else if ((e.key === "Enter" || e.key === " ") && stageRef.current === "ready" && ok.current) finish.current();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const ready = stage === "ready" && canFinish;
  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#05040a] ${ready ? "cursor-pointer" : ""}`}
      onClick={() => (dragged.current ? (dragged.current = false) : ready && onFinish())}
      role="dialog"
      aria-label={t("Awakening @name", { "@name": name })}
    >
      <div ref={host} className="absolute inset-0" />
      <div ref={shadeEl} className="pointer-events-none absolute inset-x-0 bottom-0 h-[42vh] bg-[linear-gradient(to_top,rgb(5_4_10/0.85),transparent)]" style={{ opacity: 0 }} />
      {log && <AwakenTerminal lines={log} folder={folder} done={awake} />}
      {ask && <AwakenAsk key={ask.text} name={name} icon={icon} folder={folder} text={ask.text} choices={ask.choices} onAnswer={ask.onAnswer} />}
      <div ref={flashEl} className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: 0 }} />
      {stage !== "run" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[13vh] flex flex-col items-center text-center text-[#fff6dc]">
          <p className="animate-[aw-fade_600ms_ease-out_both] text-[13px] font-semibold tracking-[0.5em] text-[#ffcf4a] uppercase">{awake ? t("Awakened") : t("Awakening…")}</p>
          <h2 className="mt-3 animate-[aw-title_900ms_cubic-bezier(.2,.8,.2,1)_both] text-[clamp(40px,7vw,88px)] leading-none font-bold drop-shadow-[0_0_24px_rgb(255_207_74/0.6)]">
            {name}
          </h2>
          {title && <p className="mt-4 animate-[aw-fade_900ms_300ms_ease-out_both] text-[17px] text-[#f3e3b5]/85">{title}</p>}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-6 flex justify-center gap-3 text-[12.5px] text-white/55">
        {ready ? (
          <span className="animate-[aw-fade_500ms_ease-out_both] rounded-full border border-white/20 px-4 py-1.5 text-white/85">{t("Click or press Enter to meet @name", { "@name": name })}</span>
        ) : stage === "ready" ? (
          <span>{awake ? t("Writing the bot's folder…") : t("Claude Code is still setting the bot up…")}</span>
        ) : null}
        {stage === "run" && at === undefined && progress !== undefined && (
          <span className="flex items-center rounded-full border border-white/15" onClick={(e) => e.stopPropagation()} title={t("The waiting music's key: move it if several bots are awakening at once")}>
            <button type="button" onClick={() => moveKey(-1)} className="rounded-l-full px-2.5 py-1.5 hover:bg-white/10 hover:text-white" aria-label={t("Key down")}>−</button>
            <span className="min-w-[64px] text-center font-mono">{t("♪ key")} {loopKey > 0 ? `+${loopKey}` : loopKey}</span>
            <button type="button" onClick={() => moveKey(1)} className="rounded-r-full px-2.5 py-1.5 hover:bg-white/10 hover:text-white" aria-label={t("Key up")}>+</button>
          </span>
        )}
        <button
          type="button"
          onClick={(e) => (e.stopPropagation(), onSkip())}
          className="rounded-full px-3 py-1.5 hover:bg-white/10 hover:text-white"
        >
          {t("Esc to skip")}
        </button>
      </div>
    </div>
  );
}
