// The conversation view: the scrolling list of messages, the row for each item, images named in a reply, the live status.
import { CircleAlert } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { type Item } from "../lib/transcript";
import { markdown } from "../lib/util";
import { zoom } from "../components/Lightbox";
import { apiUrl } from "../lib/host";
import { PURPLE } from "./look";
import { ApprovalCard, Recall, Thinking, Tool } from "./TranscriptItems";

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
      <div className={`mx-auto flex flex-col px-6 [&>.tool-row+.tool-row]:-mt-3 ${PURPLE ? "max-w-[836px] gap-4 pt-[18px] pb-6" : "max-w-[808px] gap-5 pt-8 pb-10"}`}>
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
        className={`md md-user ml-auto max-w-[85%] bg-user [overflow-wrap:anywhere] ${PURPLE ? "rounded-[18px] px-[18px] py-[11px]" : "rounded-2xl px-4 py-2.5"}`}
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
      <div className={`text-[12.5px] text-faint ${item.mine ? "ml-auto" : ""}`}>[{item.note ?? t("image")}]</div>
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

// What Claude is doing right now, with a clock: Thinking · 4 s, Running Bash · 2 s, Writing …
function LiveStatus({ phase }: { phase: { label: string; since: number } | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, []);
  const secs = phase ? Math.max(0, Math.floor((Date.now() - phase.since) / 1000)) : 0;
  return (
    <div className="flex items-center gap-2 text-[13px] text-faint" aria-live="polite">
      <span className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-pulse rounded-full bg-ginger-fill" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </span>
      <span className="text-soft">{phase?.label ?? t("Working")}</span>
      <span className="tabular">· {secs} s</span>
    </div>
  );
}
