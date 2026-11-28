import { ArrowUp, BookMarked, Brain, ChevronRight, CircleAlert, Cpu, FileText, FolderOpen, KeyRound, Lock, Paperclip, SlidersHorizontal, Square, X } from "lucide-react";
import { type Attachment, type AuthOptions, type ModelOption, upload } from "./api";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Item, toolSummary } from "./transcript";
import { markdown, shortPath } from "./util";
import { Picker } from "./ui";

const modelLabel = (v: string, models: ModelOption[] | null | undefined) => {
  const m = (models ?? []).find((x) => x.value === v);
  return m && m.displayName.toLowerCase() !== v.toLowerCase() ? `${v} · ${m.displayName}` : v;
};

export const Transcript = memo(function Transcript({
  items,
  busy,
  phase = null,
}: {
  items: Item[];
  busy: boolean;
  phase?: { label: string; since: number } | null;
}) {
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useLayoutEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [items]);

  // While a turn runs, the newest thinking/tool box is open; a box pushed up by a newer one folds.
  let latest = -1;
  if (busy) for (let i = items.length - 1; i >= 0; i--) {
    const k = items[i].kind;
    if (k === "user") break;
    if (k === "tool" || k === "thinking") { latest = i; break; }
  }

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <div className="mx-auto flex max-w-[808px] flex-col gap-5 px-6 pt-8 pb-10 [&>.tool-row+.tool-row]:-mt-3">
        {items.map((it, i) => (
          <Row key={it.id} item={it} latest={i === latest} />
        ))}
        {busy && <LiveStatus phase={phase} />}
        <div ref={end} />
      </div>
    </div>
  );
});

function Row({ item, latest = false }: { item: Item; latest?: boolean }) {
  if (item.kind === "user")
    return (
      <div className="ml-auto max-w-[85%] rounded-2xl bg-user px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {item.text}
      </div>
    );
  if (item.kind === "assistant")
    return <div className="md [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: markdown(item.text) }} />;
  if (item.kind === "thinking") return <Thinking text={item.text} live={item.live} latest={latest} />;
  if (item.kind === "image")
    return item.src ? (
      <a href={item.src} target="_blank" rel="noreferrer" className={item.mine ? "ml-auto" : ""}>
        <img src={item.src} alt="" className="max-h-80 max-w-[min(480px,85%)] rounded-xl border border-line object-contain" />
      </a>
    ) : (
      <div className={`text-[12.5px] text-faint ${item.mine ? "ml-auto" : ""}`}>[{item.note ?? "image"}]</div>
    );
  if (item.kind === "tool") return <Tool item={item} latest={latest} />;
  if (item.kind === "recall") return <Recall item={item} />;
  return (
    <div className={`flex items-center gap-2 text-[12.5px] tabular ${item.tone === "error" ? "text-danger" : "text-faint"}`}>
      {item.tone === "error" && <CircleAlert size={14} />}
      {item.text}
    </div>
  );
}

// What the bot remembered for this message: its brain searched by meaning before the turn (maw brain).
function Recall({ item }: { item: Extract<Item, { kind: "recall" }> }) {
  const [open, setOpen] = useState(false);
  const n = item.hits.length;
  return (
    <div className="text-[13px]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--ginger-fill)_35%,var(--line))] bg-[color-mix(in_oklab,var(--ginger-fill)_8%,var(--bg))] px-2.5 py-1 text-soft hover:text-ink"
      >
        <BookMarked size={13} className="text-ginger" />
        {n ? `Remembered ${n} ${n === 1 ? "note" : "notes"}` : "Nothing in memory for this"}
        <span className="text-faint tabular">· {item.ms} ms</span>
        {n > 0 && <ChevronRight size={13} className={`transition-transform duration-200 ${open ? "rotate-90" : ""}`} />}
      </button>
      <Fold open={open && n > 0}>
        <div className="mt-2 space-y-2 border-l-2 border-line pl-4">
          {item.hits.map((h, i) => (
            <div key={i}>
              <p className="text-[11.5px] text-faint tabular">
                {h.where} · {h.score.toFixed(2)}
              </p>
              <p className="whitespace-pre-wrap text-soft">{h.text}</p>
            </div>
          ))}
        </div>
      </Fold>
    </div>
  );
}

// Open/close by animating the row height instead of mounting, so boxes slide instead of popping.
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className="grid transition-[grid-template-rows,opacity] duration-300 ease-out" style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0 }}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

// Keep a box scrolled to its newest line, gliding rather than jumping.
function useFollow(dep: unknown, on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (on && el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [dep, on]);
  return ref;
}

// Thinking: always folded unless clicked. While Claude writes it, the folded row shows its newest line,
// so it moves without taking height; a click opens a short scrolling box.
function Thinking({ text, live = false }: { text: string; live?: boolean; latest?: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = open;
  const box = useFollow(text, live && open);
  const tail = live ? (text.trim().split("\n").filter(Boolean).pop() ?? "") : "";
  return (
    <div className="text-[13.5px]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`flex max-w-full min-w-0 items-center gap-1.5 rounded-md ${live ? "text-soft" : "text-faint hover:text-soft"}`}
        aria-expanded={shown}
      >
        <Brain size={14} className={`shrink-0 ${live ? "animate-pulse text-ginger" : ""}`} />
        <span className="shrink-0">{live ? "Thinking…" : "Thinking"}</span>
        <ChevronRight size={13} className={`shrink-0 transition-transform duration-200 ${shown ? "rotate-90" : ""}`} />
        {live && !open && tail && <span className="min-w-0 truncate text-[12.5px] text-faint italic">{tail}</span>}
      </button>
      <Fold open={shown}>
        <div
          ref={box}
          className={`mt-2 border-l-2 border-line pl-4 leading-[1.6] whitespace-pre-wrap text-soft ${
            "max-h-[11em] overflow-y-auto overscroll-contain pr-2 text-[13px]"
          }`}
        >
          {text}
          {live && <span className="ml-0.5 inline-block h-[1em] w-1.5 translate-y-0.5 animate-pulse rounded-sm bg-ginger-fill" />}
        </div>
      </Fold>
    </div>
  );
}

function Tool({ item, latest = false }: { item: Extract<Item, { kind: "tool" }>; latest?: boolean }) {
  const [manual, setManual] = useState<boolean | null>(null); // a click wins over the automatic open/fold
  const open = manual ?? latest;
  const peek = manual === null; // opened by the turn, not by a click: a fixed-height peek at the newest output
  const pending = item.result === undefined;
  const peekText = pending ? toolSummary(item.name, item.input) : (item.result || "(no output)");
  const peekRef = useFollow(peekText, peek && open);
  return (
    <div className="tool-row rounded-xl border border-line bg-bg text-[13px]">
      <button
        type="button"
        onClick={() => setManual(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-side"
      >
        <span
          className={`size-1.5 shrink-0 rounded-full ${pending ? "animate-pulse bg-ginger-fill" : item.isError ? "bg-danger" : "bg-[#4cae6a]"}`}
        />
        <span className="shrink-0 font-medium">{item.name}</span>
        <span className="min-w-0 truncate font-mono text-[12px] text-faint">{toolSummary(item.name, item.input)}</span>
        <ChevronRight size={14} className={`ml-auto shrink-0 text-faint transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
      </button>
      <Fold open={open && peek}>
        <div className="border-t border-line px-3 py-2">
          <div ref={peekRef} className="h-[5.4em] overflow-hidden font-mono text-[12px] leading-[1.35] whitespace-pre-wrap text-soft [mask-image:linear-gradient(to_bottom,transparent,black_1.4em)]">
            {peekText}
          </div>
        </div>
      </Fold>
      <Fold open={open && !peek}>
        <div className="space-y-2 border-t border-line px-3 py-2.5">
          <pre className="max-h-56 overflow-auto rounded-lg bg-code p-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap">
            {JSON.stringify(item.input, null, 2)}
          </pre>
          {item.images && item.images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {item.images.map((src, i) => (
                <img key={i} src={src} alt="" className="max-h-56 rounded-lg border border-line object-contain" />
              ))}
            </div>
          )}
          {!pending && (
            <pre
              className={`max-h-72 overflow-auto rounded-lg bg-code p-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap ${item.isError ? "text-danger" : ""}`}
            >
              {item.result || "(no output)"}
            </pre>
          )}
        </div>
      </Fold>
    </div>
  );
}

// What Claude is doing right now, with a clock: Thinking · 4 s, Running Bash · 2 s, Writing …
function LiveStatus({ phase }: { phase: { label: string; since: number } | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  const secs = phase ? Math.max(0, Math.floor((Date.now() - phase.since) / 1000)) : 0;
  return (
    <div className="flex items-center gap-2 text-[13px] text-faint" aria-live="polite">
      <span className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-pulse rounded-full bg-ginger-fill" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </span>
      <span className="text-soft">{phase?.label ?? "Working"}</span>
      <span className="tabular">· {secs} s</span>
    </div>
  );
}

export function Composer({
  folder,
  folderEditable,
  onFolder,
  model,
  busy,
  disabledReason,
  placeholder,
  onSend,
  onStop,
  auth,
  authOptions,
  onAuth,
  models,
  modelChoice,
  onModel,
  args,
  onArgs,
  attach = "blocks",
}: {
  folder: string;
  folderEditable: boolean;
  onFolder: (f: string) => void;
  model?: string;
  busy: boolean;
  disabledReason?: string;
  placeholder: string;
  onSend: (text: string, attachments?: { path: string; mediaType: string }[]) => void;
  onStop: () => void;
  auth?: string;
  authOptions?: AuthOptions | null;
  onAuth?: (a: string) => void;
  models?: ModelOption[] | null;
  modelChoice?: string;
  onModel?: (m: string) => void;
  args?: string;
  onArgs?: (a: string) => void;
  attach?: "blocks" | "path"; // chat: images as content blocks; terminal: the staged path typed into the draft (Heeler)
}) {
  const [showArgs, setShowArgs] = useState(Boolean(args));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<(Attachment & { preview?: string })[]>([]);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const addFiles = async (list: File[]) => {
    for (const f of list) {
      setUploading((n) => n + 1);
      setUploadError(null);
      try {
        const a = await upload(f);
        if (attach === "path") setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${a.path} `);
        else setFiles((xs) => [...xs, { ...a, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }]);
      } catch (e) {
        setUploadError(`${f.name}: ${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const send = () => {
    const t = text.trim();
    if ((!t && !files.length) || busy || disabledReason || uploading) return;
    onSend(t || "(see attachment)", files.map((f) => ({ path: f.path, mediaType: f.mediaType })));
    setText("");
    setFiles([]);
  };

  return (
    <div className="@container shrink-0 px-6 pb-5">
      <div className="mx-auto max-w-[760px] rounded-2xl border border-line bg-bg shadow-[0_6px_24px_-12px_rgb(0_0_0/0.18)] focus-within:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-[12.5px] text-soft">
          <FolderOpen size={14} className="shrink-0" />
          {folderEditable ? (
            <input
              value={folder}
              onChange={(e) => onFolder(e.target.value)}
              placeholder="~/path/to/project"
              aria-label="Project folder for the new session"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-ink outline-none placeholder:text-faint"
            />
          ) : (
            <span className="truncate font-mono text-[12px]" title={folder}>
              {shortPath(folder) || "~"}
            </span>
          )}
          <span className="ml-auto shrink-0 text-faint">{folderEditable ? "New session folder" : "Session folder"}</span>
        </div>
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
          <span className="flex items-center gap-1.5 pl-1" title="Tools that need permission are denied for now">
            <Lock size={13} /> <span className="@max-2xl:hidden">Default permissions</span>
          </span>
          {authOptions && onAuth && <AuthPicker value={auth ?? "server"} options={authOptions} onChange={onAuth} />}
          {onModel ? (
            <Picker
              className="ml-auto"
              ariaLabel="Model"
              title={model ? `Last answer: ${model}` : "Model"}
              icon={<Cpu size={13} />}
              width={320}
              value={modelChoice ?? ""}
              onChange={onModel}
              label={modelChoice ? modelLabel(modelChoice, models) : model ? `Default (${model})` : "Default model"}
              options={[
                { value: "", label: "Default", hint: model ?? undefined, note: "Whatever this bot, Settings or Claude Code picks" },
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
            <span className="ml-auto truncate tabular">{model ?? "Claude Code default model"}</span>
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
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ginger-fill text-ginger-ink transition-colors hover:bg-[#f09a45] disabled:bg-raise disabled:text-faint"
            >
              <ArrowUp size={18} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>
      <p className="mx-auto mt-2 max-w-[760px] text-center text-[12px] text-faint @max-2xl:hidden">
        Claude Code · runs on this computer · Shift + Enter for a new line
      </p>
    </div>
  );
}

// Which credentials the Claude Code process gets: the server's own env, the folder's .envrc (direnv),
// or one of the `maw token` names kept in pass under claude/. Values never reach the browser.
function AuthPicker({ value, options, onChange }: { value: string; options: AuthOptions; onChange: (a: string) => void }) {
  const f = options.folder;
  const folderLabel =
    f.status === "allowed"
      ? `Folder .envrc${f.token ? ` (${f.token})` : f.hasClaudeAuth ? "" : " (no token)"}`
      : f.status === "blocked"
        ? "Folder .envrc (blocked)"
        : null;
  return (
    <Picker
      className="shrink"
      ariaLabel="Credentials"
      title={f.message ?? "Credentials for this folder"}
      icon={<KeyRound size={13} />}
      width={300}
      value={value}
      onChange={onChange}
      label={value === "server" ? "Server env" : value === "folder" ? (folderLabel ?? "Folder .envrc") : `maw token ${value.slice(6)}`}
      options={[
        { value: "server", label: "Server env", hint: options.server.gateway ?? undefined, note: "The environment purrbot itself started with" },
        ...(folderLabel ? [{ value: "folder", label: folderLabel, disabled: f.status === "blocked", note: f.status === "blocked" ? "Run direnv allow in the folder first" : "This folder's .envrc, through direnv" }] : []),
        ...options.tokens.map((t) => ({ value: `token:${t}`, label: t, group: "maw tokens", note: "Read from pass when the session starts" })),
      ]}
    />
  );
}
