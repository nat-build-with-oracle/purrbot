// The blocks of a bot page in the newer looks: soul, Awaken again and the team file.
import { Download, FileArchive, FileText } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Workspace } from "../api";
import { AwakenAgain } from "../AwakenAgain";
import { shortPath } from "../util";
import { apiUrl } from "../host";
import { PURPLE, BotBlock } from "./siteParts";

// The soul, a few lines until asked for all of it (Purple: Show all; the Claude look: a click on the text, and Edit
// opens Bot settings)
export function SoulBlock({ soul, onEdit }: { soul: string; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = text.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [soul, open]);
  if (PURPLE)
    return (
      <BotBlock
        title="Soul"
        note="added to Claude Code's system prompt"
        className="gap-2.5"
        action={
          long && (
            <button type="button" onClick={() => setOpen(!open)} className="shrink-0 text-[13px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger">
              {open ? "Show less" : "Show all"}
            </button>
          )
        }
      >
        <p ref={text} className={`text-[14px] leading-[22px] whitespace-pre-wrap text-soft ${open ? "" : "line-clamp-4"}`}>
          {soul}
        </p>
      </BotBlock>
    );
  const flip = () => long && setOpen(!open);
  return (
    <BotBlock
      title="Soul"
      className="gap-2.5"
      action={
        <button type="button" onClick={onEdit} title="Change it in Bot settings" className="text-[13px] leading-4 text-mute hover:text-ink">
          Edit
        </button>
      }
    >
      <p
        ref={text}
        role={long ? "button" : undefined}
        tabIndex={long ? 0 : undefined}
        aria-expanded={long ? open : undefined}
        title={long ? (open ? "Show less" : "Show all") : undefined}
        onClick={flip}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip())}
        className={`text-[13.5px] leading-[21px] whitespace-pre-wrap text-soft ${open ? "" : "line-clamp-4"}`}
      >
        {soul}
      </p>
      <p className="text-[12.5px] leading-4 text-faint">Added to Claude Code's system prompt on every turn</p>
    </BotBlock>
  );
}

// "Awaken again" and what it does (the button and its scene are AwakenAgain's)
export function AwakenBlock(props: React.ComponentProps<typeof AwakenAgain>) {
  return (
    <BotBlock grow className="gap-2.5">
      <div className="self-start">
        <AwakenAgain {...props} />
      </div>
      <p className={`text-[12.5px] leading-[18px] ${PURPLE ? "text-soft" : "text-faint"}`}>
        Reads its soul, asks what changed, adds a Growth section and rebuilds its brain. Nothing is rewritten.
      </p>
    </BotBlock>
  );
}

type TeamFile = { path: string; text?: string; kind?: string; size?: number; download?: string };
const sizeOf = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// The team file this bot came from (the same read-only charter API as TeamPage's CharterFiles): an OpenBot .zip to
// download, or the YAML as it is. A charter has several files: the bot's own config.yaml is picked first.
export function TeamFileBlock({ ws, mark }: { ws: Workspace; mark: string }) {
  const [d, setD] = useState<{ repo: string; head: string; files: TeamFile[] } | null | "failed">(null);
  const [sel, setSel] = useState(0);
  const [hide, setHide] = useState(false);
  const [text, setText] = useState(false);
  useEffect(() => {
    fetch(`/api/workspaces/${ws.id}/charter`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x: { repo: string; head: string; files: TeamFile[] }) => {
        setD(x);
        setSel(Math.max(0, x.files.findIndex((f) => f.path.includes(mark))));
      })
      .catch(() => setD("failed"));
  }, [ws.id, mark]);
  const charter = ws.source.type === "charter";
  const source = charter ? "team charter" : ws.source.type === "openbot" ? "OpenBot import" : "team file";
  const f = d && d !== "failed" ? d.files[sel] : undefined;
  const ext = f?.path.match(/\.(ya?ml|json|toml|md|txt)$/i)?.[1].toLowerCase().replace("yml", "yaml");
  const meta = f ? (f.download ? `${f.kind} file · ${sizeOf(f.size)}` : `${ext ?? "text"} file · ${sizeOf(new Blob([f.text ?? ""]).size)}`) : "";
  const action = f?.download ? (
    <a
      href={apiUrl(f.download)}
      download
      className={
        PURPLE
          ? "flex shrink-0 items-center gap-[7px] rounded-[22px] border border-[#dcddeb] bg-card px-[15px] py-2 text-[13px] leading-4 font-semibold hover:bg-select dark:border-line"
          : "flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg bg-ginger-fill px-[11px] text-[13px] leading-4 font-medium text-ginger-ink hover:bg-ginger-hover"
      }
    >
      <Download size={PURPLE ? 14 : 13} strokeWidth={PURPLE ? 2 : 1.8} /> Download
    </a>
  ) : (
    f && (
      <button
        type="button"
        onClick={() => setText(!text)}
        aria-expanded={text}
        className={
          PURPLE
            ? "shrink-0 rounded-[22px] border border-[#dcddeb] bg-card px-[15px] py-2 text-[13px] leading-4 font-semibold hover:bg-select dark:border-line"
            : "flex h-[30px] shrink-0 items-center rounded-lg border border-select px-[11px] text-[13px] leading-4 hover:bg-raise"
        }
      >
        {text ? "Hide" : "View"}
      </button>
    )
  );
  const body =
    d === "failed" ? (
      <p className="text-[12.5px] leading-[18px] text-faint">Could not read the team file: it is not where the workspace says it is.</p>
    ) : !d ? (
      <p className="text-[12.5px] leading-[18px] text-faint">Reading the team file…</p>
    ) : (
      <>
        {d.files.length > 1 && (
          <select
            value={sel}
            onChange={(e) => (setSel(Number(e.target.value)), setText(false))}
            aria-label="Team file"
            className={`w-full bg-field font-mono text-[12px] text-soft outline-none ${PURPLE ? "rounded-xl border border-[#dcddeb] px-3 py-2 dark:border-line" : "h-8 rounded-lg border border-select px-2.5"}`}
          >
            {d.files.map((x, i) => (
              <option key={x.path} value={i}>
                {x.path}
              </option>
            ))}
          </select>
        )}
        {f && (
          <div className={PURPLE ? "flex items-center gap-3.5 rounded-xl bg-bg p-3" : "flex items-center gap-3 rounded-xl border border-raise bg-card p-3"}>
            <span className={PURPLE ? "grid size-10 shrink-0 place-items-center rounded-[10px] bg-select text-ginger" : "grid size-[38px] shrink-0 place-items-center rounded-[9px] bg-raise text-ink/90"}>
              {f.download ? <FileArchive size={20} strokeWidth={1.6} /> : <FileText size={20} strokeWidth={1.6} />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span title={f.path} className={PURPLE ? "truncate font-mono text-[13px] leading-[17px]" : "truncate text-[14px] leading-[18px] font-medium"}>
                {f.path.split("/").pop()}
              </span>
              <span className={PURPLE ? "text-[13px] leading-4 font-medium text-soft" : "text-[12.5px] leading-4 text-mute"}>{meta}</span>
            </span>
            {action}
          </div>
        )}
        {f && !f.download && text && <pre className="max-h-[320px] overflow-auto rounded-xl border border-line bg-code px-3.5 py-3 font-mono text-[12px] leading-[1.55] text-soft">{f.text}</pre>}
        <p className={`text-[12.5px] leading-[18px] ${PURPLE ? "text-soft" : "text-faint"}`}>
          {f?.download
            ? PURPLE
              ? "A zip is never printed as text. A YAML team file opens here, read-only."
              : "A zip is not text, so it is never printed here. YAML and JSON files open as text."
            : charter
              ? `Read-only, as it is in the charter repo ${shortPath(d.repo)}${d.head ? ` · ${d.head}` : ""}.`
              : "Read-only, as it is in the team file."}
        </p>
      </>
    );
  if (PURPLE)
    return (
      <BotBlock title="Team file" note={`this bot came from ${charter ? "the team charter" : ws.source.type === "openbot" ? "an OpenBot import" : "a team file"}`}>
        {body}
      </BotBlock>
    );
  return (
    <BotBlock
      title="Team file"
      note={source}
      action={
        <button type="button" onClick={() => setHide(!hide)} aria-expanded={!hide} className="text-[13px] leading-4 text-mute hover:text-ink">
          {hide ? "Show" : "Hide"}
        </button>
      }
    >
      {!hide && body}
    </BotBlock>
  );
}
