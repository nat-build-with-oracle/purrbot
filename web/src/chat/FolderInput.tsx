// A folder box that finds repos (New bot's Folder, 2026-12-07): type any part of a repo's name or path and pick it from
// the list, as in New chat (folderPick.ts searchRows over every ghq repo). A typed path ("/opt/x", "~/x") stays as it
// is, and an empty box keeps the form's default. Arrow keys and Enter choose; Escape closes the list.
import { useEffect, useId, useMemo, useState } from "react";
import { shortPath } from "../lib/util";
import { t } from "../lib/i18n";
import { looksLikePath, searchRows } from "./folderPick";
import { loadRepos } from "./repos";

export function FolderInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className: string }) {
  const [repos, setRepos] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  useEffect(() => {
    void loadRepos().then((r) => setRepos(r?.repos ?? []));
  }, []);
  // words find repos; a path is already an answer, and a picked repo needs no list
  const rows = useMemo(() => (value.trim() && !looksLikePath(value) ? searchRows(value, [], repos, 8) : []), [value, repos]);
  const shown = open && rows.length > 0;
  const pick = (folder: string) => (onChange(folder), setOpen(false));
  return (
    <div className="relative">
      <input
        className={className}
        value={value}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => (onChange(e.target.value), setOpen(true), setActive(0))}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(rows.length - 1, a + 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
          else if (e.key === "Enter") (e.preventDefault(), pick(rows[active].folder));
          else if (e.key === "Escape") (e.preventDefault(), setOpen(false));
        }}
      />
      {shown && (
        <ul id={listId} role="listbox" aria-label={t("Repos")} className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-card p-1 shadow-lg">
          {rows.map((r, i) => (
            <li
              key={r.folder}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: the box keeps focus, so the list does not close before the pick lands
              onMouseDown={(e) => (e.preventDefault(), pick(r.folder))}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5 ${i === active ? "bg-raise" : ""}`}
            >
              <span className="shrink-0 text-[13px] font-semibold text-ink">{r.name}</span>
              <span className="min-w-0 truncate font-mono text-[11.5px] text-faint">{shortPath(r.folder)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
