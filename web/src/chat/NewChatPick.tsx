// Classic New chat, above the composer: where the new session runs (2026-12-07, Nat: "support ghq ... the new chat is
// shitty too"). With no folder yet it is a picker: a search box over the bots you used and every repo in the ghq tree,
// the recent bots and the oracles listed under it, arrow keys and Enter to choose, a typed path as it is. With a
// folder it is a card: the bot, where it is, its last sessions to pick up instead, and Change.
import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, FolderOpen, Search, X } from "lucide-react";
import { type HerdrAgent, type SessionInfo } from "../lib/api";
import { botKeyOf, worktreeOf } from "../lib/bots";
import { t } from "../lib/i18n";
import { BotAvatar } from "../components/identity";
import { DOT, TONE, botState, botsFrom, titleOf } from "../lib/lib";
import { ago, pathTail, shortPath } from "../lib/util";
import { type FolderRow, looksLikePath, searchRows, startRows } from "./folderPick";

import { loadRepos, type Repos } from "./repos";

// the composer's folder row focuses the search box by this id
export const SEARCH_ID = "newchat-folder-search";

const SECTION = "px-1 pt-4 pb-1.5 text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase";

export function NewChatPick({
  sessions,
  herdr,
  folder,
  picking,
  onPick,
  onChange,
  onCancel,
}: {
  sessions: SessionInfo[] | null;
  herdr: HerdrAgent[];
  folder: string;
  picking: boolean; // Change was pressed: the picker again, with the card's folder kept until a new one is chosen
  onPick: (folder: string) => void;
  onChange: () => void; // the card's Change
  onCancel: () => void; // the picker's Cancel, back to the card
}) {
  const list = sessions ?? [];
  const bots = useMemo(() => botsFrom(list, herdr), [list, herdr]);
  if (folder && !picking) return <Starting folder={folder} sessions={list} bots={bots} onChange={onChange} />;
  return <Picker sessions={list} loading={sessions === null} bots={bots} folder={folder} onPick={onPick} onCancel={folder ? onCancel : undefined} />;
}

function Picker({ sessions, loading, bots, folder, onPick, onCancel }: { sessions: SessionInfo[]; loading: boolean; bots: ReturnType<typeof botsFrom>; folder: string; onPick: (f: string) => void; onCancel?: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [repos, setRepos] = useState<Repos | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const rowsRef = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    loadRepos().then(setRepos);
    // a phone keeps its keyboard down until the box is tapped: it would cover the list
    if (!matchMedia("(pointer: coarse)").matches) input.current?.focus();
  }, []);
  const start = useMemo(() => startRows(sessions), [sessions]);
  const hits = useMemo(() => searchRows(q, sessions, repos?.repos ?? []), [q, sessions, repos]);
  const searching = q.trim().length > 0;
  const rows: FolderRow[] = searching ? hits : [...start.recent, ...start.oracles];
  useEffect(() => {
    setActive(0);
  }, [q]);
  useEffect(() => {
    rowsRef.current[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const repoCount = repos?.repos.length ?? 0;
  // "1 repo", "1,204 repos": the one and the many are each their own source string
  const repoWord = repoCount === 1 ? t("1 repo") : t("@n repos", { "@n": repoCount.toLocaleString("en-US") });
  const matches = hits.filter((h) => h.kind !== "path").length;

  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const r = rows[active];
      if (r) onPick(r.folder);
    } else if (e.key === "Escape") {
      if (q) setQ("");
      else onCancel?.();
    }
  };

  const row = (r: FolderRow, i: number) => {
    const bot = r.kind === "repo" || r.kind === "path" ? undefined : bots.get(botKeyOf(r.folder).key);
    const st = bot ? botState(bot) : null;
    const on = i === active;
    return (
      <li key={`${r.kind}:${r.folder}`}>
        <button
          type="button"
          ref={(el) => {
            rowsRef.current[i] = el;
          }}
          onClick={() => onPick(r.folder)}
          onMouseMove={() => i !== active && setActive(i)}
          title={r.folder}
          className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${on ? "bg-side" : ""}`}
        >
          {r.kind === "path" ? (
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raise text-soft">
              <FolderOpen size={16} />
            </span>
          ) : (
            <BotAvatar of={r.folder} size={32} />
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] leading-5 font-medium text-ink">{r.name}</span>
            <span className="block truncate text-[12px] leading-4 text-faint">{r.kind === "path" ? shortPath(r.folder) : pathTail(r.folder)}</span>
          </span>
          {st && st.tone !== "rest" ? (
            <span className={`flex shrink-0 items-center gap-1.5 text-[12px] ${TONE[st.tone]}`}>
              <span className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
              {st.label}
            </span>
          ) : r.last ? (
            <span className="shrink-0 text-[12px] text-faint tabular">{ago(r.last)}</span>
          ) : r.kind === "repo" ? (
            <span className="shrink-0 text-[12px] text-faint">{t("new here")}</span>
          ) : null}
          {on && <CornerDownLeft size={13} className="shrink-0 text-faint max-sm:hidden" aria-hidden />}
        </button>
      </li>
    );
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-3 sm:px-6 sm:pt-10">
      <div className="mx-auto w-full max-w-[600px]">
        <h2 className="text-[20px] leading-7 font-semibold tracking-[-0.01em] text-ink">{t("Where should it run?")}</h2>
        <p className="mt-1 text-[13.5px] leading-5 text-soft">{t("Pick a bot or a repo. The new session starts in its folder.")}</p>
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-bg px-3 focus-within:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]">
          <Search size={15} className="shrink-0 text-faint" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={key}
            placeholder={repoCount ? t("Search @repos and your bots, or type a path", { "@repos": repoWord }) : t("Search your bots, or type a path")}
            id={SEARCH_ID}
            aria-label={t("Search folders for the new session")}
            autoComplete="off"
            spellCheck={false}
            className="h-11 min-w-0 flex-1 bg-transparent text-[14.5px] text-ink outline-none placeholder:text-faint"
          />
          {q && (
            <button type="button" onClick={() => (setQ(""), input.current?.focus())} aria-label={t("Clear the search")} className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:text-ink">
              <X size={14} />
            </button>
          )}
          {onCancel && !q && (
            <button type="button" onClick={onCancel} className="shrink-0 rounded-md px-2 py-1 text-[12.5px] text-soft hover:bg-side hover:text-ink">
              {t("Cancel")}
            </button>
          )}
        </div>
        <ul aria-label={t("Folders")} className="mt-1">
          {searching ? (
            <>
              <li className={SECTION}>{matches >= 40 ? t("Best 40 matches") : matches ? matches === 1 ? t("1 match") : t("@n matches", { "@n": matches }) : hits.length ? t("A folder on this computer") : loading ? t("Loading your bots…") : t("No match")}</li>
              {hits.map(row)}
              {!hits.length && !loading && (
                <li className="px-1 py-2 text-[13px] leading-5 text-soft">
                  {repoCount ? t("Nothing called “@q” in your bots or the @repos in ghq. Type a full path, like ~/Code/my-app, to start anywhere.", { "@q": q.trim(), "@repos": repoWord }) : t("Nothing called “@q” in your bots. Type a full path, like ~/Code/my-app, to start anywhere.", { "@q": q.trim() })}
                </li>
              )}
            </>
          ) : (
            <>
              {start.recent.length > 0 && <li className={SECTION}>{t("Recent")}</li>}
              {start.recent.map((r, i) => row(r, i))}
              {start.oracles.length > 0 && <li className={SECTION}>{t("Oracles")}</li>}
              {start.oracles.map((r, i) => row(r, start.recent.length + i))}
              {!rows.length && <li className="px-1 py-3 text-[13px] text-soft">{loading ? t("Loading your bots…") : t("No sessions on this computer yet. Search a repo, or type a path.")}</li>}
            </>
          )}
        </ul>
        <p className="mt-3 px-1 text-[12px] leading-4 text-faint">
          {repoCount ? `${t("@repos in ghq", { "@repos": repoWord })}${repos?.root ? ` (${shortPath(repos.root)})` : ""} · ` : ""}
          <span className="max-sm:hidden">{t("↑ ↓ to move, Enter to choose")} · </span>
          {folder ? t("now: @folder", { "@folder": pathTail(folder) }) : t("no folder: runs in your home folder")}
        </p>
      </div>
    </div>
  );
}

function Starting({ folder, sessions, bots, onChange }: { folder: string; sessions: SessionInfo[]; bots: ReturnType<typeof botsFrom>; onChange: () => void }) {
  const k = botKeyOf(folder);
  const bot = bots.get(k.key);
  const st = bot ? botState(bot) : null;
  const here = sessions.filter((s) => s.cwd && botKeyOf(s.cwd).key === k.key).sort((a, b) => b.lastModified - a.lastModified);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-3 sm:px-6 sm:pt-10">
      <div className="mx-auto w-full max-w-[600px]">
        <p className="px-1 text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">{t("New session in")}</p>
        <div className="mt-2 flex items-center gap-3 rounded-2xl border border-line p-3.5">
          <BotAvatar of={folder} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[16px] leading-6 font-semibold text-ink">{bot?.name ?? k.name}</span>
              {st && st.tone !== "rest" && (
                <span className={`flex shrink-0 items-center gap-1.5 text-[12px] ${TONE[st.tone]}`}>
                  <span className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
                  {st.label}
                </span>
              )}
            </div>
            <p className="truncate text-[12.5px] leading-4 text-faint" title={folder}>
              {pathTail(folder)}
            </p>
          </div>
          <button type="button" onClick={onChange} className="shrink-0 rounded-full border border-line px-3.5 py-1.5 text-[13px] font-medium text-soft hover:border-[color-mix(in_oklab,var(--ink)_35%,var(--line))] hover:text-ink">
            {t("Change")}
          </button>
        </div>
        {here.length > 0 && (
          <>
            <p className="px-1 pt-5 pb-1.5 text-[12.5px] text-soft">
              {t("Or pick up where you left off")} <span className="text-faint">· {here.length === 1 ? t("1 session here") : t("@n sessions here", { "@n": here.length })}</span>
            </p>
            <ul className="flex flex-col gap-0.5">
              {here.slice(0, 3).map((s) => (
                <li key={s.sessionId}>
                  <a href={`#/s/${s.sessionId}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-side">
                    <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{titleOf(s)}</span>
                    {worktreeOf(s.cwd) && <span className="max-w-[40%] shrink truncate font-mono text-[11.5px] text-faint max-sm:hidden">{s.gitBranch || worktreeOf(s.cwd)}</span>}
                    <span className="shrink-0 text-[12px] text-faint tabular">{ago(s.lastModified)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-5 px-1 text-[13px] leading-5 text-soft">{t("Say what you want in the box below. Terminal (top right) runs the Claude Code TUI here instead.")}</p>
      </div>
    </div>
  );
}
