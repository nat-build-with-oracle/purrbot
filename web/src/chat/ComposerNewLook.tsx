// The Composer in the newer looks (Paper designs b · 02/03 and c · 03/05): Purple, the Claude look's chat and Terminal boxes.
import { ArrowUp, CornerDownLeft, FileText, Folder, Lock, Plus, ShieldOff, SlidersHorizontal, Square, Workflow, X } from "lucide-react";
import { type Permission } from "../api";
import { Picker } from "../ui";
import { PURPLE } from "./look";
import { AuthPicker } from "./AuthPicker";
import { type ComposerView } from "./composerTypes";

export function ComposerNewLook({ folder, folderEditable, onFolder, model, busy, disabledReason, placeholder, onStop, auth, authOptions, onAuth, models, modelChoice, onModel, args, onArgs, attach, queued, onUnqueue, permission, onPermission, footer, status, engine, onEngine, head, headNote, aside, machine, terminal, showArgs, setShowArgs, text, setText, files, setFiles, uploading, uploadError, picker, ta, addFiles, send }: ComposerView) {
  const canSend = Boolean(text.trim() || files.length) && !disabledReason && !uploading;
  const skip = permission === "bypassPermissions";
  const taProps = {
    ref: ta,
    value: text,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value),
    onPaste: (e: React.ClipboardEvent) => {
      const imgs = [...e.clipboardData.files];
      if (imgs.length) (e.preventDefault(), addFiles(imgs));
    },
    onDrop: (e: React.DragEvent) => {
      if (e.dataTransfer.files.length) (e.preventDefault(), addFiles([...e.dataTransfer.files]));
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), send());
    },
    placeholder: disabledReason ?? placeholder,
    disabled: Boolean(disabledReason),
  };
  const fileInput = (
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
  );
  const attachBtn = (cls: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => picker.current?.click()} disabled={Boolean(disabledReason)} aria-label="Attach" title={attach === "path" ? "Attach a file: its path goes into the draft" : "Attach images or files (or paste / drop them)"} className={`shrink-0 disabled:opacity-40 ${cls}`}>
      {icon}
    </button>
  );
  const extras = (
    <>
      {queued.length > 0 && (
        <div className="space-y-1 px-4 py-2 text-[12.5px]">
          {queued.map((q, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="shrink-0 rounded-full bg-select px-2 py-0.5 text-[11px] font-medium text-soft">Queued {i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-soft">{q}</span>
              {onUnqueue && (
                <button type="button" aria-label="Remove from queue" onClick={() => onUnqueue(i)} className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:bg-select hover:text-ink">
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {onArgs && showArgs && (
        <div className="flex items-center gap-2 px-4 py-2 text-[12.5px] text-soft">
          <span className="shrink-0">Arguments</span>
          <input value={args ?? ""} onChange={(e) => onArgs(e.target.value)} placeholder="e.g. --effort high --permission-mode plan" aria-label="Claude Code arguments" className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-ink outline-none placeholder:text-faint" />
        </div>
      )}
    </>
  );
  const filesRow = (files.length > 0 || uploading > 0 || uploadError) && (
    <div className="flex flex-wrap items-center gap-2">
      {files.map((f, i) => (
        <span key={f.path} className="group relative flex items-center gap-2 rounded-lg border border-line bg-select/50 p-1 pr-2 text-[12px]" title={f.path}>
          {f.preview ? <img src={f.preview} alt="" className="size-10 rounded object-cover" /> : <FileText size={18} className="m-2 text-soft" />}
          <span className="max-w-[140px] truncate">{f.name}</span>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))} className="grid size-5 place-items-center rounded-full text-faint hover:bg-select hover:text-ink">
            <X size={12} />
          </button>
        </span>
      ))}
      {uploading > 0 && <span className="text-[12px] text-faint">Uploading {uploading}…</span>}
      {uploadError && <span className="text-[12px] text-danger">{uploadError}</span>}
    </div>
  );
  const permPicker = (cls: string, iconSize: number, chevron: number | false) =>
    onPermission ? (
      <Picker
        ariaLabel="Permissions"
        title="What Claude Code may do without asking"
        icon={skip ? <ShieldOff size={iconSize} strokeWidth={1.8} /> : <Lock size={iconSize} strokeWidth={1.8} />}
        width={300}
        value={permission ?? "default"}
        onChange={(v) => onPermission(v as Permission)}
        label={skip ? "Skip all" : permission === "acceptEdits" ? "Accept edits" : "Ask me"}
        buttonClass={cls}
        chevron={chevron}
        options={[
          { value: "default", label: "Ask me", note: "Each command or edit that needs permission shows Allow / Deny here" },
          { value: "acceptEdits", label: "Accept edits", note: "File edits in the folder go through; other commands still ask" },
          { value: "bypassPermissions", label: "Skip all", note: "Everything runs without asking. For sandboxes and work you trust" },
        ]}
      />
    ) : (
      <span className={`${cls} pointer-events-none`}>
        <Lock size={iconSize} strokeWidth={1.8} /> Default permissions
      </span>
    );
  const engineLabel = `Engine: ${engine ? (engine === "oneshot" ? "one-shot" : engine) : "default"}`;
  const enginePicker = (cls: string, iconOnly: boolean) =>
    engine === undefined ? null : onEngine ? (
      <Picker
        ariaLabel="Engine"
        title={iconOnly ? `${engineLabel} · how this folder's turns run` : "How this folder's turns run"}
        icon={iconOnly ? <Workflow size={15} strokeWidth={1.7} /> : undefined}
        width={330}
        value={engine}
        onChange={onEngine}
        label={iconOnly ? "" : engineLabel}
        buttonClass={cls}
        chevron={false}
        options={[
          { value: "", label: "Settings default", note: "Whatever Settings → Engine says (claude -p unless changed)" },
          { value: "pool", label: "SDK · warm pool", note: "Agent SDK, the process stays 5 min after a turn. Approval cards" },
          { value: "oneshot", label: "SDK · one-shot", note: "Agent SDK, one process per turn. Approval cards" },
          { value: "cli", label: "claude -p", note: "The plain claude CLI per turn. Approval cards through a small MCP prompt" },
          { value: "omp", label: "omp", note: "oh-my-pi over ACP: approval cards, warm 5 min, its own sessions and models" },
        ]}
      />
    ) : engine === "omp" ? (
      <span className={`${cls} pointer-events-none`} title="This session belongs to omp, so it continues with omp">
        {iconOnly ? <Workflow size={15} strokeWidth={1.7} /> : "Engine: omp"}
      </span>
    ) : null;
  const modelName = modelChoice ? ((models ?? []).find((m) => m.value === modelChoice)?.displayName ?? modelChoice) : "Default model";
  const modelPicker = (cls: string, chevron: number) =>
    onModel ? (
      <Picker
        ariaLabel="Model"
        title={model ? `Last answer: ${model}` : "Model"}
        width={320}
        value={modelChoice ?? ""}
        onChange={onModel}
        label={modelName}
        buttonClass={cls}
        chevron={chevron}
        options={[
          { value: "", label: "Default", note: `Whatever these credentials, this bot or Settings pick${model ? ` (the last answer here came from ${model})` : ""}` },
          ...(models ?? [])
            .filter((m) => m.value !== "default")
            .map((m) => ({ value: m.value, label: m.value, hint: m.displayName.toLowerCase() === m.value.toLowerCase() ? undefined : m.displayName, note: m.description })),
          ...(modelChoice && !(models ?? []).some((m) => m.value === modelChoice) ? [{ value: modelChoice, label: modelChoice, note: "Not in this account's list" }] : []),
        ]}
      />
    ) : (
      <span className={`${cls} pointer-events-none truncate`}>{model ?? "Claude Code default model"}</span>
    );
  const argsToggle = (cls: string) =>
    onArgs && (
      <button type="button" onClick={() => setShowArgs(!showArgs)} aria-pressed={showArgs} title="Claude Code arguments" className={`${cls} ${args ? "text-ginger" : ""}`}>
        <SlidersHorizontal size={15} strokeWidth={1.8} />
      </button>
    );
  const sendBtns = (shape: string, on: string, off: string, iconSize: number, stroke: number) => (
    <>
      {busy && (text.trim() || files.length) ? (
        <button type="button" onClick={send} aria-label="Queue this message" title="Sends when the current answer ends" className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[12.5px] font-medium hover:bg-select">
          <ArrowUp size={14} strokeWidth={2.4} /> Queue
        </button>
      ) : null}
      {busy ? (
        <button type="button" onClick={onStop} aria-label="Stop the turn" className={`grid shrink-0 place-items-center bg-ink text-bg hover:opacity-85 ${shape}`}>
          <Square size={13} fill="currentColor" />
        </button>
      ) : (
        <button type="button" onClick={send} disabled={!canSend} aria-label="Send" className={`grid shrink-0 place-items-center transition-colors ${shape} ${canSend ? on : off}`}>
          <ArrowUp size={iconSize} strokeWidth={stroke} />
        </button>
      )}
    </>
  );
  const auth_ = (cls: string) => authOptions && onAuth && <AuthPicker value={auth ?? "server"} options={authOptions} onChange={onAuth} buttonClass={cls} />;

  // Purple (b · 02 New chat, 03 Conversation): an 820 px card, the folder or the bot on top, text, then one row
  if (PURPLE)
    return (
      <div className="@container shrink-0 px-6 pb-1 min-[1000px]:px-[50px]">
        {fileInput}
        <div className="mx-auto w-full max-w-[820px] rounded-[20px] border border-line bg-card focus-within:border-[color-mix(in_oklab,var(--ginger-fill)_40%,var(--line))]">
          <div className="flex h-[46px] items-center justify-between gap-3 px-[18px]">
            {head ?? (
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Folder size={18} strokeWidth={1.8} className="shrink-0 text-soft" />
                {folderEditable ? (
                  <input value={folder} onChange={(e) => onFolder(e.target.value)} placeholder="~/path/to/project" aria-label="Project folder for the new session" className="min-w-0 flex-1 bg-transparent font-mono text-[13px] leading-4 text-ink outline-none placeholder:text-faint" />
                ) : (
                  <span className="truncate font-mono text-[13px] leading-4 text-ink" title={folder}>
                    {folder || <span className="font-sans text-faint">folder not known yet</span>}
                  </span>
                )}
              </div>
            )}
            <span className="shrink-0 text-[12px] leading-4 text-soft">{headNote ?? (folderEditable ? "New session folder" : "Session folder")}</span>
          </div>
          {extras}
          <div className="flex flex-col gap-[26px] rounded-[18px] border-t border-line pt-3.5 pr-3.5 pb-3 pl-[18px]">
            {filesRow}
            <textarea {...taProps} rows={1} className="block w-full resize-none bg-transparent text-[17px] leading-[22px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed" />
            <div className="flex min-w-0 items-center gap-4">
              {attachBtn("-m-1 grid size-[26px] place-items-center rounded-md text-soft hover:bg-select hover:text-ink", <Plus size={18} strokeWidth={2} />)}
              {permPicker(`flex shrink-0 items-center gap-1.5 rounded-md text-[15px] leading-[18px] font-medium ${skip ? "text-[#965010] dark:text-[#f0b35a]" : "text-soft hover:text-ink"}`, 15, false)}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {enginePicker("min-w-0 truncate rounded-md text-[15px] leading-[18px] text-soft hover:text-ink", false)}
                {auth_("-my-1 grid size-[26px] shrink-0 place-items-center rounded-md text-soft hover:bg-select hover:text-ink")}
              </div>
              {modelPicker("flex min-w-0 items-center gap-[7px] rounded-md text-[15px] leading-[18px] font-medium text-ink", 13)}
              {argsToggle("-m-1 grid size-[26px] shrink-0 place-items-center rounded-md text-soft hover:bg-select hover:text-ink")}
              {sendBtns("size-[38px] rounded-full", "bg-ginger-fill text-ginger-ink hover:bg-ginger-hover", "bg-[#e1e0eb] text-[#66677b] dark:bg-raise dark:text-faint", 16, 2.2)}
            </div>
          </div>
        </div>
        {status}
        <div className="flex min-h-10 flex-wrap items-center justify-center gap-x-4 gap-y-1 py-1 text-[11px] leading-[14px] text-soft">
          <span className="@max-xl:hidden">Claude Code · Runs locally</span>
          <span className="@max-xl:hidden">Shift + Enter for a new line</span>
          {footer}
        </div>
      </div>
    );

  // the Claude look, Terminal (c · 05): one row, and the draft goes into the terminal
  if (terminal)
    return (
      <div className="flex shrink-0 flex-col gap-2.5 px-5 py-3.5">
        {fileInput}
        {filesRow}
        <div className="flex items-center gap-3 rounded-[18px] border border-select bg-raise py-2.5 pr-2.5 pl-3 focus-within:border-[color-mix(in_oklab,var(--ink)_25%,var(--select))]">
          {attachBtn("grid size-8 place-items-center rounded-[9px] border border-select text-soft hover:bg-select hover:text-ink", <Plus size={16} strokeWidth={1.5} />)}
          <textarea {...taProps} rows={1} className="min-w-0 flex-1 resize-none bg-transparent py-[5px] text-[15.5px] leading-[22px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed" />
          <button type="button" onClick={send} disabled={!canSend} className="flex h-[34px] shrink-0 items-center gap-2 rounded-[9px] bg-ginger-fill pr-3 pl-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:cursor-default">
            Send to terminal <CornerDownLeft size={15} strokeWidth={1.6} />
          </button>
        </div>
        <p className="text-center text-[12.5px] leading-4 text-faint">Send types it into the terminal and presses Enter. The + puts a file's path in the draft.</p>
      </div>
    );

  // the Claude look, chat (c · 03 New chat): a 680 px card, the bot chip at the left, where it runs underneath
  return (
    <div className="@container shrink-0 px-6 pb-5">
      {fileInput}
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3">
        <div className="flex flex-col gap-3.5 rounded-[18px] border border-select bg-raise pt-[18px] pr-3.5 pb-3 pl-[18px] shadow-[0_6px_24px_rgb(0_0_0/0.25)] focus-within:border-[color-mix(in_oklab,var(--ink)_25%,var(--select))]">
          {extras}
          {filesRow}
          <div className="min-h-12 pr-1">
            <textarea {...taProps} rows={2} className="block w-full resize-none bg-transparent text-[16px] leading-6 text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed" />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {attachBtn("grid size-8 place-items-center rounded-[9px] border border-select text-soft hover:bg-select hover:text-ink", <Plus size={16} strokeWidth={1.5} />)}
            {head}
            <div className="min-w-0 flex-1" />
            {auth_("grid size-8 shrink-0 place-items-center rounded-[9px] text-soft hover:bg-select hover:text-ink")}
            {enginePicker("grid size-8 shrink-0 place-items-center rounded-[9px] text-soft hover:bg-select hover:text-ink", true)}
            {permPicker(`flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] border px-2.5 text-[13.5px] leading-4 font-medium ${skip ? "border-[#f0b35a]/30 bg-[#f0b35a]/10 text-[#94570d] dark:text-[#f0b35a]" : "border-select text-soft hover:text-ink"}`, 14, 11)}
            {modelPicker("flex h-8 min-w-0 items-center gap-1.5 rounded-[9px] pr-2 pl-2.5 text-[13.5px] leading-4 font-medium text-ink hover:bg-select", 11)}
            {argsToggle("grid size-8 shrink-0 place-items-center rounded-[9px] text-soft hover:bg-select hover:text-ink")}
            {sendBtns("size-8 rounded-[9px]", "bg-ginger-fill text-ginger-ink hover:bg-ginger-hover", "bg-ginger-fill text-ginger-ink opacity-40", 16, 1.7)}
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3 pl-[18px]">
          <p className="min-w-0 flex-1 truncate text-[12.5px] leading-4 text-faint" title={folder}>
            {folder ? (
              <>
                Runs in <span className="font-mono text-[12px] text-mute">{folder}</span>
                {machine ? ` on ${machine}` : ""}
              </>
            ) : (
              "Pick a bot, or type a folder"
            )}
          </p>
          {aside}
        </div>
      </div>
      {status}
      {footer && <div className="mx-auto mt-2 flex max-w-[680px] flex-wrap items-center justify-center gap-3 text-[12px] text-faint">{footer}</div>}
    </div>
  );
}
