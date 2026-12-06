// Proof: what every turn REALLY ran (Nat 2026-11-29: "proove about use claude code agent sdk or claude -p ... vs zai",
// "ui log page ? prooving page?"). Each row is written by the server when the turn starts (proof.ts): the engine, the
// child process it started, where its API calls go, the credential NAMES it carried and the model that answered.
// "Run the check" sends one tiny turn per engine x credential (scripts/prove-engine.ts) and shows the raw result.
import { useEffect, useState } from "react";
import { BotAvatar } from "./identity";
import { ago } from "./util";

type P = { at: number; session: string; cwd: string; engine: string; engineName: string; process: string | null; viaP: boolean; sdkStdio: boolean | null; dest: string; creds: string[]; model: string | null; claudeCode: string | null };

const isZai = (p: P) => /z\.ai/.test(p.dest) || /^glm/i.test(p.model ?? "");
const Chip = ({ tone, children }: { tone: "sdk" | "cli" | "omp" | "zai" | "claude" | "plain"; children: React.ReactNode }) => {
  const c = {
    sdk: "bg-[#efeaff] text-[#5b3db8] dark:bg-[#2a2244] dark:text-[#c2b1ff]",
    cli: "bg-[#e7f0ff] text-[#2456b3] dark:bg-[#1d2a44] dark:text-[#9cc0ff]",
    omp: "bg-[#e6f6f7] text-[#1f6f78]",
    zai: "bg-[#fff3d6] text-[#8a6300] dark:bg-[#3a2f14] dark:text-[#f1cf7a]",
    claude: "bg-ginger-wash text-ginger",
    plain: "bg-side text-soft",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${c}`}>{children}</span>;
};

export function ProofPage() {
  const [rows, setRows] = useState<P[] | null>(null);
  const [token, setToken] = useState("");
  const [tokens, setTokens] = useState<string[]>([]);
  const [run, setRun] = useState<{ busy: boolean; output?: string; ok?: boolean }>({ busy: false });
  const load = () => fetch("/api/proof?limit=300").then((r) => r.json()).then(setRows).catch(() => setRows([]));
  useEffect(() => {
    load();
    fetch("/api/auth").then((r) => r.json()).then((a) => setTokens(a.tokens ?? [])).catch(() => {});
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  const check = async () => {
    setRun({ busy: true });
    const r = await fetch("/api/proof/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(token ? { token } : {}) }).then((x) => x.json()).catch((e) => ({ ok: false, output: String(e) }));
    setRun({ busy: false, ...r });
    load();
  };
  const n = rows?.length ?? 0;
  const count = (f: (p: P) => boolean) => (rows ?? []).filter(f).length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-10 pb-16">
        <h2 className="page-title text-[40px] leading-[1.05] font-bold tracking-[-0.03em]">Proof</h2>
        <p className="mt-2 max-w-[70ch] text-[15px] text-soft">
          What every turn really ran: the engine, the process the server started, where its API calls went, which credential it carried (names only, never a value) and the model that answered.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Agent SDK", count((p) => p.engine === "pool" || p.engine === "oneshot")],
            ["claude -p", count((p) => p.engine === "cli")],
            ["Z.ai", count(isZai)],
            ["Claude", count((p) => !isZai(p))],
          ].map(([l, v]) => (
            <div key={String(l)} className="rounded-2xl border border-line px-4 py-3">
              <p className="text-[12px] text-faint">{l} turns</p>
              <p className="text-[26px] font-bold tabular">{v}<span className="text-[13px] font-normal text-faint"> / {n}</span></p>
            </div>
          ))}
        </div>

        <section className="mt-8 rounded-2xl border border-line p-5">
          <p className="text-[15px] font-semibold">Run the check</p>
          <p className="mt-1 text-[13px] text-soft">
            One tiny turn ("reply with the single word PONG") per engine and credential, in a scratch folder. Server env always; add a maw token to test Claude too.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select value={token} onChange={(e) => setToken(e.target.value)} className="rounded-lg border border-line bg-bg px-3 py-1.5 text-[13px]">
              <option value="">Server env only</option>
              {tokens.map((t) => (
                <option key={t} value={t}>Server env + token {t}</option>
              ))}
            </select>
            <button type="button" disabled={run.busy} onClick={check} className="rounded-full bg-ginger-fill px-4 py-1.5 text-[13.5px] font-semibold text-ginger-ink hover:bg-ginger-hover disabled:opacity-60">
              {run.busy ? "Running… (about a minute)" : "Run the check"}
            </button>
            <span className="text-[12px] text-faint">same as <span className="font-mono">bun scripts/prove-engine.ts --token &lt;name&gt;</span></span>
          </div>
          {run.output && <pre className={`mt-3 max-h-[420px] overflow-auto rounded-xl p-3 font-mono text-[12px] whitespace-pre-wrap ${run.ok ? "bg-code" : "bg-[#fdecef] text-[#a12c4b]"}`}>{run.output}</pre>}
        </section>

        <h3 className="mt-10 text-[15px] font-semibold">Every turn <span className="font-normal text-faint">· newest first · kept in ~/.config/purrbot/proof-log.jsonl</span></h3>
        {rows === null && <p className="mt-3 text-soft">…</p>}
        {rows?.length === 0 && <p className="mt-3 text-soft">No turns logged yet. Every turn from now on writes a row here.</p>}
        <div className="mt-3 divide-y divide-line rounded-2xl border border-line">
          {(rows ?? []).map((p) => (
            <a key={`${p.session}:${p.at}`} href={`#/s/${p.session}`} className="flex items-start gap-3 px-4 py-3 hover:bg-side">
              <BotAvatar of={p.cwd} size={30} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone={p.engine === "cli" ? "cli" : p.engine === "omp" ? "omp" : "sdk"}>{p.engineName}</Chip>
                  <Chip tone={isZai(p) ? "zai" : "claude"}>{isZai(p) ? "Z.ai" : "Claude"} · {p.model ?? "?"}</Chip>
                  <Chip tone="plain">→ {p.dest}</Chip>
                  <Chip tone="plain">{p.creds.join(", ") || "no credential env"}</Chip>
                </div>
                <p className="mt-1 truncate font-mono text-[11.5px] text-faint" title={p.process ?? ""}>{p.process ?? "(process not found)"}</p>
                <p className="mt-0.5 truncate text-[12px] text-soft">{p.cwd.split("/").slice(-1)[0]} · session {p.session.slice(0, 8)}{p.claudeCode ? ` · Claude Code ${p.claudeCode}` : ""}</p>
              </div>
              <span className="shrink-0 text-[12px] text-faint tabular">{ago(p.at)}</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
