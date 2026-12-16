// Sessions (Nat 2026-12-16: "one page that lists the session data, otherwise we cannot know whose session is in which
// project / folder"). Every session on this machine from GET /api/sessions/table (server/sessions/table.ts), grouped by
// project: a header row per project, then its sessions newest first. Filters: who, project, and a text search on the
// id's start or the title. A row opens the chat, as the sidebar's History does. A person with role user sees their own
// sessions only (roles.ts). Coded first; the Paper design comes after ("implement first, fine-tune in Paper later").
//
// Fast first, fresh after (Nat 2026-12-16): the last answer is kept in this browser and drawn on the first paint; the
// server answers from its own snapshot at once (sessions/table-cache.ts) and, when that is stale, a second call waits for
// the rebuild. Fresh rows are swapped in with the row at the top of the view held where it was. Pointing at a row loads
// its chat in the background, so a click opens it at once (lib/api.ts cachedHistory).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listSessionTable, prefetchSession, type SessionTableRow, type SessionTableSnapshot } from "../lib/api";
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

// this browser's copy of the last answer (one per server: localStorage is per origin)
const KEY = "purrbot-sessions-table";
const STALE_MS = 30_000;
export function readCachedTable(): SessionTableSnapshot | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as SessionTableSnapshot | null;
    return s && Array.isArray(s.rows) && typeof s.builtAt === "number" ? s : null;
  } catch {
    return null;
  }
}
const keepTable = (s: SessionTableSnapshot) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ builtAt: s.builtAt, rows: s.rows }));
  } catch {} // full or blocked: the page still works, only the next first paint waits
};
/** "updated 12 s ago" */
export const updatedAgo = (builtAt: number, now: number) => {
  const s = Math.max(0, Math.round((now - builtAt) / 1000));
  return s < 60 ? t("updated @n s ago", { "@n": s }) : s < 3600 ? t("updated @n min ago", { "@n": Math.floor(s / 60) }) : t("updated @when", { "@when": dateTime(builtAt) });
};
const CELL = "border border-line px-3 py-2 align-top text-[13px] leading-[18px]";
const HEAD = "border border-line px-3 py-2 text-left text-[12px] leading-4 font-medium text-mute";
const FIELD = "h-9 rounded-[10px] border border-line bg-bg px-3 text-[13px] leading-4 text-ink outline-none focus:border-ginger";

export function SessionsPage() {
  const [snap, setSnap] = useState<SessionTableSnapshot | null>(readCachedTable);
  const rows = snap?.rows ?? null;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [f, setF] = useState<SessionFilters>(ALL);
  const scroller = useRef<HTMLDivElement>(null);
  // the row at the top of the view before fresh rows come in, and where it was: put back after they are drawn
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const live = useRef(true);
  const take = (s: SessionTableSnapshot) => {
    if (!live.current) return;
    const box = scroller.current;
    if (box && box.scrollTop > 0) {
      const top = box.getBoundingClientRect().top;
      const row = [...box.querySelectorAll<HTMLElement>("[data-sid]")].find((el) => el.offsetParent && el.getBoundingClientRect().bottom > top);
      anchor.current = row ? { id: row.dataset.sid!, top: row.getBoundingClientRect().top } : null;
    }
    setSnap(s);
    setError(null);
    keepTable(s);
  };
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const box = scroller.current;
    if (!a || !box) return;
    const row = [...box.querySelectorAll<HTMLElement>(`[data-sid="${a.id}"]`)].find((el) => el.offsetParent);
    if (row) box.scrollTop += row.getBoundingClientRect().top - a.top;
  }, [snap]);
  const refresh = async () => {
    setBusy(true);
    try {
      take(await listSessionTable(true));
    } catch (e) {
      if (live.current) setError(String((e as Error)?.message ?? e));
    } finally {
      if (live.current) setBusy(false);
    }
  };
  useEffect(() => {
    live.current = true;
    // the server's snapshot at once; a second call waits for its rebuild when it was stale
    listSessionTable()
      .then((s) => {
        take(s);
        if (s.refreshing || Date.now() - s.builtAt > STALE_MS) void refresh();
      })
      .catch((e) => live.current && setError(String((e as Error)?.message ?? e)));
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      live.current = false;
      clearInterval(tick);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const whos = useMemo(() => [...new Set((rows ?? []).map((r) => r.who))].sort(), [rows]);
  const projects = useMemo(() => groupByProject(rows ?? []).map((g) => ({ project: g.project, name: g.name })), [rows]);
  const groups = useMemo(() => groupByProject(filterRows(rows ?? [], f)), [rows, f]);
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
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
          <span className="ml-auto flex items-center gap-2">
            {snap && <span className="text-[13px] leading-4 text-faint tabular">{busy ? t("refreshing…") : error ? error : updatedAgo(snap.builtAt, now)}</span>}
            <button type="button" onClick={() => void refresh()} disabled={busy} className="h-9 rounded-[10px] border border-line px-3 text-[13px] leading-4 text-ink hover:bg-code disabled:opacity-50">
              {t("Refresh")}
            </button>
          </span>
        </div>

        {error && !rows ? (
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
                    <tr key={r.sessionId} data-sid={r.sessionId} onClick={() => open(r.sessionId)} onPointerEnter={() => prefetchSession(r.sessionId)} className="cursor-pointer even:bg-code/50 hover:bg-ginger-wash">
                      <td className={`${CELL} whitespace-nowrap text-mute tabular`}>{dateTime(r.createdAt)}</td>
                      <td className={`${CELL} ${r.whoKind === "unknown" ? "text-faint" : ""}`}>{r.who}</td>
                      <td className={`${CELL} font-mono text-[12px] text-mute`}>
                        <span className="line-clamp-2 break-all" title={r.cwd ?? r.folder}>
                          {r.folder}
                        </span>
                      </td>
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
                    <a key={r.sessionId} data-sid={r.sessionId} href={`#/s/${r.sessionId}`} onPointerDown={() => prefetchSession(r.sessionId)} className="flex flex-col gap-1 border-b border-line px-3 py-2.5 last:border-b-0 even:bg-code/50">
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
