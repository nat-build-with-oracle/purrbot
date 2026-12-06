// The Workspaces page: switch, import a team (team file or team charter), delete, reset. Its state lives here.
import { Check, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deleteWorkspace, upload, importWorkspace, type Workspace } from "../api";
import { shortPath } from "../util";
import { BRAND, NEW_FRAME } from "../look";
import { useWorkspace } from "./context";
import { NewWorkspaceButton, ResetPanel } from "./WorkspaceControls";
import { SiteWorkspacesPage, type TeamChoice } from "./SiteWorkspacesPage";

export function WorkspacesPage() {
  const { id, list, switchTo, reload } = useWorkspace();
  const [type, setType] = useState<"fleet" | "charter" | "openbot">("openbot");
  const filePick = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // charter: pick one team (Nat 2026-11-29: "Team Charter บอกชื่อบริษัท ... ได้ Session ... Session บอก Team Member")
  const [teams, setTeams] = useState<TeamChoice[]>([]);
  const [team, setTeam] = useState("");
  useEffect(() => {
    if (type !== "charter" || !path) return setTeams([]);
    fetch(`/api/teams?path=${encodeURIComponent(path)}`)
      .then((r) => r.json())
      .then((d) => setTeams(d.teams ?? []))
      .catch(() => setTeams([]));
  }, [type, path]);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) =>
        setPath(
          type === "fleet"
            ? (c.teamFilePath ?? "")
            : type === "charter"
              ? (c.charterPath ?? "")
              : "~/Downloads/openbot-export-2026-11-27.zip",
        ),
      )
      .catch(() => {});
    setPreview(null);
  }, [type]);
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const w = await importWorkspace({ type, path, name, save, team: type === "charter" && team ? team : undefined });
      setPreview(w);
      if (save) {
        reload();
        switchTo(w.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (NEW_FRAME)
    return (
      <SiteWorkspacesPage
        id={id}
        list={list}
        switchTo={switchTo}
        reload={reload}
        type={type}
        setType={setType}
        filePick={filePick}
        path={path}
        setPath={setPath}
        name={name}
        setName={setName}
        preview={preview}
        setPreview={setPreview}
        error={error}
        busy={busy}
        teams={teams}
        team={team}
        setTeam={setTeam}
        run={run}
      />
    );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 pt-12 pb-16">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="page-title text-[36px] leading-[1.1] font-bold tracking-[-0.03em]">Workspaces</h2>
            <p className="mt-2 text-soft">Like accounts: pick one and purrbot shows only its bots and sessions.</p>
          </div>
          <NewWorkspaceButton />
        </div>
        <div className="mt-6 grid gap-3">
          {list.map((w) => {
            const current = w.id === id;
            return (
              <div
                key={w.id}
                role="button"
                tabIndex={0}
                aria-pressed={current}
                onClick={() => !current && switchTo(w.id, { stay: true })}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !current && switchTo(w.id, { stay: true })}
                className={`group flex items-center gap-4 rounded-2xl border px-5 py-4 transition-colors duration-150 ${
                  current ? "border-ink bg-ink text-bg" : "border-line hover:border-[color-mix(in_oklab,var(--ink)_35%,var(--line))] hover:bg-side"
                }`}
              >
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${current ? "bg-bg/15" : "bg-raise"}`}>
                  {w.kind === "local" ? <img src={BRAND} alt="" width={26} height={26} className="shrink-0 rounded-[24%]" /> : <span className="text-[15px] font-bold">{w.bots}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15.5px] font-semibold">{w.name}</span>
                  <span className={`block truncate text-[12.5px] ${current ? "text-bg/75" : "text-faint"}`}>
                    {w.kind === "local"
                      ? "every Claude Code session on this computer"
                      : w.source?.type === "manual"
                        ? `${w.bots} bots · made in purrbot`
                        : `${w.bots} bots · ${w.source?.type === "charter" ? "team charter" : w.source?.type === "openbot" ? "OpenBot import" : "team file"} · ${shortPath(w.source?.path)}`}
                  </span>
                </span>
                {current ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold">
                    <Check size={16} /> Signed in
                  </span>
                ) : (
                  <span className="shrink-0 text-[13px] font-medium text-soft opacity-0 transition-opacity group-hover:opacity-100">Switch →</span>
                )}
                {w.kind !== "local" && (
                  <button
                    type="button"
                    aria-label={`Delete ${w.name}`}
                    title="Delete this workspace (its sessions stay on disk)"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await deleteWorkspace(w.id);
                      if (current) switchTo("local");
                      reload();
                    }}
                    className={`grid size-8 shrink-0 place-items-center rounded-md ${current ? "text-bg/70 hover:bg-bg/15 hover:text-bg" : "text-faint hover:bg-raise hover:text-danger"}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <h3 className="mt-12 text-[18px] font-semibold">Import a team</h3>
        <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
          <div className="space-y-1.5">
            {(
              [
                ["openbot", "OpenBot import (.zip or openbot-import.json)", "the file we made for OpenBot: agents with instructions, channels with a lead"],
                ["fleet", "Team file (fleet YAML)", "bots with soul, model and folder in one YAML file"],
                ["charter", "Team charter repo", "a repo with teams/<team>.yaml and oracles/<name>/config.yaml; each bot runs in its real body"],
              ] as const
            ).map(([t, label, note]) => (
              <label key={t} className="flex items-start gap-2">
                <input type="radio" checked={type === t} onChange={() => setType(t)} className="mt-1 accent-[#e8892b]" />
                <span>
                  {label}
                  <span className="block text-[12px] text-faint">{note}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="block">
            <span className="text-[12.5px] text-faint">{type === "charter" ? "Charter repo folder" : "File (path, Choose file…, or drop it here)"}</span>
            <span className="mt-1 flex gap-2">
              <input
                value={path}
                onChange={(e) => setPath(e.target.value)}
                onDrop={async (e) => {
                  const f = e.dataTransfer.files[0];
                  if (!f) return;
                  e.preventDefault();
                  const a = await upload(f);
                  setPath(a.path);
                }}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-[13px] outline-none"
              />
              {type !== "charter" && (
                <>
                  <input
                    ref={filePick}
                    type="file"
                    hidden
                    accept={type === "openbot" ? ".zip,.json" : ".yaml,.yml"}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setPath((await upload(f)).path);
                      e.target.value = "";
                    }}
                  />
                  <button type="button" onClick={() => filePick.current?.click()} className="shrink-0 rounded-lg border border-line px-3 text-[13px] font-medium hover:bg-side">
                    Choose file…
                  </button>
                </>
              )}
            </span>
          </label>
          {type === "charter" && teams.length > 0 && (
            <label className="block">
              <span className="text-[12.5px] text-faint">Team (one team = one workspace; or all of them)</span>
              <select value={team} onChange={(e) => (setTeam(e.target.value), setPreview(null))} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-[14px] outline-none">
                <option value="">All {teams.length} teams</option>
                {teams.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} · {t.members.length} members{t.machine ? ` · ${t.machine}` : ""}{t.session ? ` · session ${t.session}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-[12.5px] text-faint">Workspace name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.name ?? ""} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 outline-none" />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => run(false)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
              Preview
            </button>
            <button type="button" disabled={busy || !preview} onClick={() => run(true)} className="rounded-full bg-ginger-fill px-4 py-1.5 font-semibold text-ginger-ink hover:bg-ginger-hover disabled:opacity-50">
              Import and switch
            </button>
          </div>
          {error && <p className="text-danger">{error}</p>}
          {preview && (
            <div className="text-[13px]">
              <p className="font-medium">
                {preview.name}: {preview.bots.length} bots in {new Set(preview.bots.map((b) => b.team)).size} teams
              </p>
              <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-line">
                {preview.bots.map((b) => (
                  <li key={b.id} className="flex gap-3 border-b border-line/70 px-3 py-1.5 last:border-0">
                    <span className="w-40 shrink-0 truncate font-medium">{b.name}</span>
                    <span className="min-w-0 flex-1 truncate text-faint">{b.team} · {b.model ?? "default"} · {shortPath(b.cwd)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <ResetPanel onDone={() => {
          reload();
          switchTo("local");
        }} />
      </div>
    </div>
  );
}
