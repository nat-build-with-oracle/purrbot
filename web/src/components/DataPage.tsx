// Your data (Nat 2026-12-02: "เรื่องสำคัญคือเรื่องการเป็นเจ้าของข้อมูลเองของทั้งระบบ"): everything purrbot keeps is a
// plain file on this machine. This page says what, where and how big, and downloads all of it as one JSON file.
// The newer looks follow their Paper designs: Purple a table under the Settings | Your data | Proof tabs, the Claude
// look a quiet list with the machine the files live on.
import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Check, Copy } from "lucide-react";
import { copyText, shortPath } from "../lib/util";
import { apiUrl, backend, hosted } from "../lib/host";
import { t } from "../lib/i18n";


import type { api } from "../lib/eden";

// the answers of GET /api/data and POST /api/data/import, as the server's route schemas type them
type Row = NonNullable<Awaited<ReturnType<typeof api.api.data.get>>["data"]>[number];
type Imported = NonNullable<Awaited<ReturnType<typeof api.api.data.import.post>>["data"]>;
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);
// the caller gives the text for one ("@n file") and for more ("@n files")
const count = (n: number, one: string, many: string) => t(n === 1 ? one : many, { "@n": n.toLocaleString() });
// what an import added, in one sentence
const said = {
  full: (d: Imported) =>
    t("Added @workspaces, @rooms, @messages in rooms you already had, @tasks · @kept already here, unchanged", {
      "@workspaces": count(d.workspaces, "@n workspace", "@n workspaces"),
      "@rooms": count(d.rooms, "@n room", "@n rooms"),
      "@messages": count(d.messages ?? 0, "@n new message", "@n new messages"),
      "@tasks": count(d.tasks, "@n task", "@n tasks"),
      "@kept": d.kept,
    }),
};

export function DataPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState<{ ok: true; d: Imported } | { ok: false; error: string } | null>(null);
  const [machine, setMachine] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/data").then((r) => r.json()).then(setRows);
    // the Claude look names the machine the files are on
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

  // One Your data page in every look, like Settings (Nat 2026-12-08: "make ux menu consistency of each theme").
  // The Claude look (flame) and Build with Oracle, its Paper design: the serif heading with the machine on the right, the
  // list, Download and Import, and what an import added in a green box above the small print.
  const local = !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[944px] flex-col gap-[22px] px-8 pt-9 pb-12">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <a href="#/settings" className="w-fit text-[13px] leading-4 text-mute hover:text-ink">{t("← Settings")}</a>
            <h2 className="page-title text-[34px] leading-10">{t("Your data")}</h2>
            <p className="max-w-[640px] text-[14px] leading-5 text-mute">{t("Everything purrbot keeps is a plain file on this machine. No cloud database, nothing to sign in to. Copy it, back it up, or read it with any tool.")}</p>
          </div>
          {machine && (
            <span className="flex h-[30px] shrink-0 items-center gap-2 rounded-full bg-code px-3 text-[13px] leading-4">
              <span className="size-2 shrink-0 rounded-full bg-[#2f9e62] dark:bg-[#5fc48a]" />
              <span className="font-medium">{machine}</span>
              <span className="text-mute">{local ? t("this computer") : t("on the tailnet")}</span>
            </span>
          )}
        </div>
        <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">
          {(rows ?? []).map((r) => (
            <div key={r.path} className="flex items-center gap-3.5 border-b border-line px-4 row-y-13 last:border-b-0">
              <div className="flex min-w-0 grow flex-col gap-[3px]">
                <p className="truncate text-[14.5px] leading-[18px] font-medium">{r.what}</p>
                <code title={r.path} className="truncate font-mono text-[12px] leading-4 text-faint">
                  {shortPath(r.path)}
                </code>
              </div>
              <span className="shrink-0 text-[13px] leading-4 text-mute tabular">
                {count(r.files, "@n file", "@n files")} · {size(r.bytes)}
              </span>
              <button type="button" title={t("Copy path")} aria-label={t("Copy the path of @what", { "@what": r.what })} className="shrink-0 rounded text-faint hover:text-ink" onClick={() => void copyText(r.path)}>
                <Copy size={15} strokeWidth={1.6} />
              </button>
            </div>
          ))}
          {!rows && <div className="px-4 py-[13px] text-[13px] leading-4 text-faint">{t("reading…")}</div>}
        </div>
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <a href={apiUrl("/api/data/export")} className="flex h-9 items-center gap-2 rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover">
              <ArrowDownToLine size={15} strokeWidth={2} className="shrink-0" />
              {t("Download workspaces, bots, rooms and tasks (JSON)")}
            </a>
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise">
              <ArrowUpFromLine size={15} strokeWidth={2} className="shrink-0" />
              {t("Import an export")}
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
            {t("API keys are never in these files. They stay in your password store. Import only adds what is missing: new rooms, new messages in a room you already have, new tasks. Nothing here is overwritten or deleted. Conversations are Claude Code's own JSONL files, readable by any tool.")}
          </p>
        </div>
      </div>
    </div>
  );
}
