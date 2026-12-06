// Workspaces page controls: New workspace, the import kinds, the drawn radio/checkbox, and Reset purrbot.
import { useMenu } from "../ContextMenu";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { shortPath } from "../util";
import { NEW_FRAME } from "../look";
import { useWorkspace } from "./context";
import { PURPLE, SITE_MAIN } from "./siteParts";

// Workspaces page: switch, import a team (team file or team charter), delete.
// A workspace made by hand: a name, then bots added from this computer (right-click an oracle) or with New bot.
export function NewWorkspaceButton() {
  const { switchTo } = useWorkspace();
  const menu = useMenu();
  return (
    <button
      type="button"
      onClick={async () => {
        const name = await menu.ask("New workspace", "");
        if (!name) return;
        const r = await fetch("/api/workspaces/new", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
        const w = await r.json();
        if (!r.ok) return alert(w.error ?? `HTTP ${r.status}`);
        switchTo(w.id);
      }}
      className={NEW_FRAME ? SITE_MAIN : "mt-2 flex shrink-0 items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover"}
    >
      <Plus size={!NEW_FRAME ? 16 : PURPLE ? 15 : 14} strokeWidth={!NEW_FRAME ? 2.4 : PURPLE ? 2.6 : 2.1} /> New workspace
    </button>
  );
}

// The three kinds of import, in each look's words (the Claude look's short note, Purple's longer one); the full
// description is the tooltip
export const IMPORT_KINDS = [
  {
    type: "openbot",
    name: "OpenBot import",
    ext: "(.zip or openbot-import.json)",
    short: "a .zip or openbot-import.json",
    note: "agents with instructions, channels with a lead",
    full: "the file we made for OpenBot: agents with instructions, channels with a lead",
  },
  { type: "fleet", name: "Team file", ext: "(fleet YAML)", short: "a fleet YAML file", note: "bots with soul, model and folder in one file", full: "bots with soul, model and folder in one YAML file" },
  {
    type: "charter",
    name: "Team charter repo",
    ext: "",
    short: "a folder with a team charter in it",
    note: "each bot runs in its own folder",
    full: "a repo with teams/<team>.yaml and oracles/<name>/config.yaml; each bot runs in its real body",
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
    setResult(r.backup ? `Moved ${r.moved.join(", ")} to ${shortPath(r.backup)}` : "Nothing to reset.");
    setSure(false);
    onDone();
  };
  const item = (k: keyof typeof what, label: string, note: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} className="mt-1 accent-[#e8892b]" />
      <span>
        {label}
        <span className="block text-[12px] text-faint">{note}</span>
      </span>
    </label>
  );
  if (NEW_FRAME) {
    // Purple shows where each thing lives beside it; the Claude look keeps that in the tooltip
    const box = (k: keyof typeof what, label: string, note: string, mono: boolean) => (
      <label key={k} title={PURPLE ? undefined : note} className="flex cursor-pointer items-center gap-2.5">
        <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} className="peer sr-only" />
        <Tick kind="check" on={what[k]} />
        {PURPLE ? (
          <>
            <span className="w-[150px] shrink-0 text-[13.5px] leading-[18px] font-semibold">{label}</span>
            <span className={`min-w-0 truncate text-faint ${mono ? "font-mono text-[11px] leading-[15px]" : "text-[12px] leading-[15px]"}`}>{note}</span>
          </>
        ) : (
          <span className="text-[14px] leading-[18px]">{label}</span>
        )}
      </label>
    );
    const boxes = [
      box("workspaces", "Imported workspaces", "~/.config/purrbot/workspaces", true),
      box("prefs", "Settings", PURPLE ? "pins, tokens, models, arguments, icons" : "pins, tokens, models, arguments and icons kept on this computer", false),
      box("uploads", "Attached files", "~/.cache/purrbot/uploads", true),
    ];
    const buttons = sure ? (
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setSure(false)}
          className={PURPLE ? "rounded-[22px] px-3 py-[7px] text-[13px] leading-4 font-semibold text-soft hover:bg-select" : "flex h-[34px] items-center rounded-[9px] px-3 text-[14px] leading-[18px] text-mute hover:bg-raise hover:text-ink"}
        >
          Cancel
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
          Yes, reset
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
        Reset…
      </button>
    );
    const done = result && <p className="text-[12.5px] leading-[18px] text-soft">{result}</p>;
    if (PURPLE)
      return (
        <section className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card px-[18px] py-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-[15px] leading-5 font-bold">Reset purrbot</h3>
            <span className="text-[12px] leading-4 text-faint">nothing is deleted</span>
          </div>
          {boxes}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <p title="Files move to ~/.config/purrbot/backups/. Claude Code sessions, bot folders and repos are not touched." className="min-w-0 text-[12px] leading-4 text-soft">
              Files move to a backup folder. Sessions and repos stay.
            </p>
            {buttons}
          </div>
          {done}
        </section>
      );
    return (
      <section className="flex min-w-0 flex-[1_1_346px] flex-col gap-3.5 rounded-[14px] border border-raise px-5 py-[18px]">
        <div className="flex flex-col gap-[3px]">
          <h3 className="text-[15px] leading-5 font-semibold">Reset purrbot</h3>
          <p className="text-[13px] leading-[17px] text-mute">Start fresh on this machine.</p>
        </div>
        <div className="flex flex-col gap-[11px]">{boxes}</div>
        <p className="text-[13px] leading-[19px] text-mute">Files move to a backups folder. Nothing is deleted. Claude Code sessions, bot folders and repos are not touched.</p>
        {done}
        <div className="mt-auto flex justify-end">{buttons}</div>
      </section>
    );
  }
  return (
    <div className="mt-12">
      <h3 className="text-[18px] font-semibold">Reset purrbot</h3>
      <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
        {item("workspaces", "Imported workspaces", "~/.config/purrbot/workspaces")}
        {item("prefs", "Settings", "pins, tokens, models, arguments and icons kept on this computer")}
        {item("uploads", "Attached files", "~/.cache/purrbot/uploads")}
        <p className="text-[12.5px] text-soft">
          Files move to ~/.config/purrbot/backups/, nothing is deleted. Claude Code sessions, bot folders and repos are not touched.
        </p>
        {sure ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={run} className="rounded-full bg-danger px-4 py-1.5 font-semibold text-white hover:opacity-90">
              Yes, reset
            </button>
            <button type="button" onClick={() => setSure(false)} className="rounded-full px-3 py-1.5 text-soft hover:bg-side">
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} disabled={!Object.values(what).some(Boolean)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
            Reset…
          </button>
        )}
        {result && <p className="text-[13px] text-soft">{result}</p>}
      </div>
    </div>
  );
}
