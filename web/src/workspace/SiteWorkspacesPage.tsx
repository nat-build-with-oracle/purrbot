// The Workspaces page in the newer looks: the list of workspaces, Import a team and Reset, per look.
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { deleteWorkspace, type Workspace, type WorkspaceItem } from "../lib/api";
import { ConfirmButton } from "../components/ui";
import { shortPath } from "../lib/util";
import { BRAND } from "../lib/look";
import { PURPLE } from "./siteParts";
import { NewWorkspaceButton, IMPORT_KINDS, Tick, ResetPanel } from "./WorkspaceControls";
import { t } from "../lib/i18n";

// The type of a charter team in the import form, as /api/teams returns it.
export type TeamChoice = { name: string; members: { machine: string | null }[]; machine?: string; session?: string };

// The Workspaces page in the newer looks (Paper designs). WorkspacesPage owns the state and the calls and hands them in.
export function SiteWorkspacesPage({ id, list, switchTo, reload, type, setType, filePick, path, setPath, name, setName, preview, setPreview, error, busy, teams, team, setTeam, run, took, report, startable }: {
  id: string;
  list: WorkspaceItem[];
  switchTo: (id: string, opts?: { stay?: boolean }) => void;
  reload: () => void;
  type: "fleet" | "charter" | "openbot";
  setType: (t: "fleet" | "charter" | "openbot") => void;
  filePick: React.RefObject<HTMLInputElement | null>;
  path: string;
  setPath: (p: string) => void;
  name: string;
  setName: (n: string) => void;
  preview: Workspace | null;
  setPreview: (w: Workspace | null) => void;
  error: string | null;
  took: (f: File) => Promise<void>;
  report: React.ReactNode;
  startable: boolean;
  busy: boolean;
  teams: TeamChoice[];
  team: string;
  setTeam: (t: string) => void;
  run: (save: boolean, as?: { type: "fleet" | "openbot"; path: string }, start?: boolean) => Promise<void>;
}) {
  const onReset = () => {
    reload();
    switchTo("local");
  };
  // the workspaces: the Claude look lists them as rows of one box, Purple as cards (the one in use is dark)
  const rows = list.map((w) => {
    const current = w.id === id;
    const local = w.kind === "local";
    const sub = local
      ? t("every Claude Code session on this computer")
      : w.source?.type === "manual"
        ? t("@n bots · made in purrbot", { "@n": w.bots ?? "" })
        : t("@n bots · @kind", {
            "@n": w.bots ?? "",
            "@kind": w.source?.type === "charter" ? t("team charter") : w.source?.type === "openbot" ? t("OpenBot import") : t("team file"),
          });
    const where = !local && w.source?.type !== "manual" ? shortPath(w.source?.path) : null;
    const pick = () => !current && switchTo(w.id, { stay: true });
    const row = {
      role: "button",
      tabIndex: 0,
      "aria-pressed": current,
      onClick: pick,
      // only the row itself: Enter on its delete button must not switch too
      onKeyDown: (e: React.KeyboardEvent) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick()),
    } as const;
    const del = local ? (
      <span className="size-4 shrink-0" />
    ) : (
      // one click arms it, the second deletes (see WorkspacesPage)
      <ConfirmButton
        stop
        ariaLabel={t("Delete @name", { "@name": w.name })}
        title={t("Delete this workspace (its sessions stay on disk)")}
        confirm={t("Delete?")}
        onConfirm={async () => {
          await deleteWorkspace(w.id);
          if (current) switchTo("local");
          reload();
        }}
        armedClassName="-my-1 shrink-0 rounded-md bg-danger px-2.5 py-1 text-[12.5px] font-semibold text-white"
        className={`-m-2 grid size-8 shrink-0 place-items-center rounded-md ${
          !PURPLE
            ? "text-faint hover:bg-raise hover:text-danger"
            : current
              ? "text-bg/60 opacity-0 group-hover:opacity-100 hover:bg-bg/12 hover:text-bg focus-visible:opacity-100"
              : "text-faint hover:bg-select hover:text-danger"
        }`}
      >
        <Trash2 size={16} strokeWidth={PURPLE ? 1.8 : 1.3} />
      </ConfirmButton>
    );
    return (
      <div key={w.id} {...row} className={`group flex items-center gap-3.5 border-b border-line px-4 row-y-13 last:border-b-0 ${current ? "bg-raise/60" : "cursor-pointer hover:bg-raise/30"}`}>
        {local ? (
          <img src={BRAND} alt="" className="size-[34px] shrink-0 rounded-[9.5px] object-cover" />
        ) : (
          <span className={`grid size-[34px] shrink-0 place-items-center rounded-[9px] text-[14px] leading-[18px] font-semibold tabular ${current ? "bg-raise" : "bg-code"}`}>{w.bots}</span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <span className="truncate text-[14.5px] leading-[18px] font-medium">{w.name}</span>
          <span className="truncate text-[13px] leading-4 text-mute">
            {sub}
            {where && (
              <>
                {" · "}
                <span className="font-mono text-[12px]">{where}</span>
              </>
            )}
          </span>
        </span>
        {current ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[13px] leading-4 font-medium text-[#2f8a4c] dark:text-[#5fc48a]">
            <Check size={13} strokeWidth={2.2} /> {t("In use")}
          </span>
        ) : (
          <span className="shrink-0 text-[13px] leading-4 text-mute group-hover:text-ink">{t("Switch")}</span>
        )}
        {del}
      </div>
    );
  });

  // Import a team: the same fields and calls as below, drawn per look
  const drop = async (e: React.DragEvent<HTMLInputElement>) => {
    const f = e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    await took(f);
  };
  const field = PURPLE
    ? "min-w-0 rounded-xl border border-[#dcddeb] bg-[#fbfbfe] px-3 py-[9px] text-[13px] leading-4 outline-none placeholder:text-faint focus:border-ginger/50 dark:border-line dark:bg-field"
    : "h-[38px] min-w-0 rounded-[10px] border border-select bg-field px-3 text-[14px] leading-[18px] outline-none placeholder:text-faint focus:border-faint/50";
  const kinds = (
    <div className="flex flex-col gap-2.5">
      {IMPORT_KINDS.map((k) => (
        <label key={k.type} title={k.full} className="flex cursor-pointer items-start gap-2.5">
          <input type="radio" name="import-kind" checked={type === k.type} onChange={() => setType(k.type)} className="peer sr-only" />
          <Tick kind="radio" on={type === k.type} />
          <span className={`flex min-w-0 flex-col ${PURPLE ? "gap-px" : "gap-0.5"}`}>
            <span className={PURPLE ? "text-[14px] leading-[17px] font-semibold" : "text-[14px] leading-4 font-medium"}>
              {k.name}
            </span>
            <span className={PURPLE ? "text-[12px] leading-4 text-faint" : "text-[12.5px] leading-4 text-faint"}>{k.short}</span>
          </span>
        </label>
      ))}
    </div>
  );
  const fileLabel = type === "charter" ? t("Charter repo folder") : t("File: a path, Choose file…, or drop it here");
  const fileRow = (
    <div className="flex items-center gap-2">
      <input
        value={path}
        onChange={(e) => setPath(e.target.value)}
        onDrop={drop}
        aria-label={fileLabel}
        title={type === "charter" ? undefined : t("A path, Choose file…, or drop the file here")}
        placeholder={type === "charter" ? t("Charter repo folder") : t("Path to the file")}
        className={`${field} flex-1 font-mono ${PURPLE ? "text-[12px]" : "text-[13px] placeholder:font-sans placeholder:text-[14px]"}`}
      />
      {type !== "charter" && (
        <>
          <input
            ref={filePick}
            type="file"
            hidden
            accept=".yaml,.yml,.zip,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await took(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => filePick.current?.click()}
            className={
              PURPLE
                ? "shrink-0 rounded-xl border border-[#dcddeb] px-[13px] py-[9px] text-[13px] leading-4 font-semibold whitespace-nowrap hover:bg-select dark:border-line"
                : "flex h-[38px] shrink-0 items-center rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium whitespace-nowrap hover:bg-raise"
            }
          >
            {t("Choose file…")}
          </button>
        </>
      )}
    </div>
  );
  const teamPick = type === "charter" && teams.length > 0 && (
    <span className="relative flex">
      <select
        value={team}
        onChange={(e) => (setTeam(e.target.value), setPreview(null))}
        aria-label={t("Team")}
        title={t("One team = one workspace; or all of them")}
        className={`${field} w-full appearance-none pr-8`}
      >
        <option value="">{t("All @n teams", { "@n": teams.length })}</option>
        {teams.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name} · {t("@n members", { "@n": c.members.length })}
            {c.machine ? ` · ${c.machine}` : ""}
            {c.session ? ` · ${t("session")} ${c.session}` : ""}
          </option>
        ))}
      </select>
      <ChevronDown size={PURPLE ? 12 : 14} strokeWidth={PURPLE ? 2.4 : 1.8} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-soft" />
    </span>
  );
  const nameInput = (
    <input
      value={name}
      onChange={(e) => setName(e.target.value)}
      aria-label={t("Workspace name (optional)")}
      placeholder={preview?.name ?? t("Workspace name (optional)")}
      className={`${field} w-full`}
    />
  );
  const previewBtn = (
    <button
      type="button"
      disabled={busy}
      onClick={() => run(false)}
      className={
        PURPLE
          ? "shrink-0 rounded-[28px] border border-[#dcddeb] px-[18px] py-3 text-[14px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 dark:border-line"
          : "flex h-[34px] shrink-0 items-center rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise disabled:opacity-35"
      }
    >
      {t("Preview")}
    </button>
  );
  const importBtn = (
    <button
      type="button"
      disabled={busy || !preview}
      onClick={() => run(true)}
      className={
        PURPLE
          ? "shrink-0 rounded-[28px] bg-[#d7f36a] px-[19px] py-3 text-[14px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50 disabled:hover:bg-[#d7f36a]"
          : "flex h-[34px] shrink-0 items-center rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-35 disabled:hover:bg-ginger-fill"
      }
    >
      {t("Import and switch")}
    </button>
  );
  // the checked file gives a member sleep: longrun: import, then wake those (Start team)
  const startBtn = startable && (
    <button
      type="button"
      disabled={busy}
      onClick={() => run(true, undefined, true)}
      title={t("Import, then wake its long-run members")}
      className={
        PURPLE
          ? "shrink-0 rounded-[28px] border border-[#dcddeb] px-[17px] py-3 text-[14px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 dark:border-line"
          : "flex h-[34px] shrink-0 items-center rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise disabled:opacity-35"
      }
    >
      {t("Import and start team")}
    </button>
  );
  const summary =
    preview &&
    t("@name: @bots bots in @teams teams", { "@name": preview.name, "@bots": preview.bots.length, "@teams": new Set(preview.bots.map((b) => b.team)).size });
  const previewList = preview && (
    <ul className={`max-h-64 overflow-y-auto border ${PURPLE ? "rounded-xl border-line" : "rounded-[10px] border-line"}`}>
      {preview.bots.map((b) => (
        <li key={b.id} title={b.cwd} className={`flex gap-2.5 border-b px-3 py-1.5 last:border-b-0 ${PURPLE ? "border-select" : "border-line"}`}>
          <span className={`w-[124px] shrink-0 truncate ${PURPLE ? "text-[12.5px] leading-4 font-semibold" : "text-[13px] leading-[18px] font-medium"}`}>{b.name}</span>
          <span className={`min-w-0 flex-1 truncate text-faint ${PURPLE ? "text-[12px] leading-4" : "text-[12.5px] leading-[18px]"}`}>
            {b.team} · {b.model ?? t("default model")}
          </span>
        </li>
      ))}
    </ul>
  );
  const errorLine = error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[944px] flex-col gap-[22px] px-8 pt-9 pb-16">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 className="page-title text-[34px] leading-10">{t("Workspaces")}</h2>
            <p className="text-[14px] leading-[18px] text-mute">{t("Like accounts: pick one and purrbot shows only its bots and sessions.")}</p>
          </div>
          <NewWorkspaceButton />
        </div>
        <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">{rows}</div>
        <div className="flex flex-wrap items-stretch gap-3.5">
          <section className="flex min-w-0 flex-[1_1_520px] flex-col gap-3.5 rounded-[14px] border border-raise px-5 py-[18px]">
            <div className="flex flex-col gap-[3px]">
              <h3 className="text-[15px] leading-5 font-semibold">{t("Import a team")}</h3>
              <p className="text-[13px] leading-[17px] text-mute">{t("Brings bots from a file into a new workspace.")}</p>
            </div>
            {kinds}
            {fileRow}
            {teamPick}
            {nameInput}
            <div className="flex items-center gap-2 pt-0.5">
              <p className="min-w-0 flex-1 text-[12.5px] leading-4 text-faint">{summary ?? t("Preview lists its bots before anything is saved.")}</p>
              {previewBtn}
              {importBtn}
              {startBtn}
            </div>
            {errorLine}
            {report}
            {previewList}
          </section>
          <ResetPanel onDone={onReset} />
        </div>
      </div>
    </div>
  );
}
