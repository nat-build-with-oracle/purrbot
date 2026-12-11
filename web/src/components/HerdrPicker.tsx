// Fork → run in herdr: choose where. Every machine and herdr session the herdr board knows (m5, white, the Mac
// mini...), with what is in each: spaces, agents, this bot's spaces, and where this session already runs.
// A session on this machine starts the fork right there; another machine gets a twin made by the board.
import { Monitor, X } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "../lib/i18n";

import type { UnwrapSchema } from "elysia";
import type { HerdrTarget } from "../../../server/models/herdr";

type Target = UnwrapSchema<typeof HerdrTarget>;
// GET /api/herdr/targets; `local` is the older servers' answer (no board), turned into sessions below
type Targets = { board: boolean; machine: string; sessions?: Target[]; local?: { name: string; status: string; workspaces: string[]; agents: number; botHere: number; originalHere: boolean }[]; suggested: string | null };

export function HerdrPicker({ sessionId, title, onClose, onDone }: { sessionId: string; title: string; onClose: () => void; onDone: () => void }) {
  const [targets, setTargets] = useState<Targets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [showStopped, setShowStopped] = useState(false);

  const [updating, setUpdating] = useState(true);
  useEffect(() => {
    // the last answer at once (server cache), then a fresh read replaces it
    const shape = (x: Targets) => {
      // without the board: the local herdr sessions in the same shape
      if (!x.sessions && x.local)
        x.sessions = x.local.map((l) => ({ ref: `${x.machine}:${l.name}`, machine: x.machine, name: l.name, local: true, ok: l.status === "running", error: l.status === "running" ? undefined : t("stopped"), spaces: l.workspaces.length, agents: l.agents, botSpaces: l.botHere ? [t("@n agent(s)", { "@n": l.botHere })] : [], originalHere: l.originalHere }));
      return x;
    };
    let live = true;
    const get = (fresh: boolean) => fetch(`/api/herdr/targets?session=${sessionId}${fresh ? "&fresh=1" : ""}`).then((r) => r.json() as Promise<Targets & { stale?: boolean }>);
    get(false)
      .then((x) => {
        if (!live) return;
        setTargets(shape(x));
        if (!x.stale) return setUpdating(false);
        return get(true).then((y) => live && (setTargets(shape(y)), setUpdating(false)));
      })
      .catch((e) => live && (setError((e as Error).message), setUpdating(false)));
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => {
      live = false;
      window.removeEventListener("keydown", k);
    };
  }, [sessionId]);

  const run = async (target: Target) => {
    setBusy(target.ref);
    setError(null);
    try {
      const r = await fetch(`/api/sessions/${sessionId}/fork-herdr`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target: target.ref }) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? t("HTTP @status", { "@status": r.status }));
      setDone(
        body.twin
          ? t("Forked as @session in @hsession @pane; the board is making its twin on @target and opens it in WezTerm when done.", {
              "@session": body.sessionId.slice(0, 8),
              "@hsession": body.hsession,
              "@pane": body.pane,
              "@target": target.ref,
            })
          : t("Running as @session in herdr @target (@pane). WezTerm opened.", {
              "@session": body.sessionId.slice(0, 8),
              "@target": target.ref,
              "@pane": body.pane,
            }),
      );
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const machines = [...new Set((targets?.sessions ?? []).map((s) => s.machine))];
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/25 pt-[10vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="max-h-[78vh] w-[min(640px,92vw)] overflow-hidden rounded-2xl border border-line bg-bg shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="text-[14px] font-semibold">{t("Run in herdr")}</span>
          <span className="min-w-0 truncate text-[12.5px] text-faint">{t("fork of “@title” · a new session id, this one stays here", { "@title": title })}</span>
          {updating && targets && <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-faint"><span className="size-2.5 animate-spin rounded-full border-2 border-faint border-t-transparent" /> {t("updating")}</span>}
          <button type="button" onClick={onClose} aria-label={t("Close")} className="ml-auto grid size-7 place-items-center rounded-md text-faint hover:bg-side hover:text-ink">
            <X size={15} />
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-2 py-2">
          {!targets && !error && <p className="px-3 py-3 text-[13px] text-faint">{t("Reading herdr on every machine…")}</p>}
          
          {machines.map((m) => (
            <div key={m} className="mb-2">
              <p className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">
                <Monitor size={12} /> {m} {m === targets?.machine ? `· ${t("this Mac")}` : ""}
              </p>
              {(() => {
                const stopped = targets!.sessions!.filter((s) => s.machine === m && !s.ok);
                return stopped.length && !showStopped ? (
                  <button type="button" onClick={() => setShowStopped(true)} className="order-last px-3 py-1 text-[12px] text-faint hover:text-ink">
                    + {t("@n stopped", { "@n": stopped.length })}
                  </button>
                ) : null;
              })()}
              {targets!.sessions!.filter((s) => s.machine === m && (s.ok || showStopped)).map((s) => (
                <button
                  key={s.ref}
                  type="button"
                  disabled={!s.ok || !s.local || Boolean(busy) || Boolean(done)}
                  title={!s.local ? t("another machine: the transcript has to travel there first (not built yet)") : undefined}
                  onClick={() => run(s)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-45 ${s.ref === targets!.suggested ? "bg-[color-mix(in_oklab,var(--ginger-fill)_14%,transparent)]" : "hover:bg-side"}`}
                >
                  <span className={`size-2 shrink-0 rounded-full ${s.ok ? "bg-[#3fae5f]" : "border border-faint"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-[13px] font-medium">{s.name}</span>
                      {s.ref === targets!.suggested && <span className="rounded-full bg-ginger-fill px-1.5 py-px text-[10.5px] font-semibold text-ginger-ink">{t("suggested")}</span>}
                      {s.originalHere && <span className="rounded-full border border-line px-1.5 py-px text-[10.5px] text-soft">{t("this session runs here")}</span>}
                      {!s.local && s.ok && <span className="rounded-full border border-line px-1.5 py-px text-[10.5px] text-soft">{t("other machine · soon")}</span>}
                    </span>
                    <span className="block truncate text-[12px] text-faint">
                      {s.ok ? `${t("@n spaces", { "@n": s.spaces })} · ${t("@n agents", { "@n": s.agents })}` : s.error}
                      {s.botSpaces.length
                        ? ` · ${t("this bot: @bots", { "@bots": s.botSpaces.slice(0, 3).join(", ") + (s.botSpaces.length > 3 ? "…" : "") })}`
                        : ""}
                    </span>
                  </span>
                  {busy === s.ref && <span className="size-3 animate-spin rounded-full border-2 border-ginger border-t-transparent" />}
                </button>
              ))}
            </div>
          ))}
        </div>
        {(error || done) && <p className={`border-t border-line px-4 py-2.5 text-[12.5px] ${error ? "text-danger" : "text-soft"}`}>{error ?? done}</p>}
      </div>
    </div>
  );
}
