// Sessions (Nat 2026-12-16: "one page that lists the session data, otherwise we cannot know whose session is in which
// project / folder"). Every session on this machine from GET /api/sessions/table (server/sessions/table.ts), grouped by
// project: a header row per project, then its sessions newest first. Filters: who, project, and a text search on the
// id's start or the title. A row opens the chat, as the sidebar's History does. A person with role user sees their own
// sessions only (roles.ts). Coded first; the Paper design comes after ("implement first, fine-tune in Paper later").
import { useEffect, useMemo, useState } from "react";
import { listSessionTable, type SessionTableRow } from "../lib/api";
import { ago } from "../lib/util";
import { t } from "../lib/i18n";

/** one project's rows, as the table draws them */
export type ProjectGroup = { project: string; name: string; rows: SessionTableRow[] };
/** what the filters hold: "" = all */
export type SessionFilters = { who: string; project: string; q: string };

const ALL: SessionFilters = { who: "", project: "", q: "" };

/** the rows the filters keep: who and project exact, q the start of the id or any part of the title */
export function filterRows(rows: SessionTableRow[], f: SessionFilters): SessionTableRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!f.who || r.who === f.who) &&
      (!f.project || r.project === f.project) &&
      (!q || r.sessionId.startsWith(q) || r.title.toLowerCase().includes(q)),
  );
}

/** rows grouped by project, the project used last first; rows keep their order (newest first) */
export function groupByProject(rows: SessionTableRow[]): ProjectGroup[] {
  const by = new Map<string, ProjectGroup>();
  for (const r of rows) {
    const g = by.get(r.project) ?? { project: r.project, name: r.projectName, rows: [] };
    g.rows.push(r);
    by.set(r.project, g);
  }
  return [...by.values()].sort((a, b) => b.rows[0].lastModified - a.rows[0].lastModified);
}

/** "16/12/2026, 09:30" in the browser's own date order */
export const dateTime = (ms?: number) =>
  ms ? new Date(ms).toLocaleString(undefined, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";

const open = (id: string) => (location.hash = `#/s/${id}`);
const CELL = "border border-line px-3 py-2 align-top text-[13px] leading-[18px]";
const HEAD = "border border-line px-3 py-2 text-left text-[12px] leading-4 font-medium text-mute";
const FIELD = "h-9 rounded-[10px] border border-line bg-bg px-3 text-[13px] leading-4 text-ink outline-none focus:border-ginger";

export function SessionsPage() {
  const [rows, setRows] = useState<SessionTableRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<SessionFilters>(ALL);
  useEffect(() => {
    let live = true;
    listSessionTable()
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(String((e as Error)?.message ?? e)));
    return () => {
      live = false;
    };
  }, []);
  const whos = useMemo(() => [...new Set((rows ?? []).map((r) => r.who))].sort(), [rows]);
  const projects = useMemo(() => groupByProject(rows ?? []).map((g) => ({ project: g.project, name: g.name })), [rows]);
  const groups = useMemo(() => groupByProject(filterRows(rows ?? [], f)), [rows, f]);
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-5 px-8 pt-9 pb-12 max-sm:px-3 max-sm:pt-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="page-title text-[34px] leading-10">{t("Sessions")}</h2>
          <p className="max-w-[640px] text-[14px] leading-5 text-mute">{t("Every session on this machine: whose it is, which project and which folder it ran in. Click a row to open the chat.")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t("Who")} className={FIELD} value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}>
            <option value="">{t("Everyone")}</option>
            {whos.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <select aria-label={t("Project")} className={`${FIELD} max-w-[260px]`} value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })}>
            <option value="">{t("All projects")}</option>
            {projects.map((p) => (
              <option key={p.project} value={p.project}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="search"
            aria-label={t("Search sessions")}
            placeholder={t("Id or title")}
            className={`${FIELD} min-w-[180px] flex-1`}
            value={f.q}
            onChange={(e) => setF({ ...f, q: e.target.value })}
          />
          <span className="text-[13px] leading-4 text-mute tabular">
            {rows ? t("@shown of @all sessions · @projects projects", { "@shown": shown, "@all": rows.length, "@projects": groups.length }) : ""}
          </span>
        </div>

        {error ? (
          <p className="text-[14px] leading-5 text-[#c2410c]">{error}</p>
        ) : !rows ? (
          <p className="text-[14px] leading-5 text-mute">{t("Loading…")}</p>
        ) : !shown ? (
          <p className="text-[14px] leading-5 text-mute">{t("No session matches.")}</p>
        ) : (
          <>
            {/* desktop and tablet: one table, a header row per project */}
            <table className="w-full border-collapse max-sm:hidden">
              <thead>
                <tr className="bg-code">
                  <th className={`${HEAD} w-[150px]`}>{t("Created")}</th>
                  <th className={`${HEAD} w-[130px]`}>{t("Who")}</th>
                  <th className={`${HEAD} w-[180px]`}>{t("Folder")}</th>
                  <th className={HEAD}>{t("Title")}</th>
                  <th className={`${HEAD} w-[90px]`}>{t("Engine")}</th>
                  <th className={`${HEAD} w-[90px]`}>{t("Last used")}</th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.project}>
                  <tr>
                    <th colSpan={6} className="border border-line bg-raise px-3 py-2 text-left text-[13px] leading-[18px] font-semibold">
                      <span>{g.name}</span>
                      <span className="ml-2 font-normal text-mute">{g.project}</span>
                      <span className="ml-2 font-normal text-faint tabular">· {g.rows.length}</span>
                    </th>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.sessionId} onClick={() => open(r.sessionId)} className="cursor-pointer even:bg-code/50 hover:bg-ginger-wash">
                      <td className={`${CELL} whitespace-nowrap text-mute tabular`}>{dateTime(r.createdAt)}</td>
                      <td className={`${CELL} ${r.whoKind === "unknown" ? "text-faint" : ""}`}>{r.who}</td>
                      <td className={`${CELL} font-mono text-[12px] break-all text-mute`}>{r.folder}</td>
                      <td className={CELL}>
                        <a href={`#/s/${r.sessionId}`} onClick={(e) => e.stopPropagation()} className="line-clamp-2 text-ink hover:underline">
                          {r.title || t("(untitled)")}
                        </a>
                        <span className="font-mono text-[11px] leading-4 text-faint">
                          {r.sessionId.slice(0, 8)}
                          {r.branch ? ` · ${r.branch}` : ""}
                        </span>
                      </td>
                      <td className={`${CELL} text-mute`}>{r.engine}</td>
                      <td className={`${CELL} whitespace-nowrap text-mute tabular`} title={dateTime(r.lastModified)}>
                        {ago(r.lastModified)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>

            {/* phone: the same rows stacked, one bordered card per project */}
            <div className="flex flex-col gap-4 sm:hidden">
              {groups.map((g) => (
                <section key={g.project} className="overflow-hidden rounded-[12px] border border-line">
                  <p className="border-b border-line bg-raise px-3 py-2 text-[13px] leading-[18px] font-semibold">
                    {g.name} <span className="font-normal text-faint tabular">· {g.rows.length}</span>
                  </p>
                  {g.rows.map((r) => (
                    <a key={r.sessionId} href={`#/s/${r.sessionId}`} className="flex flex-col gap-1 border-b border-line px-3 py-2.5 last:border-b-0 even:bg-code/50">
                      <span className="line-clamp-2 text-[14px] leading-5 text-ink">{r.title || t("(untitled)")}</span>
                      <span className="text-[12px] leading-4 text-mute">
                        {r.who} · <span className="font-mono">{r.folder}</span> · {r.engine}
                      </span>
                      <span className="text-[12px] leading-4 text-faint tabular">
                        {dateTime(r.createdAt)} · {t("last used @ago", { "@ago": ago(r.lastModified) })}
                      </span>
                    </a>
                  ))}
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
