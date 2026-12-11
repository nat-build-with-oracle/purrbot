// A bot's brain card: is its ψ/ searchable by meaning (maw brain), is recall on for chat, rebuild it.
import { BookCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { type BrainStatus, getBrain, setBrain } from "../lib/api";
import { BrainScene } from "./BrainScene";
import { ago } from "../lib/util";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

export function BrainCard({ cwd, name, title, model, workspace }: { cwd: string; name: string; title?: string; model?: string; workspace?: string }) {
  const [st, setSt] = useState<BrainStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scene, setScene] = useState<false | "build" | "view">(false);
  useEffect(() => {
    if (cwd) getBrain(cwd).then(setSt).catch(() => setSt(null));
  }, [cwd]);
  if (!cwd) return null;
  // building opens the full-screen brain scene; it streams the build and shows the real result
  const build = () => {
    setBusy(true);
    setMsg(null);
    setScene("build");
  };
  const toggle = async () => st && setSt(await setBrain(cwd, !st.on));
  const builtAt = st?.builtAt ? Date.parse(st.builtAt) : NaN;
  const overlay = scene && (
    <BrainScene
      name={name}
      cwd={cwd}
      body={{ cwd, name, title, model, workspace }}
      onDone={(s2) => (setSt(s2), setBusy(false), setMsg(t("@n memories · built in @seconds s", { "@n": s2.points ?? 0, "@seconds": s2.seconds ?? "?" })))}
      onClose={() => (setScene(false), setBusy(false), getBrain(cwd).then(setSt).catch(() => {}))}
      view={scene === "view" && st ? st : undefined}
    />
  );
  // The newer looks (Paper bot page): a section of the bot page's right panel in the Claude look (a rule under it, as
  // workspace.tsx BotBlock draws the others), a white card in Purple. Same calls and controls as Classic below; the
  // "maw brain" line is the title's tooltip.
  const P = LOOK === "purple";
  const about =
    st?.here === false
      ? t("This bot's folder is on another machine, so its brain is built there.")
      : !st
        ? "…"
        : st.built
          ? [
              t("@n notes searchable by meaning", { "@n": st.points ?? 0 }),
              t("built @when", { "@when": Number.isNaN(builtAt) ? "" : ago(builtAt) }),
              st.on ? t("recalled before every chat turn") : t("recall off"),
            ].join(" · ")
          : t("Not built yet. Its ψ/ notes become a brain it can recall from.");
  const buildLabel = busy ? t("Building…") : !st?.built ? t("Build brain") : st.pending ? t("Add @n pending", { "@n": st.pending }) : t("Rebuild");
  const here = st?.built && st.here !== false;
  const later = st?.pending
    ? [t("@n pending", { "@n": st.pending }), t("notes written since the last build, not searchable yet"), st.newest ? t("newest @when", { "@when": st.newest }) : ""].filter(Boolean).join(" · ")
    : "";
  const sw = st?.built && (
    <button
      type="button"
      role="switch"
      aria-checked={st.on}
      onClick={toggle}
      title={st.on ? t("Recall on: purrbot looks up what this bot knows before each turn") : t("Recall off")}
      className={`flex shrink-0 items-center rounded-full transition-colors ${P ? "h-[22px] w-10 px-[3px]" : "h-[18px] w-[30px] p-0.5"} ${st.on ? `justify-end ${P ? "bg-ginger" : "bg-[#5fc48a]"}` : "justify-start bg-raise"}`}
    >
      <span className={`rounded-full bg-white shadow-sm ${P ? "size-4" : "size-3.5"}`} />
    </button>
  );
  const footnote = t("maw brain · EmbeddingGemma on this machine · nothing leaves it");
  if (!P)
    return (
      <section className="flex flex-col gap-3 border-b border-line py-[18px] first:pt-0 last:border-b-0">
        {overlay}
        <div className="flex items-center gap-2.5">
          <h3 className="text-[14px] leading-[18px] font-medium" title={footnote}>
            {t("Brain")}
          </h3>
          <span className="flex-1" />
          {st?.built && <span className="text-[12.5px] leading-4 text-mute">{t("Recall")}</span>}
          {sw}
        </div>
        <p className="text-[13.5px] leading-5 text-soft">{about}</p>
        <div className="flex flex-wrap items-center gap-2">
          {here && (
            <button type="button" onClick={() => setScene("view")} className="flex h-[30px] items-center rounded-lg border border-select px-3 text-[13px] leading-4 hover:bg-raise">
              {t("View brain")}
            </button>
          )}
          <button type="button" onClick={build} disabled={busy || st?.here === false} className="flex h-[30px] items-center rounded-lg border border-select px-3 text-[13px] leading-4 hover:bg-raise disabled:opacity-35">
            {buildLabel}
          </button>
          <span className="flex-1" />
          {here &&
            (st?.pending ? (
              <span className="min-w-0 truncate text-[12.5px] leading-4 text-ginger" title={later}>
                {t("@n pending", { "@n": st.pending })}
              </span>
            ) : (
              <span className="text-[12.5px] leading-4 text-[#2f8a4c] dark:text-[#5fc48a]" title={t("every note is in the brain")}>
                {t("Up to date")}
              </span>
            ))}
        </div>
        {msg && <p className="font-mono text-[12px] text-faint">{msg}</p>}
      </section>
    );
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-card px-5 py-[18px]">
      {overlay}
      <div className="flex items-center gap-2.5">
        <BookCheck size={18} className="shrink-0 text-ginger" />
        <h3 className="flex-1 text-[15px] leading-5 font-semibold" title={footnote}>
          {t("Brain")}
        </h3>
        {sw}
      </div>
      <p className="text-[13px] leading-[19px] text-soft">{about}</p>
      {here && (
        <div className="flex items-center gap-2 rounded-[10px] bg-bg px-3 py-2 text-[12.5px] leading-4 font-medium">
          <span className={`size-[7px] shrink-0 rounded-sm ${st?.pending ? "bg-ginger" : "bg-[#198154] dark:bg-[#5fc48a]"}`} />
          <span className="min-w-0 truncate" title={st?.pending ? st.newest : undefined}>
            {st?.pending ? later : t("Up to date · every note is in the brain")}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {here && (
          <button type="button" onClick={() => setScene("view")} className="rounded-[22px] bg-ink px-[15px] py-2 text-[13px] leading-4 font-bold text-bg hover:opacity-85">
            {t("View brain")}
          </button>
        )}
        <button
          type="button"
          onClick={build}
          disabled={busy || st?.here === false}
          className="rounded-[22px] border border-[#dcddeb] bg-card px-3.5 py-[7px] text-[13px] leading-4 font-semibold hover:bg-select disabled:opacity-50 dark:border-line"
        >
          {buildLabel}
        </button>
      </div>
      {msg && <p className="font-mono text-[12px] text-faint">{msg}</p>}
    </section>
  );
}
