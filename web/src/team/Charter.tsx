// The charter's files, read-only: Classic's CharterFiles (also on the bot page) and the newer looks' CharterView.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, FileArchive, FileCode } from "lucide-react";
import { type Workspace } from "../api";
import { baseName, shortPath } from "../util";
import { apiUrl } from "../host";
import { LOOK } from "../look";
import { MANUAL } from "./shared";

// text, or (a team file that is not text, like an OpenBot import .zip) its kind, size and a download link
export type CharterFile = { path: string; text?: string; kind?: string; size?: number; download?: string };
export const bytes = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// The charter as it is (Nat 2026-11-29: "it should have team charter file display yaml?"): the team file and each
// member's config.yaml, read-only, straight from the charter repo with its HEAD commit. Edits go through git (or Add member).
export function CharterFiles({ wsId, defaultOpen = false, mark }: { wsId: string; defaultOpen?: boolean; mark?: string }) {
  const [d, setD] = useState<{ repo: string; head: string; files: CharterFile[] } | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const box = useRef<HTMLDivElement>(null);
  // the YAML button in the Team header opens it and scrolls here
  useEffect(() => {
    const on = () => {
      setOpen(true);
      setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    };
    addEventListener("purrbot-team-yaml", on);
    return () => removeEventListener("purrbot-team-yaml", on);
  }, []);
  const [sel, setSel] = useState(0);
  // on a bot page: the tab of that member's own file when it has one
  useEffect(() => {
    if (!d || !mark) return;
    const i = d.files.findIndex((f) => f.path.includes(mark));
    if (i >= 0) setSel(i);
  }, [d, mark]);
  useEffect(() => {
    if (!open) return;
    fetch(`/api/workspaces/${wsId}/charter`).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => {});
  }, [wsId, open]);
  return (
    <div className="mt-8 scroll-mt-6" ref={box}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
        <FileCode size={15} /> {open ? "Hide team file (YAML)" : "Show team file (YAML)"}
      </button>
      {open && d && (
        <div className="mt-2 overflow-hidden rounded-xl border border-line">
          <p className="border-b border-line bg-side px-3 py-1.5 font-mono text-[11.5px] text-faint">
            {d.repo} · {d.head}
          </p>
          <div className="flex flex-wrap gap-1 border-b border-line px-2 py-1.5">
            {d.files.map((f, i) => (
              <button key={f.path} type="button" onClick={() => setSel(i)} className={`rounded-md px-2 py-0.5 font-mono text-[11.5px] ${i === sel ? "bg-ink text-bg" : "text-soft hover:text-ink"}`}>
                {f.path}
              </button>
            ))}
          </div>
          {d.files[sel]?.download ? (
            <div className="flex flex-wrap items-center gap-3 px-4 py-4 text-[13px] text-soft">
              <FileArchive size={16} className="text-faint" />
              <span>
                {d.files[sel].kind} file · {bytes(d.files[sel].size)}
              </span>
              <a href={apiUrl(d.files[sel].download!)} download className="rounded-lg border border-line px-2.5 py-1 text-[12.5px] text-ink hover:bg-raise">
                Download
              </a>
              <span className="text-[12px] text-faint">Not text, so it is not shown here.</span>
            </div>
          ) : (
            <pre className="max-h-[420px] overflow-auto px-4 py-3 font-mono text-[12px] leading-[1.55] text-soft">{d.files[sel]?.text ?? ""}</pre>
          )}
        </div>
      )}
    </div>
  );
}

// YAML in the designs' three tones: keys quiet, values in ink, comments the faintest
export function Yaml({ text }: { text: string }) {
  const P = LOOK === "purple";
  const key = P ? "text-soft" : "text-mute";
  const note = P ? "text-[#9a9bad] dark:text-hint" : "text-hint";
  return (
    <>
      {text.split("\n").map((line, i) => {
        // a comment starts at "#" at the start of the line or after a space
        const at = line.search(/(^|\s)#/);
        const code = at < 0 ? line : line.slice(0, at);
        const m = code.match(/^(\s*(?:-\s+)?)([^\s#:][^:]*:)(?=\s|$)(.*)$/) ?? code.match(/^(\s*-\s+)()(.*)$/);
        return (
          <span key={i}>
            {i > 0 && "\n"}
            {m ? (
              <>
                <span className={key}>
                  {m[1]}
                  {m[2]}
                </span>
                <span className="text-ink">{m[3]}</span>
              </>
            ) : (
              <span className="text-ink">{code}</span>
            )}
            {at >= 0 && <span className={note}>{line.slice(at)}</span>}
          </span>
        );
      })}
    </>
  );
}

// The charter in the newer looks: the team file and each member's file, read-only, beside the HEAD commit. Purple: the
// "Charter" panel (the team file as a pill, the member files in a picker; the add-member form takes its body while it
// is open); the Claude look: a box under the "Team file" link with every file as a tab.
export function CharterView({ ws, wsId, form, footer }: { ws: Workspace; wsId: string; form?: React.ReactNode; footer?: React.ReactNode }) {
  const P = LOOK === "purple";
  const manual = ws.source.type === "manual";
  const [d, setD] = useState<{ repo: string; head: string; files: CharterFile[] } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sel, setSel] = useState(0);
  useEffect(() => {
    if (manual) return;
    let alive = true;
    fetch(`/api/workspaces/${wsId}/charter`)
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => alive && setD(x))
      .catch(() => {})
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [wsId, manual]);
  const f = d?.files[sel];
  const members = d?.files.slice(1) ?? [];
  const hash = d?.head.split(" ")[0] ?? "";
  const head = /^[0-9a-f]{7,40}$/.test(hash) ? hash : (d?.head ?? "");
  const content = manual ? (
    <p className="text-[12.5px] leading-[18px] text-soft">{MANUAL}</p>
  ) : !loaded ? (
    <p className="text-[12.5px] leading-[18px] text-faint">Reading the charter…</p>
  ) : !f ? (
    <p className="text-[12.5px] leading-[18px] text-faint">No team file to show.</p>
  ) : f.download ? (
    <div className="flex flex-wrap items-center gap-3 text-[13px] text-soft">
      <FileArchive size={16} className="text-faint" />
      <span>
        {f.kind} file · {bytes(f.size)}
      </span>
      <a href={apiUrl(f.download)} download className="rounded-lg border border-line px-2.5 py-1 text-[12.5px] text-ink hover:bg-raise">
        Download
      </a>
      <span className="text-[12px] text-faint">Not text, so it is not shown here.</span>
    </div>
  ) : (
    <pre className="font-mono text-[12px] leading-[19px] whitespace-pre">
      <Yaml text={f.text ?? ""} />
    </pre>
  );

  if (P)
    return (
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex items-center gap-2 border-b border-raise px-4 py-3">
          <p className="shrink-0 text-[15px] leading-5 font-semibold">Charter</p>
          <p className="min-w-0 flex-1 truncate font-mono text-[11.5px] leading-[15px] text-faint" title={d ? `${d.repo} · ${d.head}` : undefined}>
            {head}
          </p>
          {d && d.files.length > 0 && !form && (
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" onClick={() => setSel(0)} className={`rounded-[22px] px-3 py-[5px] text-[12px] leading-[15px] ${sel === 0 ? "bg-ink font-bold text-bg" : "font-medium text-soft hover:bg-select"}`}>
                {baseName(d.files[0].path)}
              </button>
              {members.length > 0 && (
                <label className={`relative flex items-center gap-1 rounded-[22px] px-2.5 py-[5px] text-[12px] leading-[15px] ${sel > 0 ? "bg-ink font-bold text-bg" : "font-medium text-soft hover:bg-select"}`}>
                  {sel > 0 ? d.files[sel].path.replace(/^oracles\//, "") : `${members.length} member file${members.length === 1 ? "" : "s"}`}
                  <ChevronDown size={11} strokeWidth={2.4} className="shrink-0" />
                  <select value={sel > 0 ? String(sel) : ""} onChange={(e) => setSel(Number(e.target.value))} aria-label="Show a member's file" className="absolute inset-0 cursor-pointer opacity-0">
                    <option value="" disabled>
                      Member files
                    </option>
                    {members.map((x, i) => (
                      <option key={x.path} value={i + 1}>
                        {x.path}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
        {form ? (
          <div className="p-4">{form}</div>
        ) : (
          // the file scrolls inside the panel and never makes the row taller
          <div className="relative min-h-[120px] flex-1 bg-bg/50">
            <div className="absolute inset-0 overflow-auto px-4 py-3">{content}</div>
          </div>
        )}
        {!form && footer}
      </div>
    );
  return (
    <div className="overflow-hidden rounded-[14px] border border-line bg-card">
      <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
        <p className="shrink-0 text-[14px] leading-[18px] font-medium">Team file</p>
        <p className="min-w-0 flex-1 truncate font-mono text-[11.5px] leading-[15px] text-faint" title={d ? `${d.repo} · ${d.head}` : undefined}>
          {d ? `${shortPath(d.repo)} · ${d.head}` : ""}
        </p>
      </div>
      {d && d.files.length > 1 && (
        <div className="flex flex-wrap gap-1 border-b border-line px-3 py-2">
          {d.files.map((x, i) => (
            <button key={x.path} type="button" onClick={() => setSel(i)} className={`rounded-md px-2 py-0.5 font-mono text-[11.5px] leading-4 ${i === sel ? "bg-select text-ink" : "text-mute hover:text-ink"}`}>
              {x.path}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[420px] overflow-auto px-4 py-3">{content}</div>
    </div>
  );
}
