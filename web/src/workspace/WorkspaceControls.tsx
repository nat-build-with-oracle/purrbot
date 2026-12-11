// Workspaces page controls: New workspace, the import kinds, the drawn radio/checkbox, and Reset purrbot.
import { useMenu } from "../components/ContextMenu";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { shortPath } from "../lib/util";
import { NEW_FRAME } from "../lib/look";
import { useWorkspace } from "./context";
import { PURPLE, SITE_MAIN } from "./siteParts";
import { t } from "../lib/i18n";

// Workspaces page: switch, import a team (team file or team charter), delete.
// A workspace made by hand: a name, then bots added from this computer (right-click an oracle) or with New bot.
export function NewWorkspaceButton() {
  const { switchTo } = useWorkspace();
  const menu = useMenu();
  return (
    <button
      type="button"
      onClick={async () => {
        const name = await menu.ask(t("New workspace"), "");
        if (!name) return;
        const r = await fetch("/api/workspaces/new", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
        const w = await r.json();
        if (!r.ok) return alert(w.error ?? t("HTTP @status", { "@status": r.status }));
        switchTo(w.id);
      }}
      className={NEW_FRAME ? SITE_MAIN : "mt-2 flex shrink-0 items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover"}
    >
      <Plus size={!NEW_FRAME ? 16 : PURPLE ? 15 : 14} strokeWidth={!NEW_FRAME ? 2.4 : PURPLE ? 2.6 : 2.1} /> {t("New workspace")}
    </button>
  );
}

// The three kinds of import, with a short note; the full
// description is the tooltip
export const IMPORT_KINDS = [
  {
    type: "openbot",
    name: t("OpenBot import"),
    short: t("a .zip or openbot-import.json"),
    full: t("the file we made for OpenBot: agents with instructions, channels with a lead"),
  },
  { type: "fleet", name: t("Team file"), short: t("a fleet YAML file"), full: t("bots with soul, model and folder in one YAML file") },
  {
    type: "charter",
    name: t("Team charter repo"),
    short: t("a folder with a team charter in it"),
    full: t("a repo with teams/<team>.yaml and oracles/<name>/config.yaml; each bot runs in its real body"),
  },
] as const;

// A radio or a checkbox drawn the way the newer looks draw them. The real input sits just before it (peer, sr-only),
// so the keyboard and screen readers still use it, and its focus ring shows here.
export function Tick({ kind, on }: { kind: "radio" | "check"; on: boolean }) {
  const focus = "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ginger";
  if (kind === "radio")
    return PURPLE ? (
      <span aria-hidden className={`mt-px size-4 shrink-0 rounded-full ${on ? "border-[5px] border-ginger" : "border-[1.5px] border-[#9a9bad] dark:border-hint"} ${focus}`} />
    ) : (
      <span aria-hidden className={`grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] ${on ? "border-ink" : "border-hint"} ${focus}`}>
        {on && <span className="size-[7px] rounded-full bg-ink" />}
      </span>
    );
  return PURPLE ? (
    <span aria-hidden className={`grid size-4 shrink-0 place-items-center rounded-[5px] ${on ? "bg-ginger-fill text-ginger-ink" : "border-[1.5px] border-[#9a9bad] dark:border-hint"} ${focus}`}>
      {on && <Check size={11} strokeWidth={3.2} />}
    </span>
  ) : (
    <span aria-hidden className={`grid size-4 shrink-0 place-items-center rounded-[4px] ${on ? "bg-ink text-bg" : "border-[1.5px] border-hint"} ${focus}`}>
      {on && <Check size={12} strokeWidth={2.6} />}
    </span>
  );
}

// Start over: purrbot's own files move to a backup folder; Claude Code sessions and repos stay as they are.
export function ResetPanel({ onDone }: { onDone: () => void }) {
  const [what, setWhat] = useState({ workspaces: true, prefs: true, uploads: false });
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = async () => {
    const r = await fetch("/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(what) }).then((x) => x.json());
    setResult(r.backup ? t("Moved @what to @where", { "@what": r.moved.join(", "), "@where": shortPath(r.backup) }) : t("Nothing to reset."));
    setSure(false);
    onDone();
  };

  // where each thing lives is in the tooltip
  const box = (k: keyof typeof what, label: string, note: string, mono: boolean) => (
    <label key={k} title={note} className="flex cursor-pointer items-center gap-2.5">
      <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} className="peer sr-only" />
      <Tick kind="check" on={what[k]} />
      <span className="text-[14px] leading-[18px]">{label}</span>
    </label>
  );
  const boxes = [
    box("workspaces", t("Imported workspaces"), "~/.config/purrbot/workspaces", true),
    box("prefs", t("Settings"), t("pins, tokens, models, arguments and icons kept on this computer"), false),
    box("uploads", t("Attached files"), "~/.cache/purrbot/uploads", true),
  ];
  const buttons = sure ? (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        onClick={() => setSure(false)}
        className={PURPLE ? "rounded-[22px] px-3 py-[7px] text-[13px] leading-4 font-semibold text-soft hover:bg-select" : "flex h-[34px] items-center rounded-[9px] px-3 text-[14px] leading-[18px] text-mute hover:bg-raise hover:text-ink"}
      >
        {t("Cancel")}
      </button>
      <button
        type="button"
        onClick={run}
        className={
          PURPLE
            ? "rounded-[22px] bg-danger px-3.5 py-[7px] text-[13px] leading-4 font-bold text-ginger-ink hover:opacity-90"
            : "flex h-[34px] items-center rounded-[9px] bg-danger px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:opacity-90"
        }
      >
        {t("Yes, reset")}
      </button>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setSure(true)}
      disabled={!Object.values(what).some(Boolean)}
      className={
        PURPLE
          ? "shrink-0 rounded-[22px] border border-[#dcddeb] px-3.5 py-[7px] text-[13px] leading-4 font-bold text-danger hover:bg-select disabled:opacity-50 dark:border-line"
          : "flex h-[34px] shrink-0 items-center rounded-[9px] border border-danger/20 px-3.5 text-[14px] leading-[18px] font-medium text-danger hover:bg-danger/10 disabled:opacity-35"
      }
    >
      {t("Reset…")}
    </button>
  );
  const done = result && <p className="text-[12.5px] leading-[18px] text-soft">{result}</p>;
  return (
    <section className="flex min-w-0 flex-[1_1_346px] flex-col gap-3.5 rounded-[14px] border border-raise px-5 py-[18px]">
      <div className="flex flex-col gap-[3px]">
        <h3 className="text-[15px] leading-5 font-semibold">{t("Reset purrbot")}</h3>
        <p className="text-[13px] leading-[17px] text-mute">{t("Start fresh on this machine.")}</p>
      </div>
      <div className="flex flex-col gap-[11px]">{boxes}</div>
      <p className="text-[13px] leading-[19px] text-mute">{t("Files move to a backups folder. Nothing is deleted. Claude Code sessions, bot folders and repos are not touched.")}</p>
      {done}
      <div className="mt-auto flex justify-end">{buttons}</div>
    </section>
  );
}
