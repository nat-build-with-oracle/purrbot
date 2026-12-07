// Your data (Nat 2026-12-02: "เรื่องสำคัญคือเรื่องการเป็นเจ้าของข้อมูลเองของทั้งระบบ"): everything purrbot keeps is a
// plain file on this machine. This page says what, where and how big, and downloads all of it as one JSON file.
// The newer looks follow their Paper designs: Purple a table under the Settings | Your data | Proof tabs, the Claude
// look a quiet list with the machine the files live on.
import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Check, Copy, Download, HardDrive, Upload } from "lucide-react";
import { copyText, shortPath } from "./util";
import { apiUrl, backend, hosted } from "./host";
import { LOOK, NEW_FRAME } from "./look";
import { SettingsTabs } from "./SettingsPage";

type Row = { what: string; path: string; files: number; bytes: number };
type Imported = { workspaces: number; rooms: number; messages?: number; tasks: number; kept: number };
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);
const count = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
// what an import added, said three ways: Classic's words as they were, the Claude look's full sentence, Purple's pill
const said = {
  classic: (d: Imported) => `Added ${d.workspaces} workspaces, ${d.rooms} rooms, ${d.messages ?? 0} new messages in rooms you already had, ${d.tasks} tasks · ${d.kept} already here, unchanged`,
  full: (d: Imported) =>
    `Added ${count(d.workspaces, "workspace")}, ${count(d.rooms, "room")}, ${count(d.messages ?? 0, "new message")} in rooms you already had, ${count(d.tasks, "task")} · ${d.kept} already here, unchanged`,
  short: (d: Imported) => {
    const added = ([[d.workspaces, "workspace"], [d.rooms, "room"], [d.messages ?? 0, "new message"], [d.tasks, "task"]] as const).filter(([n]) => n > 0).map(([n, w]) => count(n, w));
    return added.length ? `Added ${added.join(", ")}` : `Nothing new · ${d.kept} already here`;
  },
};
// "Settings (providers, defaults; keys stay in pass)": Purple shows the part in brackets quieter, after a dot
const split = (what: string) => {
  const m = /^(.*?) \((.*)\)$/.exec(what);
  return m ? { name: m[1], aside: m[2] } : { name: what, aside: "" };
};

export function DataPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState<{ ok: true; d: Imported } | { ok: false; error: string } | null>(null);
  const [machine, setMachine] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/data").then((r) => r.json()).then(setRows);
    // the Claude look names the machine the files are on
    if (NEW_FRAME && LOOK !== "purple")
      fetch("/api/info")
        .then((r) => r.json())
        .then((i: { machine?: string }) => setMachine(i.machine ?? null))
        .catch(() => {});
  }, []);
  const importFile = (
    <input
      type="file"
      accept="application/json,.json"
      className="hidden"
      onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const r = await fetch("/api/data/import", { method: "POST", headers: { "content-type": "application/json" }, body: await f.text() });
        const d = await r.json();
        setNote(r.ok ? { ok: true, d } : { ok: false, error: d.error ?? `HTTP ${r.status}` });
        e.target.value = "";
      }}
    />
  );

  if (!NEW_FRAME)
    return (
      <div className="mx-auto w-full max-w-[900px] flex-1 overflow-y-auto px-6 py-6">
        <h2 className="mb-1 flex items-center gap-2 text-[18px] font-semibold">
          <HardDrive size={18} /> Your data
        </h2>
        <p className="mb-5 text-[13.5px] text-soft">Everything purrbot keeps is a plain file on this machine: no cloud database, nothing to sign in to. Copy it, back it up, read it with any tool, or build something new on it.</p>
        <div className="mb-5 divide-y divide-line rounded-xl border border-line">
          {(rows ?? []).map((r) => (
            <div key={r.path} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium">{r.what}</div>
                <code className="block truncate text-[12px] text-faint">{r.path}</code>
              </div>
              <span className="shrink-0 text-[12.5px] text-soft">
                {r.files.toLocaleString()} file{r.files === 1 ? "" : "s"} · {size(r.bytes)}
              </span>
              <button type="button" title="Copy path" className="rounded p-1 text-faint hover:bg-raise hover:text-ink" onClick={() => void copyText(r.path)}>
                <Copy size={13} />
              </button>
            </div>
          ))}
          {!rows && <div className="px-4 py-3 text-[13px] text-faint">reading…</div>}
        </div>
        <a href={apiUrl("/api/data/export")} className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-[13.5px] text-bg">
          <Download size={14} /> Download workspaces, bots, rooms and tasks (JSON)
        </a>
        <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-[13.5px] hover:bg-raise">
          <Upload size={14} /> Import an export
          {importFile}
        </label>
        {note && <p className="mt-3 text-[13px] text-soft">{note.ok ? said.classic(note.d) : note.error}</p>}
        <p className="mt-3 text-[12.5px] text-faint">API keys are never in these files: they stay in pass. Import only adds what is missing (new rooms, new messages in a room you already have, new tasks): nothing here is overwritten or deleted. Conversations are Claude Code's own JSONL transcripts, readable by any tool.</p>
      </div>
    );

  // Purple (lilac), its Paper design: the tabs, "Your data, plain files.", a WHAT / WHERE / FILES / SIZE table, the lime
  // Download beside Import, and what an import added as a green pill next to them.
  if (LOOK === "purple")
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-[700px]:px-5">
          <SettingsTabs at="data" />
          <div className="flex flex-col gap-2.5">
            <h2 className="page-title text-[56px] leading-[58px] max-[700px]:text-[40px] max-[700px]:leading-[44px]">
              Your data, <span className="text-ginger">plain files.</span>
            </h2>
            <p className="max-w-[720px] text-[14px] leading-[21px] text-soft">
              Everything purrbot keeps is a file on this machine: no cloud database, nothing to sign in to. Copy it, back it up, read it with any tool, or build something new on it.
            </p>
          </div>
          <div className="flex flex-col rounded-2xl border border-line bg-card">
            <div className="flex items-center gap-3.5 border-b border-select px-[18px] py-[11px] text-[11px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase">
              <span className="w-[290px] min-w-0 shrink">What</span>
              <span className="min-w-0 flex-1">Where</span>
              <span className="w-[60px] shrink-0 text-right">Files</span>
              <span className="w-[70px] shrink-0 text-right">Size</span>
              <span className="w-4 shrink-0" />
            </div>
            {(rows ?? []).map((r) => {
              const { name, aside } = split(r.what);
              return (
                <div key={r.path} className="flex items-center gap-3.5 border-b border-select px-[18px] py-3 last:border-b-0">
                  <span title={r.what} className="w-[290px] min-w-0 shrink truncate text-[14px] leading-[18px] font-semibold">
                    {name}
                    {aside && <span className="font-normal text-faint"> · {aside}</span>}
                  </span>
                  <span title={r.path} className="min-w-0 flex-1 truncate font-mono text-[12px] leading-4 text-[#5132bb] dark:text-ginger">
                    {shortPath(r.path)}
                  </span>
                  <span className="w-[60px] shrink-0 text-right text-[13px] leading-4 text-soft tabular">{r.files.toLocaleString()}</span>
                  <span className="w-[70px] shrink-0 text-right text-[13px] leading-4 font-semibold tabular">{size(r.bytes)}</span>
                  <button type="button" title="Copy path" aria-label={`Copy the path of ${name}`} className="shrink-0 rounded text-faint hover:text-ink" onClick={() => void copyText(r.path)}>
                    <Copy size={16} strokeWidth={1.8} />
                  </button>
                </div>
              );
            })}
            {!rows && <div className="px-[18px] py-3 text-[13px] leading-4 text-faint">reading…</div>}
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <a href={apiUrl("/api/data/export")} className="flex items-center gap-2 rounded-[28px] bg-[#d7f36a] px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955]">
                <ArrowDownToLine size={15} strokeWidth={2.4} className="shrink-0" />
                Download workspaces, bots, rooms and tasks
                <span className="font-mono text-[12px] leading-4 font-normal text-[#4a5a12]">JSON</span>
              </a>
              <label className="flex cursor-pointer items-center gap-2 rounded-[28px] border border-[#dcddeb] bg-card px-[18px] py-3.5 text-[15px] leading-[18px] font-semibold hover:border-ginger/40 dark:border-line">
                <ArrowUpFromLine size={15} strokeWidth={2.2} className="shrink-0" />
                Import an export
                {importFile}
              </label>
              {note &&
                (note.ok ? (
                  <span title={said.full(note.d)} className="flex items-center gap-1.5 rounded-full bg-[#e5f3ec] px-3 py-1.5 text-[12.5px] leading-4 font-semibold text-[#198154] dark:bg-[#1d3a2c] dark:text-[#7fd6a6]">
                    <Check size={13} strokeWidth={2.6} className="shrink-0" />
                    {said.short(note.d)}
                  </span>
                ) : (
                  <span className="rounded-full bg-[#fdecef] px-3 py-1.5 text-[12.5px] leading-4 font-semibold text-[#a12c4b] dark:bg-danger/10 dark:text-danger">{note.error}</span>
                ))}
            </div>
            <p className="max-w-[760px] text-[12.5px] leading-[19px] text-faint">
              API keys are never in these files: they stay in pass. Import only adds what is missing (new rooms, new messages, new tasks): nothing is overwritten or deleted. Conversations are Claude Code's own JSONL transcripts, readable by any tool.
            </p>
          </div>
        </div>
      </div>
    );

  // The Claude look (flame) and Build with Oracle, its Paper design: the serif heading with the machine on the right, the
  // list, Download and Import, and what an import added in a green box above the small print.
  const local = !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[944px] flex-col gap-[22px] px-8 pt-9 pb-12">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <a href="#/settings" className="w-fit text-[13px] leading-4 text-mute hover:text-ink">← Settings</a>
            <h2 className="page-title text-[34px] leading-10">Your data</h2>
            <p className="max-w-[640px] text-[14px] leading-5 text-mute">Everything purrbot keeps is a plain file on this machine. No cloud database, nothing to sign in to. Copy it, back it up, or read it with any tool.</p>
          </div>
          {machine && (
            <span className="flex h-[30px] shrink-0 items-center gap-2 rounded-full bg-code px-3 text-[13px] leading-4">
              <span className="size-2 shrink-0 rounded-full bg-[#2f9e62] dark:bg-[#5fc48a]" />
              <span className="font-medium">{machine}</span>
              <span className="text-mute">{local ? "this computer" : "on the tailnet"}</span>
            </span>
          )}
        </div>
        <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">
          {(rows ?? []).map((r) => (
            <div key={r.path} className="flex items-center gap-3.5 border-b border-line px-4 py-[13px] last:border-b-0">
              <div className="flex min-w-0 grow flex-col gap-[3px]">
                <p className="truncate text-[14.5px] leading-[18px] font-medium">{r.what}</p>
                <code title={r.path} className="truncate font-mono text-[12px] leading-4 text-faint">
                  {shortPath(r.path)}
                </code>
              </div>
              <span className="shrink-0 text-[13px] leading-4 text-mute tabular">
                {count(r.files, "file")} · {size(r.bytes)}
              </span>
              <button type="button" title="Copy path" aria-label={`Copy the path of ${r.what}`} className="shrink-0 rounded text-faint hover:text-ink" onClick={() => void copyText(r.path)}>
                <Copy size={15} strokeWidth={1.6} />
              </button>
            </div>
          ))}
          {!rows && <div className="px-4 py-[13px] text-[13px] leading-4 text-faint">reading…</div>}
        </div>
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <a href={apiUrl("/api/data/export")} className="flex h-9 items-center gap-2 rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover">
              <ArrowDownToLine size={15} strokeWidth={2} className="shrink-0" />
              Download workspaces, bots, rooms and tasks (JSON)
            </a>
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise">
              <ArrowUpFromLine size={15} strokeWidth={2} className="shrink-0" />
              Import an export
              {importFile}
            </label>
          </div>
          {note &&
            (note.ok ? (
              <p className="flex items-start gap-2.5 rounded-[10px] border border-[#cde6d6] bg-[#eaf5ee] px-3.5 py-[11px] text-[13px] leading-[18px] text-[#1d6b40] dark:border-[#2c3b31] dark:bg-[#1f2621] dark:text-[#cfe9d8]">
                <Check size={15} strokeWidth={2.4} className="mt-px shrink-0 text-[#2f9e62] dark:text-[#5fc48a]" />
                {said.full(note.d)}
              </p>
            ) : (
              <p className="rounded-[10px] border border-danger/30 bg-danger/10 px-3.5 py-[11px] text-[13px] leading-[18px] text-danger">{note.error}</p>
            ))}
          <p className="text-[12.5px] leading-[19px] text-faint">
            API keys are never in these files. They stay in your password store. Import only adds what is missing: new rooms, new messages in a room you already have, new tasks. Nothing here is overwritten or deleted. Conversations are Claude Code's own JSONL files, readable by any tool.
          </p>
        </div>
      </div>
    </div>
  );
}
