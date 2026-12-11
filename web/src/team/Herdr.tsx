// The herdr commands that open this team in a terminal: the hook and Classic's chip row.
import { useEffect, useState } from "react";
import { showHerdr, type WsBot } from "../lib/api";
import { type Live } from "./shared";
import { t } from "../lib/i18n";

// the commands that open this team in herdr: `herdr --session <s>` here, `herdr --remote <ssh host> --session <s>` for
// members on another machine (host from herdr's saved machine list). A local one opens a WezTerm window in one click.
export function useHerdrCommands(rows: WsBot[], live: Record<string, Live>) {
  const [hosts, setHosts] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const say = (c: string, note: string) => (setNote((n) => ({ ...n, [c]: note })), setTimeout(() => setNote((n) => { const m = { ...n }; delete m[c]; return m; }), 3000));
  // "herdr --session X" -> X; a "--remote" command is not local
  const local = (c: string) => c.match(/^herdr --session (\S+)$/)?.[1];
  useEffect(() => {
    fetch("/api/machines")
      .then((r) => (r.ok ? r.json() : []))
      .then((ms: { label: string; host: string }[]) => {
        const h: Record<string, string> = {};
        for (const m of ms) if (m.host && m.host.includes("@")) h[m.host.split("@")[1].split(".")[0].toLowerCase()] = m.host;
        setHosts(h);
      })
      .catch(() => {});
  }, []);
  const cmds = new Set<string>();
  for (const b of rows) {
    const l = live[b.id];
    const session = (l?.local ? l?.herdr : l?.liveSession) || b.session;
    if (!session) continue;
    const machine = (l?.machine ?? b.machine ?? "").toLowerCase();
    const remote = l?.local === false ? hosts[machine.split(".")[0]] : null;
    cmds.add(remote ? `herdr --remote ${remote} --session ${session}` : `herdr --session ${session}`);
  }
  return {
    cmds: [...cmds],
    note,
    copied,
    local,
    open: (c: string) => void showHerdr(local(c)!).then((r) => say(c, r.how === "failed" ? t("could not open WezTerm") : r.how === "opened" ? t("window opened ✓") : t("window raised ✓"))).catch(() => say(c, t("could not open WezTerm"))),
    copy: (c: string) => void navigator.clipboard.writeText(c).then(() => (setCopied(c), setTimeout(() => setCopied(null), 1500))),
  };
}

// The one line to open this team in herdr yourself (Nat 2026-11-29: "command herdr?"): `herdr --session <s>` here,
// `herdr --remote <ssh host> --session <s>` for members on another machine (host from herdr's saved machine list).
export function HerdrCommands({ rows, live }: { rows: WsBot[]; live: Record<string, Live> }) {
  const { cmds, note, copied, local, open, copy } = useHerdrCommands(rows, live);
  if (!cmds.length)
    return <p className="mt-3 text-[12.5px] text-faint">{t("No herdr session in this team file: add")} <span className="font-mono">{t("session: <name>")}</span> {t("to it, then Open puts members there.")}</p>;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {cmds.map((c) => (
        <span key={c} className="flex items-center overflow-hidden rounded-lg border border-line bg-side font-mono text-[12.5px] text-soft">
          {/* a local session opens in a WezTerm window with one click; a remote one (--remote) can only be copied */}
          {local(c) ? (
            <button
              type="button"
              onClick={() => open(c)}
              title={t("Open this team's herdr session in a WezTerm window on this computer")}
              className="px-3 py-1.5 hover:text-ink"
            >
              {note[c] ?? `↗ ${c}`}
            </button>
          ) : (
            <span className="px-3 py-1.5">$ {c}</span>
          )}
          <button
            type="button"
            onClick={() => copy(c)}
            title={t("Copy the command to paste in a terminal yourself")}
            className="border-l border-line px-2.5 py-1.5 hover:text-ink"
          >
            {copied === c ? t("copied ✓") : t("copy")}
          </button>
        </span>
      ))}
    </div>
  );
}
