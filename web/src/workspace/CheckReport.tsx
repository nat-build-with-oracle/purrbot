// The team check of a dropped or picked file (team-check.ts on the server, Nat 2026-12-07: "เรามี compiler ในการ compile
// check ได้ป่ะ?"): what kind of file it is, then each error (no import) and warning (imports anyway), like a compiler.
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { type TeamCheck } from "../api";
import { shortPath } from "../util";

export function CheckReport({ check }: { check: TeamCheck | null }) {
  if (!check) return null;
  const errors = check.lines.filter((l) => l.level === "error").length;
  const warnings = check.lines.length - errors;
  const kind = check.type === "openbot" ? "OpenBot import" : check.type === "fleet" ? "team file" : "not a team";
  return (
    <div data-team-check={check.ok ? "ok" : "failed"} className="rounded-xl border border-line bg-side px-3.5 py-3 text-[13px] leading-[18px]">
      <p className="flex items-center gap-2 font-semibold">
        {check.ok ? <CircleCheck size={15} className="shrink-0 text-[#3f8f4f]" /> : <CircleAlert size={15} className="shrink-0 text-danger" />}
        <span className="min-w-0">
          Check: {kind}
          {check.type ? `, ${check.bots} bots${check.teams ? ` in ${check.teams} teams` : ""}` : ""} ·{" "}
          {errors ? `${errors} error${errors > 1 ? "s" : ""}` : "no errors"}
          {warnings ? `, ${warnings} warning${warnings > 1 ? "s" : ""}` : ""}
        </span>
      </p>
      {check.from && <p className="mt-0.5 truncate text-[12px] text-faint">from {shortPath(check.from)}: {check.path.split("/").pop()}</p>}
      {check.lines.length > 0 && (
        <ul className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto">
          {check.lines.map((l, i) => (
            <li key={i} className="flex items-start gap-2">
              {l.level === "error" ? <CircleAlert size={13} className="mt-[3px] shrink-0 text-danger" /> : <TriangleAlert size={13} className="mt-[3px] shrink-0 text-[#c4600e]" />}
              <span className="min-w-0">
                <span className="font-mono text-[12px] text-soft">{l.where}</span> {l.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!check.ok && check.type && <p className="mt-2 text-[12px] text-faint">Fix the errors in the file and drop it again; warnings do not stop an import.</p>}
    </div>
  );
}
