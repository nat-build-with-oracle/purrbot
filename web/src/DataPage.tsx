// Your data (Nat 2026-12-02: "เรื่องสำคัญคือเรื่องการเป็นเจ้าของข้อมูลเองของทั้งระบบ"): everything purrbot keeps is a
// plain file on this machine. This page says what, where and how big, and downloads all of it as one JSON file.
import { useEffect, useState } from "react";
import { Copy, Download, HardDrive, Upload } from "lucide-react";
import { copyText } from "./util";
import { apiUrl } from "./host";
import { LOOK } from "./look";

type Row = { what: string; path: string; files: number; bytes: number };
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);

export function DataPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/data").then((r) => r.json()).then(setRows);
  }, []);
  return (
    <div className="mx-auto w-full max-w-[900px] flex-1 overflow-y-auto px-6 py-6">
      {LOOK === "claude" ? (
        <h2 className="page-title mt-4 mb-2 text-[30px] leading-[1.15]">Your data</h2>
      ) : (
        <h2 className="mb-1 flex items-center gap-2 text-[18px] font-semibold">
          <HardDrive size={18} /> Your data
        </h2>
      )}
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
        <input
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const r = await fetch("/api/data/import", { method: "POST", headers: { "content-type": "application/json" }, body: await f.text() });
            const d = await r.json();
            setNote(r.ok ? `Added ${d.workspaces} workspaces, ${d.rooms} rooms, ${d.messages ?? 0} new messages in rooms you already had, ${d.tasks} tasks · ${d.kept} already here, unchanged` : (d.error ?? `HTTP ${r.status}`));
            e.target.value = "";
          }}
        />
      </label>
      {note && <p className="mt-3 text-[13px] text-soft">{note}</p>}
      <p className="mt-3 text-[12.5px] text-faint">API keys are never in these files: they stay in pass. Import only adds what is missing (new rooms, new messages in a room you already have, new tasks): nothing here is overwritten or deleted. Conversations are Claude Code's own JSONL transcripts, readable by any tool.</p>
    </div>
  );
}
