// A bot's brain card: is its ψ/ searchable by meaning (maw brain), is recall on for chat, rebuild it.
import { BookMarked } from "lucide-react";
import { useEffect, useState } from "react";
import { type BrainStatus, getBrain, setBrain } from "./api";
import { BrainScene } from "./BrainScene";
import { ago } from "./util";

export function BrainCard({ cwd, name, title, model, workspace }: { cwd: string; name: string; title?: string; model?: string; workspace?: string }) {
  const [st, setSt] = useState<BrainStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scene, setScene] = useState<false | "build" | "view">(false);
  useEffect(() => {
    if (cwd) getBrain(cwd).then(setSt).catch(() => setSt(null));
  }, [cwd]);
  if (!cwd) return null;
  // building opens the full-screen brain scene; it streams the build and shows the real result
  const build = () => {
    setBusy(true);
    setMsg(null);
    setScene("build");
  };
  const toggle = async () => st && setSt(await setBrain(cwd, !st.on));
  const builtAt = st?.builtAt ? Date.parse(st.builtAt) : NaN;
  return (
    <section className="mt-8 rounded-2xl border border-line p-5">
      {scene && (
        <BrainScene
          name={name}
          cwd={cwd}
          body={{ cwd, name, title, model, workspace }}
          onDone={(s2) => (setSt(s2), setBusy(false), setMsg(`${s2.points} memories · built in ${s2.seconds ?? "?"} s`))}
          onClose={() => (setScene(false), setBusy(false), getBrain(cwd).then(setSt).catch(() => {}))}
          view={scene === "view" && st ? st : undefined}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <BookMarked size={18} className="text-ginger" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Brain</p>
          <p className="text-[13px] text-soft">
            {st?.here === false ? "This bot's folder is on another machine, so its brain is built there." : !st ? "…" : st.built ? `${st.points} notes searchable by meaning · built ${Number.isNaN(builtAt) ? "" : ago(builtAt)} · ${st.on ? "recalled before every chat turn" : "recall off"}` : "Not built yet. Its ψ/ notes become a brain it can recall from."}
          </p>
        </div>
        {st?.built && (
          <button
            type="button"
            role="switch"
            aria-checked={st.on}
            onClick={toggle}
            className={`relative h-6 w-11 rounded-full transition-colors ${st.on ? "bg-ginger-fill" : "bg-raise"}`}
            title={st.on ? "Recall on: purrbot looks up what this bot knows before each turn" : "Recall off"}
          >
            <span className={`absolute top-0.5 size-5 rounded-full bg-bg shadow transition-[left] ${st.on ? "left-[22px]" : "left-0.5"}`} />
          </button>
        )}
        {st?.built && st.here !== false && (
          <button type="button" onClick={() => setScene("view")} className="rounded-full bg-ink px-4 py-1.5 text-[13.5px] font-medium text-bg hover:opacity-85">
            View brain
          </button>
        )}
        <button type="button" onClick={build} disabled={busy || st?.here === false} className="rounded-full border border-line px-4 py-1.5 text-[13.5px] font-medium hover:bg-side disabled:text-faint">
          {busy ? "Building…" : !st?.built ? "Build brain" : st.pending ? `Add ${st.pending} pending` : "Rebuild"}
        </button>
      </div>
      {msg && <p className="mt-3 font-mono text-[12px] text-faint">{msg}</p>}
      {st?.built && st.here !== false && (
        // what a rebuild would change, so nobody has to press it just to find out
        <div className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] ${st.pending ? "bg-ginger-wash text-ink" : "bg-side text-soft"}`}>
          <span className={`size-2 shrink-0 rounded-full ${st.pending ? "bg-ginger-fill" : "bg-[#3fae5f]"}`} />
          {st.pending ? (
            <span className="min-w-0 truncate" title={st.newest}>
              <b>{st.pending} pending</b> · notes written since the last build, not searchable yet{st.newest ? ` · newest ${st.newest}` : ""}
            </span>
          ) : (
            <span>Up to date · every note is in the brain</span>
          )}
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">maw brain · EmbeddingGemma on this machine · nothing leaves it</p>
    </section>
  );
}
