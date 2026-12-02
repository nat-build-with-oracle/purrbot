// Your data (Nat 2026-12-02: "เรื่องสำคัญคือเรื่องการเป็นเจ้าของข้อมูลเองของทั้งระบบ"): everything purrbot keeps is a
// plain file on this machine. This page says what, where and how big, and downloads all of it as one JSON file.
import { useEffect, useState } from "react";
import { Copy, Download, HardDrive } from "lucide-react";
import { copyText } from "./util";

type Row = { what: string; path: string; files: number; bytes: number };
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);

export function DataPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    void fetch("/api/data").then((r) => r.json()).then(setRows);
  }, []);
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
      <a href="/api/data/export" className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-[13.5px] text-bg">
        <Download size={14} /> Download workspaces, bots, rooms and tasks (JSON)
      </a>
      <p className="mt-3 text-[12.5px] text-faint">API keys are never in these files: they stay in pass. Conversations are Claude Code's own JSONL transcripts, readable by any tool.</p>
    </div>
  );
}
