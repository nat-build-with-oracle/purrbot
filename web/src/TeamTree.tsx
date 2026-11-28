// Team charter mode: the fleet's teams and their members (laris-team charters), each member at its body.
// Start fresh opens a new session in the member's body with the token its config names.
import { ChevronRight, Crown, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { getTeams, type HerdrAgent, type SessionInfo, type Team } from "./api";
import { BotAvatar, keyOf } from "./identity";
import { statusOf } from "./lib";
import { shortPath } from "./util";

export function TeamTree({
  sessions,
  herdr,
  filter,
  activeCwd,
}: {
  sessions: SessionInfo[];
  herdr: HerdrAgent[];
  filter: string;
  activeCwd: string;
}) {
  const [data, setData] = useState<{ charter: string; host: string; teams: Team[]; error?: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showRemote, setShowRemote] = useState(() => localStorage.getItem("purrbot-team-remote") !== "0");
  useEffect(() => localStorage.setItem("purrbot-team-remote", showRemote ? "1" : "0"), [showRemote]);
  useEffect(() => {
    getTeams().then(setData).catch((e) => setData({ charter: "", host: "", teams: [], error: String(e.message) }));
  }, []);
  if (!data) return <p className="px-2 py-2 text-[13px] text-faint">Reading team charters…</p>;
  if (data.error) return <p className="px-2 py-2 text-[13px] text-danger">{data.error}</p>;

  const q = filter.trim().toLowerCase();
  return (
    <div>
      <div className="flex items-center justify-between px-2 pt-1 pb-2 text-[12px] text-faint">
        <span className="truncate" title={data.charter}>
          {shortPath(data.charter)} · on {data.host}
        </span>
        <label className="flex shrink-0 items-center gap-1.5">
          <input type="checkbox" checked={showRemote} onChange={(e) => setShowRemote(e.target.checked)} className="accent-[#e8892b]" />
          other machines
        </label>
      </div>
      {data.teams.map((t) => {
        const members = t.members.filter(
          (m) => (showRemote || m.local) && (!q || m.name.includes(q) || t.name.includes(q) || (m.role ?? "").toLowerCase().includes(q)),
        );
        if (!members.length) return null;
        const isOpen = open[t.name] ?? (Boolean(q) || members.some((m) => m.body && activeCwd.startsWith(m.body)));
        return (
          <div key={t.file} className="mt-0.5">
            <button
              type="button"
              onClick={() => setOpen({ ...open, [t.name]: !isOpen })}
              aria-expanded={isOpen}
              title={t.purpose}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] hover:bg-raise"
            >
              <ChevronRight size={13} className={`shrink-0 text-faint transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`} />
              <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
              <span className="text-[12px] text-faint tabular">{members.length}</span>
            </button>
            {isOpen &&
              members.map((m) => {
                const inBody = m.body ? sessions.filter((s) => s.cwd === m.body || (s.cwd ?? "").startsWith(`${m.body}/`)) : [];
                const st = statusOf(inBody, herdr);
                const here = Boolean(m.body && activeCwd && (activeCwd === m.body || activeCwd.startsWith(`${m.body}/`)));
                const usable = m.exists;
                return (
                  <div
                    key={m.name}
                    className={`group flex items-center gap-2 rounded-md py-1 pr-1 pl-6 ${here ? "bg-ink text-bg" : usable ? "hover:bg-raise" : "opacity-55"}`}
                    title={[m.role, m.body, m.machine ? `machine ${m.machine}` : null, m.token ? `token ${m.token}` : null].filter(Boolean).join("\n")}
                  >
                    <BotAvatar of={m.body ?? m.name} size={18} live={st.label !== "not running"} />
                    {usable ? (
                      <a href={`#/bot/${encodeURIComponent(keyOf(m.body!))}`} className="min-w-0 flex-1 truncate text-[13px]">
                        {m.name}
                      </a>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-[13px]">{m.name}</span>
                    )}
                    {m.lead && <Crown size={12} className="shrink-0 text-ginger" aria-label="lead" />}
                    {!m.local && <span className={`shrink-0 text-[11px] ${here ? "text-bg/75" : "text-faint"}`}>{m.machine}</span>}
                    {m.local && !m.exists && <span className="shrink-0 text-[11px] text-faint">{m.body ? "no folder" : "no config"}</span>}
                    {usable && (
                      <a
                        href={`#/new?cwd=${encodeURIComponent(m.body!)}${m.token ? `&auth=${encodeURIComponent(`token:${m.token}`)}` : ""}`}
                        title={`Start fresh in ${m.body}${m.token ? ` with token ${m.token}` : ""}`}
                        className={`grid size-6 shrink-0 place-items-center rounded-md ${here ? "hover:bg-bg/15" : "text-faint hover:bg-bg hover:text-ink"}`}
                      >
                        <Plus size={13} />
                      </a>
                    )}
                  </div>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}
