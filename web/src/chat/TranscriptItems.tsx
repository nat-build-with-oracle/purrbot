// The richer transcript rows: approval cards, recalled notes, thinking and tool boxes, and the fold they open with.
import { BookMarked, Brain, Check, ChevronRight, Lock, X } from "lucide-react";
import { answerApproval } from "../lib/api";
import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { type Item, toolSummary } from "../lib/transcript";
import { zoom } from "../components/Lightbox";
import { apiUrl } from "../lib/host";
import { PURPLE } from "./look";

// Claude Code asks before a tool call (Ask me): Allow once, Always allow this tool for the session, or Deny.
export function ApprovalCard({ item }: { item: Extract<Item, { kind: "approval" }> }) {
  const [state, setState] = useState(item.state);
  useEffect(() => {
    setState(item.state);
  }, [item.state]);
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
            {state === "allowed" ? <><Check size={13} /> {t("Allowed")}</> : <><X size={13} /> {t("Denied")}</>}
          </span>
        )}
      </div>
      {state === "waiting" && (
        <>
          <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-code p-2.5 font-mono text-[12px] whitespace-pre-wrap">{JSON.stringify(item.input, null, 2)}</pre>
          {item.forAdmin ? (
            <p className="mt-2.5 text-[13px] leading-[18px] text-soft">{t("Commands, edits and reading outside your chat's folder are allowed by an admin of this purrbot. This waits for one.")}</p>
          ) : (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => answer(true)} className="rounded-full bg-ginger-fill px-4 py-1.5 text-[13px] font-semibold text-ginger-ink hover:bg-ginger-hover">
              {t("Allow")}
            </button>
            <button type="button" onClick={() => answer(true, true)} className="rounded-full border border-line px-4 py-1.5 text-[13px] font-medium hover:bg-side">
              {t("Always allow @tool", { "@tool": item.tool })}
            </button>
            <button type="button" onClick={() => answer(false)} className="rounded-full px-4 py-1.5 text-[13px] text-danger hover:bg-side">
              {t("Deny")}
            </button>
          </div>
          )}
        </>
      )}
    </div>
  );
}

// What the bot remembered for this message: its brain searched by meaning before the turn (maw brain).
export function Recall({ item }: { item: Extract<Item, { kind: "recall" }> }) {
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
        {n ? (n === 1 ? t("Remembered 1 note") : t("Remembered @n notes", { "@n": n })) : t("Nothing in memory for this")}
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
export function Thinking({ text, live = false }: { text: string; live?: boolean; latest?: boolean }) {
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
        <span className="shrink-0">{live ? t("Thinking…") : t("Thinking")}</span>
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

export function Tool({ item, latest = false }: { item: Extract<Item, { kind: "tool" }>; latest?: boolean }) {
  const [manual, setManual] = useState<boolean | null>(null); // a click wins over the automatic open/fold
  const open = manual ?? latest;
  const peek = manual === null; // opened by the turn, not by a click: a fixed-height peek at the newest output
  const pending = item.result === undefined;
  const peekText = pending ? toolSummary(item.name, item.input) : (item.result || t("(no output)"));
  const peekRef = useFollow(peekText, peek && open);
  const readPath = item.name === "Read" ? String((item.input as { file_path?: string } | undefined)?.file_path ?? "") : "";
  const readImage = readPath && /\.(png|jpe?g|gif|webp)$/i.test(readPath) && !item.isError ? { path: readPath, src: apiUrl(`/api/file?path=${encodeURIComponent(readPath)}`) } : null;
  return (
    <div className={`tool-row border border-line text-[13px] ${PURPLE ? "rounded-[10px] bg-card" : "rounded-xl bg-bg"}`}>
      <button
        type="button"
        onClick={() => setManual(!open)}
        aria-expanded={open}
        className={`flex w-full items-center gap-2.5 text-left hover:bg-side ${PURPLE ? "h-10 rounded-[10px] px-3.5" : "rounded-xl px-3 py-2"}`}
      >
        <span
          className={`shrink-0 rounded-full ${PURPLE ? "size-[7px]" : "size-1.5"} ${pending ? "animate-pulse bg-ginger-fill" : item.isError ? "bg-danger" : PURPLE ? "bg-[#198154] dark:bg-[#5fc48a]" : "bg-[#4cae6a]"}`}
        />
        <span className={`shrink-0 ${PURPLE ? "text-[14px] leading-[18px] font-semibold" : "font-medium"}`}>{item.name}</span>
        <span className={`min-w-0 truncate font-mono text-[12px] ${PURPLE ? "leading-4 text-soft" : "text-faint"}`}>{toolSummary(item.name, item.input)}</span>
        {!PURPLE && <ChevronRight size={14} className={`ml-auto shrink-0 text-faint transition-transform duration-150 ${open ? "rotate-90" : ""}`} />}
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
              {item.result || t("(no output)")}
            </pre>
          )}
        </div>
      </Fold>
    </div>
  );
}
