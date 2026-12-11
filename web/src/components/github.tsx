// GitHub is the ground truth for a bot's folder (Nat 2026-11-29): every bot card, bot page and imported team file
// shows where it lives on GitHub, read from the folder's own git remote by the server (/api/github).
import { useEffect, useState } from "react";
import { t } from "../lib/i18n";

const known = new Map<string, string | null>();
const waiting = new Map<string, ((u: string | null) => void)[]>();
let queued: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

// one request for every path asked in the same tick
function flush() {
  const paths = queued;
  queued = [];
  timer = null;
  fetch("/api/github", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paths }) })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((m: Record<string, string | null>) => {
      for (const p of paths) {
        const u = m[p] ?? null;
        known.set(p, u);
        for (const f of waiting.get(p) ?? []) f(u);
        waiting.delete(p);
      }
    });
}

// undefined while asking, null when the folder is not on GitHub
export function useGithub(path: string | undefined): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(() => (path ? known.get(path) : null));
  useEffect(() => {
    if (!path) return setUrl(null);
    if (known.has(path)) return setUrl(known.get(path) ?? null);
    setUrl(undefined);
    let live = true;
    const list = waiting.get(path) ?? [];
    if (list.length === 0) queued.push(path);
    waiting.set(path, [...list, (u) => live && setUrl(u)]);
    timer ??= setTimeout(flush, 0);
    return () => {
      live = false;
    };
  }, [path]);
  return url;
}

export const GithubMark = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

// "owner/repo" (plus the path inside it, when there is one) linking to GitHub; nothing when the folder has no GitHub remote.
// Inside a card that is itself a link, pass inCard: it opens with window.open so no <a> sits inside an <a>.
// showMissing: say "local only · not on GitHub" when the folder has no GitHub remote (the truth is missing, say so).
export function GithubLink({ path, inCard, showMissing, className = "" }: { path: string | undefined; inCard?: boolean; showMissing?: boolean; className?: string }) {
  const url = useGithub(path);
  if (url === null && showMissing)
    return (
      <span title={t("This folder is not a git repository with a GitHub remote, so it exists only on this computer")} className={`inline-flex min-w-0 items-center gap-1.5 text-faint opacity-70 ${className}`}>
        <GithubMark size={13} />
        <span className="truncate">{t("local only · not on GitHub")}</span>
      </span>
    );
  if (!url) return null;
  const label = url.replace("https://github.com/", "").replace(/\/(tree|blob)\/[^/]+/, " /");
  const cls = `inline-flex min-w-0 items-center gap-1.5 text-faint hover:text-ink ${className}`;
  const body = (
    <>
      <GithubMark size={13} />
      <span className="truncate">{label}</span>
    </>
  );
  if (inCard)
    return (
      <span
        role="link"
        tabIndex={0}
        title={url}
        className={`${cls} cursor-pointer hover:underline`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          window.open(url, "_blank", "noopener");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            window.open(url, "_blank", "noopener");
          }
        }}
      >
        {body}
      </span>
    );
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={url} className={`${cls} hover:underline`}>
      {body}
    </a>
  );
}
