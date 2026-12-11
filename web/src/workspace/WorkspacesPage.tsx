// The Workspaces page: switch, import a team (team file or team charter), delete, reset. Its state lives here.
import { useEffect, useRef, useState } from "react";
import { checkTeam, upload, importWorkspace, type TeamCheck, type Workspace } from "../lib/api";
import { CheckReport } from "./CheckReport";
import { useWorkspace } from "./context";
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
  const [check, setCheck] = useState<TeamCheck | null>(null);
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
  // a checked file sets the kind itself: its path and preview stay (the default path is for a kind picked by hand)
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) {
      checked.current = false;
      return;
    }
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
  // `as`: the kind and file a check just found (state is not set yet in the same tick); `start`: Start team after it
  const run = async (save: boolean, as?: { type: "fleet" | "openbot"; path: string }, start = false) => {
    setBusy(true);
    setError(null);
    const t = as?.type ?? type;
    try {
      const w = await importWorkspace({ type: t, path: as?.path ?? path, name, save, team: t === "charter" && team ? team : undefined });
      setPreview(w);
      if (save) {
        if (start) await fetch(`/api/workspaces/${w.id}/start`, { method: "POST" }).catch(() => {});
        reload();
        switchTo(w.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // a file dropped or picked (Nat 2026-12-07: drag a team file or zip in, check it, import it): uploaded, checked on the
  // server, its kind picked for you, and previewed when the check found no errors
  const took = async (f: File) => {
    setError(null);
    setPreview(null);
    setCheck(null);
    try {
      const c = await checkTeam((await upload(f)).path);
      setCheck(c);
      setPath(c.path);
      if (c.type && c.type !== type) {
        checked.current = true;
        setType(c.type);
      }
      if (c.ok && c.type) await run(false, { type: c.type, path: c.path });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // Import and start team: shown when the checked file gives a member sleep: longrun
  const startable = Boolean(check?.ok && preview?.bots.some((b) => b.sleep === "longrun"));
  const report = <CheckReport check={check} />;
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
        took={took}
        report={report}
        startable={startable}
      />
    );
}
