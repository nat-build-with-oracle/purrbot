// The Composer in the Classic look.
import { ArrowUp, Cpu, FileText, FolderOpen, Lock, Paperclip, ShieldOff, SlidersHorizontal, Square, Workflow, X } from "lucide-react";
import { type ModelOption, type Permission } from "../api";
import { shortPath } from "../util";
import { Picker } from "../ui";
import { AuthPicker } from "./AuthPicker";
import { modelName } from "./statusFacts";
import { type ComposerView } from "./composerTypes";

const modelLabel = (v: string, models: ModelOption[] | null | undefined) => {
  const m = (models ?? []).find((x) => x.value === v);
  return m && m.displayName.toLowerCase() !== v.toLowerCase() ? `${v} · ${m.displayName}` : v;
};

const ENGINE_LABEL: Record<string, string> = { "": "Engine: default", pool: "SDK pool", oneshot: "SDK one-shot", cli: "claude -p", omp: "omp" };

export function ComposerClassic({ folder, folderEditable, onFolder, onChangeFolder, model, busy, disabledReason, placeholder, onStop, auth, authOptions, onAuth, models, modelChoice, onModel, args, onArgs, attach, queued, onUnqueue, permission, onPermission, footer, status, engine, onEngine, head, headNote, aside, machine, terminal, showArgs, setShowArgs, text, setText, files, setFiles, uploading, uploadError, picker, ta, addFiles, send }: ComposerView) {
  return (
    <div className="@container shrink-0 px-6 pb-5">
      <div className="mx-auto max-w-[760px] rounded-2xl border border-line bg-bg shadow-[0_6px_24px_-12px_rgb(0_0_0/0.18)] focus-within:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-[12.5px] text-soft">
          <FolderOpen size={14} className="shrink-0" />
          {folderEditable && onChangeFolder ? (
            <button type="button" onClick={onChangeFolder} title={folder ? `${folder}: pick another folder` : "Pick the folder above"} className="group flex min-w-0 flex-1 items-center gap-2 text-left">
              <span className={`min-w-0 truncate font-mono text-[12px] ${folder ? "text-ink" : "text-faint"}`}>{folder ? shortPath(folder) : "none yet: pick one above"}</span>
              <span className="ml-auto shrink-0 text-faint group-hover:text-ink group-hover:underline">{folder ? "Change" : "New session folder"}</span>
            </button>
          ) : folderEditable ? (
            <input
              value={folder}
              onChange={(e) => onFolder(e.target.value)}
              placeholder="~/path/to/project"
              aria-label="Project folder for the new session"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-ink outline-none placeholder:text-faint"
            />
          ) : (
            <span className="truncate font-mono text-[12px]" title={folder}>
              {/* a session's folder is empty only until the session list has loaded (or for one the list misses): it is
                  not the home folder, so it is never shown as "~" */}
              {shortPath(folder) || <span className="font-sans text-faint">folder not known yet</span>}
            </span>
          )}
          {!(folderEditable && onChangeFolder) && <span className="ml-auto shrink-0 text-faint">{folderEditable ? "New session folder" : "Session folder"}</span>}
        </div>
        {queued.length > 0 && (
          <div className="space-y-1 border-b border-line px-4 py-2 text-[12.5px]">
            {queued.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="shrink-0 rounded-full bg-raise px-2 py-0.5 text-[11px] font-medium text-soft">Queued {i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-soft">{q}</span>
                {onUnqueue && (
                  <button type="button" aria-label="Remove from queue" onClick={() => onUnqueue(i)} className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:bg-side hover:text-ink">
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {onArgs && showArgs && (
          <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-[12.5px] text-soft">
            <span className="shrink-0">Arguments</span>
            <input
              value={args ?? ""}
              onChange={(e) => onArgs(e.target.value)}
              placeholder='e.g. --effort high --permission-mode plan'
              aria-label="Claude Code arguments"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-ink outline-none placeholder:text-faint"
            />
          </div>
        )}
        {(files.length > 0 || uploading > 0 || uploadError) && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
            {files.map((f, i) => (
              <span key={f.path} className="group relative flex items-center gap-2 rounded-lg border border-line bg-side p-1 pr-2 text-[12px]" title={f.path}>
                {f.preview ? (
                  <img src={f.preview} alt="" className="size-10 rounded object-cover" />
                ) : (
                  <FileText size={18} className="m-2 text-soft" />
                )}
                <span className="max-w-[140px] truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
                  className="grid size-5 place-items-center rounded-full text-faint hover:bg-raise hover:text-ink"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {uploading > 0 && <span className="text-[12px] text-faint">Uploading {uploading}…</span>}
            {uploadError && <span className="text-[12px] text-danger">{uploadError}</span>}
          </div>
        )}
        <textarea
          ref={ta}
          onPaste={(e) => {
            const imgs = [...e.clipboardData.files];
            if (imgs.length) {
              e.preventDefault();
              addFiles(imgs);
            }
          }}
          onDrop={(e) => {
            if (e.dataTransfer.files.length) {
              e.preventDefault();
              addFiles([...e.dataTransfer.files]);
            }
          }}
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={disabledReason ?? placeholder}
          disabled={Boolean(disabledReason)}
          className="block w-full resize-none bg-transparent px-4 pt-3 pb-1 text-[15px] outline-none placeholder:text-faint disabled:cursor-not-allowed"
        />
        <div className="flex min-w-0 items-center gap-2 px-3 pb-3 text-[12.5px] text-soft">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            disabled={Boolean(disabledReason)}
            title={attach === "path" ? "Attach a file: its path goes into the draft" : "Attach images or files (or paste / drop them)"}
            className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-side disabled:opacity-40"
          >
            <Paperclip size={15} />
          </button>
          {onPermission ? (
            <Picker
              ariaLabel="Permissions"
              labelClass="@max-md:hidden"
              title="What Claude Code may do without asking"
              icon={permission === "bypassPermissions" ? <ShieldOff size={13} className="text-danger" /> : <Lock size={13} />}
              width={300}
              value={permission ?? "default"}
              onChange={(v) => onPermission(v as Permission)}
              label={permission === "bypassPermissions" ? "Skip all" : permission === "acceptEdits" ? "Accept edits" : "Ask me"}
              options={[
                { value: "default", label: "Ask me", note: "Each command or edit that needs permission shows Allow / Deny here" },
                { value: "acceptEdits", label: "Accept edits", note: "File edits in the folder go through; other commands still ask" },
                { value: "bypassPermissions", label: "Skip all", note: "Everything runs without asking. For sandboxes and work you trust" },
              ]}
            />
          ) : (
            <span className="flex items-center gap-1.5 pl-1">
              <Lock size={13} /> <span className="@max-2xl:hidden">Default permissions</span>
            </span>
          )}
          {authOptions && onAuth && <AuthPicker value={auth ?? "server"} options={authOptions} onChange={onAuth} labelClass="@max-md:hidden" />}
          {engine !== undefined &&
            (onEngine ? (
              <Picker
                ariaLabel="Engine"
              labelClass="@max-md:hidden"
                title="How this folder's turns run"
                icon={<Workflow size={13} />}
                width={330}
                value={engine}
                onChange={onEngine}
                label={ENGINE_LABEL[engine] ?? "Engine"}
                options={[
                  { value: "", label: "Settings default", note: "Whatever Settings → Engine says (claude -p unless changed)" },
                  { value: "pool", label: "SDK · warm pool", note: "Agent SDK, the process stays 5 min after a turn. Approval cards" },
                  { value: "oneshot", label: "SDK · one-shot", note: "Agent SDK, one process per turn. Approval cards" },
                  { value: "cli", label: "claude -p", note: "The plain claude CLI per turn. Approval cards through a small MCP prompt" },
                  { value: "omp", label: "omp", note: "oh-my-pi over ACP: approval cards, warm 5 min, its own sessions and models" },
                ]}
              />
            ) : engine === "omp" ? (
              <span className="flex items-center gap-1.5 pl-1 text-faint" title="This session belongs to omp, so it continues with omp">
                <Workflow size={13} /> omp
              </span>
            ) : null)}
          {onModel ? (
            <Picker
              className="ml-auto"
              ariaLabel="Model"
              labelClass="@max-md:hidden"
              title={model ? `Last answer: ${model}` : "Model"}
              icon={<Cpu size={13} />}
              width={320}
              value={modelChoice ?? ""}
              onChange={onModel}
              label={modelChoice ? modelLabel(modelChoice, models) : "Default model"}
              options={[
                { value: "", label: "Default", note: `Whatever these credentials, this bot or Settings pick${model ? ` (the last answer here came from ${model})` : ""}` },
                ...(models ?? [])
                  .filter((m) => m.value !== "default")
                  .map((m) => ({
                    value: m.value,
                    label: m.value,
                    hint: m.displayName.toLowerCase() === m.value.toLowerCase() ? undefined : m.displayName,
                    note: m.description,
                  })),
                ...(modelChoice && !(models ?? []).some((m) => m.value === modelChoice) ? [{ value: modelChoice, label: modelChoice, note: "Not in this account's list" }] : []),
              ]}
            />
          ) : (
            // no model picker: a pane holds the session (the status line under the box names its model), or nothing
            // is known yet; "Claude Code default model" here read as a fact while the pane ran Opus 5.5 (2026-12-07)
            <span className="ml-auto truncate tabular">{modelName(model) ?? ""}</span>
          )}
          {onArgs && (
            <button
              type="button"
              onClick={() => setShowArgs(!showArgs)}
              aria-pressed={showArgs}
              title="Claude Code arguments"
              className={`grid size-8 shrink-0 place-items-center rounded-md hover:bg-side ${args ? "text-ginger" : ""}`}
            >
              <SlidersHorizontal size={14} />
            </button>
          )}
          {busy && (text.trim() || files.length) ? (
            <button
              type="button"
              onClick={send}
              aria-label="Queue this message"
              title="Sends when the current answer ends"
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[12.5px] font-medium hover:bg-side"
            >
              <ArrowUp size={14} strokeWidth={2.4} /> Queue
            </button>
          ) : null}
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop the turn"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-bg hover:opacity-85"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={(!text.trim() && !files.length) || Boolean(disabledReason) || uploading > 0}
              aria-label="Send"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ginger-fill text-ginger-ink transition-colors hover:bg-ginger-hover disabled:bg-raise disabled:text-faint"
            >
              <ArrowUp size={18} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>
      {status}
      <div className="mx-auto mt-1.5 flex max-w-[760px] items-center justify-center gap-3 text-[12px] text-faint">
        {/* a session has its status line above instead: the hint is for a new one */}
        {!status && <span className="@max-2xl:hidden">Claude Code · runs on this computer · Shift + Enter for a new line</span>}
        {footer}
      </div>
    </div>
  );
}
