import { ArrowUp, BookMarked, Brain, Check, ChevronRight, CircleAlert, Cpu, FileText, FolderOpen, KeyRound, Lock, Paperclip, ShieldOff, SlidersHorizontal, Square, Workflow, X } from "lucide-react";
import { answerApproval, type Attachment, type AuthOptions, type ModelOption, type Permission, upload } from "./api";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Item, toolSummary } from "./transcript";
import { markdown, shortPath } from "./util";
import { zoom } from "./Lightbox";
import { Picker } from "./ui";
import { apiUrl } from "./host";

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
      <div
        className="md md-user ml-auto max-w-[85%] rounded-2xl bg-user px-4 py-2.5 [overflow-wrap:anywhere]"
        dangerouslySetInnerHTML={{ __html: markdown(item.text, { breaks: true }) }}
      />
    );
  if (item.kind === "assistant")
    return (
      <div>
        <div className="md [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: markdown(item.text) }} />
        <LocalImages text={item.text} />
      </div>
    );
  if (item.kind === "thinking") return <Thinking text={item.text} live={item.live} latest={latest} />;
  if (item.kind === "image")
    return item.src ? (
      <a href={apiUrl(item.src)} onClick={(e) => (e.preventDefault(), zoom(apiUrl(item.src!), item.note))} className={`cursor-zoom-in ${item.mine ? "ml-auto" : ""}`}>
        <img src={apiUrl(item.src)} alt="" className="max-h-80 max-w-[min(480px,85%)] rounded-xl border border-line object-contain" />
      </a>
    ) : (
      <div className={`text-[12.5px] text-faint ${item.mine ? "ml-auto" : ""}`}>[{item.note ?? "image"}]</div>
    );
  if (item.kind === "tool") return <Tool item={item} latest={latest} />;
  if (item.kind === "recall") return <Recall item={item} />;
  if (item.kind === "approval") return <ApprovalCard item={item} />;
  return (
    <div className={`flex items-center gap-2 text-[12.5px] tabular ${item.tone === "error" ? "text-danger" : "text-faint"}`}>
      {item.tone === "error" && <CircleAlert size={14} />}
      {item.text}
    </div>
  );
}

// Images on this computer named in a reply (/tmp/fbpost.png, ~/Downloads/x.jpg): shown under it, click for full size
function LocalImages({ text }: { text: string }) {
  const paths = [...new Set([...text.matchAll(/(?:^|[\s`(\[])((?:~|\/)[^\s`)\]'"<>]+?\.(?:png|jpe?g|gif|webp|avif))(?=$|[\s`)\],.:;!?])/gim)].map((m) => m[1]))].slice(0, 12);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const shown = paths.filter((p) => !broken.has(p));
  if (!shown.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {shown.map((p) => {
        const src = apiUrl(`/api/file?path=${encodeURIComponent(p)}`);
        return (
          <a key={p} href={src} onClick={(e) => (e.preventDefault(), zoom(src, p))} title={p} className="group block cursor-zoom-in overflow-hidden rounded-xl border border-line bg-side">
            <img src={src} alt={p} onError={() => setBroken((b) => new Set(b).add(p))} className="max-h-56 max-w-[min(360px,80vw)] object-contain transition-transform duration-200 group-hover:scale-[1.02]" />
            <span className="block truncate px-2 py-1 font-mono text-[11px] text-faint">{p}</span>
          </a>
        );
      })}
    </div>
  );
}

// Claude Code asks before a tool call (Ask me): Allow once, Always allow this tool for the session, or Deny.
function ApprovalCard({ item }: { item: Extract<Item, { kind: "approval" }> }) {
  const [state, setState] = useState(item.state);
  useEffect(() => setState(item.state), [item.state]);
  const answer = (allow: boolean, always = false) => {
    setState(allow ? "allowed" : "denied");
    answerApproval(item.id, allow, always).catch(() => setState("waiting"));
  };
  const summary = toolSummary(item.tool, item.input);
  return (
    <div className={`rounded-xl border p-3 text-[13px] ${state === "waiting" ? "border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))] bg-[color-mix(in_oklab,var(--ginger-fill)_7%,var(--bg))]" : "border-line"}`}>
      <div className="flex items-center gap-2">
        <Lock size={13} className="text-ginger" />
        <span className="font-semibold">{item.tool}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-soft">{summary}</span>
        {state !== "waiting" && (
          <span className={`flex shrink-0 items-center gap-1 text-[12px] ${state === "allowed" ? "text-[#3f9a5a]" : "text-danger"}`}>
            {state === "allowed" ? <><Check size={13} /> Allowed</> : <><X size={13} /> Denied</>}
          </span>
        )}
      </div>
      {state === "waiting" && (
        <>
          <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-code p-2.5 font-mono text-[12px] whitespace-pre-wrap">{JSON.stringify(item.input, null, 2)}</pre>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => answer(true)} className="rounded-full bg-ginger-fill px-4 py-1.5 text-[13px] font-semibold text-ginger-ink hover:bg-ginger-hover">
              Allow
            </button>
            <button type="button" onClick={() => answer(true, true)} className="rounded-full border border-line px-4 py-1.5 text-[13px] font-medium hover:bg-side">
              Always allow {item.tool}
            </button>
            <button type="button" onClick={() => answer(false)} className="rounded-full px-4 py-1.5 text-[13px] text-danger hover:bg-side">
              Deny
            </button>
          </div>
        </>
      )}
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
const ENGINE_LABEL: Record<string, string> = { "": "Engine: default", pool: "SDK pool", oneshot: "SDK one-shot", cli: "claude -p", omp: "omp" };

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
  const readPath = item.name === "Read" ? String((item.input as { file_path?: string } | undefined)?.file_path ?? "") : "";
  const readImage = readPath && /\.(png|jpe?g|gif|webp)$/i.test(readPath) && !item.isError ? { path: readPath, src: apiUrl(`/api/file?path=${encodeURIComponent(readPath)}`) } : null;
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
      {readImage && (
        // the picture the bot just looked at (Read of an image file): shown here too, click to zoom
        <div className="border-t border-line px-3 py-2">
          <a href={readImage.src} onClick={(e) => (e.preventDefault(), zoom(readImage.src, readImage.path))} title={readImage.path} className="inline-block cursor-zoom-in">
            <img src={readImage.src} alt="" loading="lazy" className="max-h-64 max-w-full rounded-lg border border-line object-contain" />
          </a>
        </div>
      )}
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
                <img key={i} src={apiUrl(src)} alt="" onClick={() => zoom(apiUrl(src))} className="max-h-56 cursor-zoom-in rounded-lg border border-line object-contain" />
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
  queued = [],
  onUnqueue,
  permission,
  onPermission,
  footer,
  status,
  engine,
  onEngine,
}: {
  status?: React.ReactNode;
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
  queued?: string[]; // messages waiting for the running turn to end
  onUnqueue?: (i: number) => void;
  permission?: Permission;
  onPermission?: (p: Permission) => void;
  footer?: React.ReactNode; // a line of session actions under the composer (herdr)
  engine?: string; // "" = Settings' engine; pool | oneshot | cli | omp
  onEngine?: (e: string) => void; // absent: fixed (an omp session stays omp)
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
    if ((!t && !files.length) || disabledReason || uploading) return;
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
          {authOptions && onAuth && <AuthPicker value={auth ?? "server"} options={authOptions} onChange={onAuth} />}
          {engine !== undefined &&
            (onEngine ? (
              <Picker
                ariaLabel="Engine"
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
      <div className="mx-auto mt-2 flex max-w-[760px] items-center justify-center gap-3 text-[12px] text-faint">
        <span className="@max-2xl:hidden">Claude Code · runs on this computer · Shift + Enter for a new line</span>
        {footer}
      </div>
    </div>
  );
}

// Which credentials the Claude Code process gets: the server's own env, the folder's .envrc (direnv),
// or one of the `maw token` names kept in pass under claude/. Values never reach the browser.
// where a turn really goes, said in words: a gateway host ("api.z.ai") or Claude itself (null = its own login)
const dest = (gateway: string | null | undefined) => (gateway ? (gateway.includes("z.ai") ? "Z.ai (GLM)" : gateway) : "Claude");

function AuthPicker({ value, options, onChange }: { value: string; options: AuthOptions; onChange: (a: string) => void }) {
  const f = options.folder;
  const folderLabel =
    f.status === "allowed"
      ? `Folder .envrc${f.token ? ` (${f.token})` : f.hasClaudeAuth ? "" : " (no token)"}`
      : f.status === "blocked"
        ? "Folder .envrc (blocked)"
        : null;
  const serverTo = dest(options.server.gateway);
  const folderTo = dest(f.gateway);
  return (
    <Picker
      className="shrink"
      ariaLabel="Credentials"
      title={f.message ?? "Credentials for this folder, and where its turns go"}
      icon={<KeyRound size={13} />}
      width={330}
      value={value}
      onChange={onChange}
      label={
        value === "server"
          ? `Server env → ${serverTo}`
          : value === "folder"
            ? `${folderLabel ?? "Folder .envrc"} → ${folderTo}`
            : value.startsWith("provider:")
              ? (options.providers ?? []).find((p) => `provider:${p.id}` === value)?.name ?? value.slice(9)
              : `Claude · ${value.slice(6)}`
      }
      options={[
        { value: "server", label: `Server env → ${serverTo}`, hint: options.server.gateway ?? undefined, note: "The environment purrbot itself started with" },
        ...(folderLabel
          ? [{ value: "folder", label: `${folderLabel} → ${folderTo}`, disabled: f.status === "blocked", note: f.status === "blocked" ? "Run direnv allow in the folder first" : f.hasClaudeAuth && !f.gateway ? "This folder's own Claude login; the server's gateway is dropped" : "This folder's .envrc, through direnv" }]
          : []),
        ...options.tokens.map((t) => ({ value: `token:${t}`, label: `Claude · ${t}`, group: "maw tokens", note: "A Claude subscription token from pass; the server's gateway is dropped" })),
        ...(options.providers ?? []).map((p) => ({ value: `provider:${p.id}`, label: p.name, hint: p.host, group: "Providers", note: "Settings → Providers: its own door, key from pass, its own models" })),
      ]}
    />
  );
}

// What really runs this session now, like Claude Code's own statusline (Nat 2026-11-29: "can you show current like
// this"): when a herdr pane holds the session, that pane's bottom lines (its model, context, account) — the composer's
// pickers do not apply there, the message is typed into the pane; otherwise the last turn's proof (engine → where, model).
type SessionStatusData =
  | { kind: "pane"; hsession: string; pane: string; status: string; lines: string[] }
  | { kind: "turn"; engine: string | null; dest: string | null; model: string | null; creds: string[]; ctx?: number | null };
export function SessionStatus({ id }: { id: string }) {
  const [st, setSt] = useState<SessionStatusData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch(`/api/sessions/${id}/status`).then((r) => (r.ok ? r.json() : null)).then((d) => alive && setSt(d)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [id]);
  if (!st) return null;
  if (st.kind === "pane")
    return (
      <div className="mx-auto mt-2 max-w-[760px] overflow-x-auto rounded-xl border border-line bg-side px-3 py-2 font-mono text-[11.5px] leading-[1.55] text-soft" title={`herdr ${st.hsession} ${st.pane} · the pane's own status line`}>
        {st.lines.map((l, i) => (
          <div key={i} className="whitespace-pre">{l.replace(/\\~/g, "~")}</div>
        ))}
      </div>
    );
  if (!st.engine && !st.model) return null;
  return (
    <div className="mx-auto mt-2 max-w-[760px] break-words rounded-xl border border-line bg-side px-3 py-1.5 font-mono text-[11.5px] text-soft" title="the last turn of this session, as purrbot ran it (Proof)">
      📡 {id.slice(0, 8)} • {st.model ?? "?"} • {st.engine ?? "?"} → {st.dest ?? "?"} · 🔐 {st.creds.includes("CLAUDE_CODE_OAUTH_TOKEN") ? "Claude token" : st.creds.includes("ANTHROPIC_AUTH_TOKEN") ? "provider key" : st.creds.includes("ANTHROPIC_API_KEY") ? "API key" : "Claude login"}
      {st.ctx ? ` · ctx ${Math.round(st.ctx / 1000)}k` : ""}
    </div>
  );
}
