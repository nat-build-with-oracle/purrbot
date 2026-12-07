// Proof: what every turn REALLY ran (Nat 2026-11-29: "proove about use claude code agent sdk or claude -p ... vs zai",
// "ui log page ? prooving page?"). Each row is written by the server when the turn starts (proof.ts): the engine, the
// child process it started, where its API calls go, the credential NAMES it carried and the model that answered.
// "Run the check" sends one tiny turn per engine x credential (scripts/prove-engine.ts) and shows the raw result.
// The newer looks follow their Paper designs: Purple under the Settings | Your data | Proof tabs, the counts beside the
// check; the Claude look four quiet counts, the check in one row, then every turn.
import { useEffect, useState } from "react";
import { BotAvatar } from "./identity";
import { ago } from "./util";
import { LOOK, NEW_FRAME } from "./look";
import { SelectBox, SettingsTabs } from "./SettingsPage";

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

// ── the newer looks ──
// a turn whose calls left api.anthropic.com went to another provider (Z.ai, or any ANTHROPIC_BASE_URL)
const viaProvider = (p: P) => isZai(p) || !/^api\.anthropic\.com\b/.test(p.dest);
const ENGINES: Record<string, string> = { pool: "Agent SDK · warm pool", oneshot: "Agent SDK · one-shot", cli: "claude -p" };
const engineLabel = (p: P) => ENGINES[p.engine] ?? p.engineName;
// Claude models by family ("opus", not "claude-opus-5-5"), as in the designs; other providers keep their own name
const modelLabel = (p: P, other: string) => `${isZai(p) ? "Z.ai" : viaProvider(p) ? other : "Claude"} · ${viaProvider(p) ? (p.model ?? "?") : (p.model ?? "?").replace(/^claude-/, "").replace(/(-\d+)+$/, "")}`;
// the process line with session UUIDs cut to 8 characters (the full line stays in the tooltip)
const procShort = (s: string | null) => s ? s.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "$1") : "(process not found)";
// "api.anthropic.com (Claude, default)": the host is the fact; the note in brackets repeats the model chip
const destLabel = (p: P) => p.dest.replace(/\s*\(.*\)$/, "");
const agoLong = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
// Purple's chips: the engine filled, the model outlined, the rest quiet
const PURPLE_CHIP = {
  sdk: "bg-select py-0.5 font-semibold text-ginger",
  cli: "border border-ink py-px font-mono text-[11px] font-bold",
  omp: "bg-[#e6f6f7] py-0.5 font-semibold text-[#1f6f78] dark:bg-[#15302f] dark:text-[#7fd3d6]",
  model: "border border-[#dcddeb] py-px font-semibold dark:border-line",
  plain: "bg-[#f0f0f5] py-0.5 text-soft dark:bg-raise",
};
const PurpleChip = ({ tone, title, children }: { tone: keyof typeof PURPLE_CHIP; title?: string; children: React.ReactNode }) => (
  <span title={title} className={`inline-flex max-w-full items-center truncate rounded-full px-2 text-[11.5px] leading-[15px] ${PURPLE_CHIP[tone]}`}>
    {children}
  </span>
);
// the Claude look's chips: soft fills, one colour per engine and per kind of model
const CLAUDE_CHIP = {
  sdk: "bg-[#efeaff] text-[#5b3db8] dark:bg-[#2a2244] dark:text-[#c2b1ff]",
  cli: "bg-[#e7f0ff] text-[#2456b3] dark:bg-[#1d2a44] dark:text-[#9cc0ff]",
  omp: "bg-[#e6f6f7] text-[#1f6f78] dark:bg-[#15302f] dark:text-[#7fd3d6]",
  claude: "bg-[#f6e9e3] text-[#a4492c] dark:bg-[#33231d] dark:text-[#e39a7c]",
  provider: "bg-[#fff3d6] text-[#8a6300] dark:bg-[#3a2f14] dark:text-[#f1cf7a]",
  plain: "bg-code text-soft",
};
const ClaudeChip = ({ tone, title, children }: { tone: keyof typeof CLAUDE_CHIP; title?: string; children: React.ReactNode }) => (
  <span title={title} className={`inline-flex h-[21px] max-w-full items-center truncate rounded-full px-2 text-[11.5px] leading-[14px] font-semibold ${CLAUDE_CHIP[tone]}`}>
    {children}
  </span>
);
// every PONG in the check's output stands out: that is the answer each engine must give
const withPong = (s: string, cls: string) => s.split(/(PONG)/).map((part, i) => (part === "PONG" ? <b key={i} className={cls}>PONG</b> : part));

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

  if (!NEW_FRAME)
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

  // shared by both newer looks: the counts, the token picker's choices, each turn's facts
  const sdk = count((p) => p.engine === "pool" || p.engine === "oneshot");
  const cli = count((p) => p.engine === "cli");
  const other = count(viaProvider);
  const tokenOptions = (
    <>
      <option value="">Server env only</option>
      {tokens.map((t) => (
        <option key={t} value={t}>
          Server env + token {t}
        </option>
      ))}
    </>
  );
  const sameAs = `bun scripts/prove-engine.ts${token ? ` --token ${token}` : ""}`;
  const meta = (p: P) => `${p.cwd.split("/").slice(-1)[0]} · session ${p.session.slice(0, 8)}${p.claudeCode ? ` · Claude Code ${p.claudeCode}` : ""}`;
  const empty = rows?.length === 0 && <p className="text-[13px] leading-[18px] text-soft">No turns logged yet. Every turn from now on writes a row here.</p>;
  const loading = rows === null && <p className="text-[13px] leading-[18px] text-faint">reading…</p>;

  // Purple (lilac), its Paper design: the tabs, "Proof, every turn.", four counts in a 2 x 2 block beside the check
  // card (its output in a quiet box, PONG in green), then every turn with outlined chips.
  if (LOOK === "purple") {
    const stats: [React.ReactNode, number][] = [
      ["Agent SDK turns", sdk],
      [
        <>
          <span className="font-mono text-[11.5px]">claude -p</span> turns
        </>,
        cli,
      ],
      ["Claude turns", n - other],
      ["Other provider turns", other],
    ];
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="@container flex flex-col gap-[18px] px-14 pt-3 pb-14 max-[700px]:px-5">
          <SettingsTabs at="proof" />
          <div className="flex flex-col gap-2.5">
            <h2 className="page-title text-[56px] leading-[58px] max-[700px]:text-[40px] max-[700px]:leading-[44px]">
              Proof, <span className="text-ginger">every turn.</span>
            </h2>
            <p className="text-[14px] leading-5 text-soft">What each turn really ran: the engine, the process, where its calls went, and the model that answered.</p>
          </div>
          <div className="flex flex-col gap-5 @min-[860px]:flex-row @min-[860px]:items-start">
            <div className="grid shrink-0 grid-cols-2 gap-2.5 @min-[860px]:w-[430px]">
              {stats.map(([label, v], i) => (
                <div key={i} className="flex flex-col justify-center gap-0.5 rounded-2xl border border-line bg-card px-4 py-3">
                  <p className="text-[12px] leading-4 text-faint">{label}</p>
                  <p className="text-[26px] leading-8 font-black tracking-[-0.02em] tabular">
                    {v}
                    <span className="text-[13px] font-normal tracking-normal text-faint"> / {n}</span>
                  </p>
                </div>
              ))}
            </div>
            <section className="flex min-w-0 grow flex-col gap-2.5 rounded-2xl border border-line bg-card px-[18px] py-3.5">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-[15px] leading-5 font-bold">Run the check</h3>
                <p className="text-[12.5px] leading-[17px] text-soft">One tiny turn per engine in a scratch folder: reply with PONG.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SelectBox
                  wrap=""
                  aria-label="Credentials to test"
                  title="Server env always; add a maw token to test Claude too."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="rounded-xl border border-[#dcddeb] bg-card py-2 pl-3 text-[13px] leading-4 outline-none focus:border-ginger/50 dark:border-line"
                >
                  {tokenOptions}
                </SelectBox>
                <button
                  type="button"
                  disabled={run.busy}
                  onClick={check}
                  className="rounded-[28px] bg-[#d7f36a] px-4 py-[9px] text-[14px] leading-[18px] font-bold whitespace-nowrap text-[#263409] hover:bg-[#cbe955] disabled:opacity-60"
                >
                  {run.busy ? "Running… (about a minute)" : "Run the check"}
                </button>
              </div>
              {run.output && (
                <pre
                  className={`max-h-[420px] overflow-auto rounded-[10px] px-3 py-2 font-mono text-[11.5px] leading-[17px] whitespace-pre-wrap ${run.ok ? "bg-bg text-soft" : "bg-[#fdecef] text-[#a12c4b] dark:bg-danger/10 dark:text-danger"}`}
                >
                  {run.ok ? withPong(run.output, "font-bold text-[#198154] dark:text-[#7fd6a6]") : run.output}
                </pre>
              )}
              <p className="font-mono text-[11px] leading-[15px] text-faint">same as {sameAs}</p>
            </section>
          </div>
          <div className="flex flex-col gap-2.5">
            <h3 className="text-[15px] leading-5 font-bold">
              Every turn <span className="text-[13px] font-normal text-faint">· newest first · kept in </span>
              <span className="font-mono text-[12px] font-normal text-faint">~/.config/purrbot/proof-log.jsonl</span>
            </h3>
            {loading}
            {empty}
            {!!rows?.length && (
              <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
                {rows.map((p) => (
                  <a key={`${p.session}:${p.at}`} href={`#/s/${p.session}`} className="flex items-start gap-3 border-b border-select px-4 py-2.5 last:border-b-0 hover:bg-bg">
                    <BotAvatar of={p.cwd} size={28} />
                    <div className="flex min-w-0 grow flex-col gap-1">
                      <div className="flex flex-wrap gap-[5px]">
                        <PurpleChip tone={p.engine === "cli" ? "cli" : p.engine === "omp" ? "omp" : "sdk"} title={p.engineName}>
                          {engineLabel(p)}
                        </PurpleChip>
                        <PurpleChip tone="model">{modelLabel(p, "Other provider")}</PurpleChip>
                        <PurpleChip tone="plain" title={p.dest}>
                          → {viaProvider(p) ? destLabel(p) : "Anthropic API"}
                        </PurpleChip>
                        <PurpleChip tone="plain" title="The credential names this turn carried; never a value">
                          {p.creds.join(", ") || "no credential env"}
                        </PurpleChip>
                      </div>
                      <p title={p.process ?? ""} className="truncate font-mono text-[11px] leading-[15px] text-faint">
                        {procShort(p.process)}
                      </p>
                      <p className="truncate text-[12px] leading-4 text-soft">{meta(p)}</p>
                    </div>
                    <span className="shrink-0 text-[12px] leading-4 text-faint tabular">{agoLong(p.at)}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // The Claude look (flame) and Build with Oracle, its Paper design: the serif heading, four quiet counts, the check in one
  // row (its output under it), then every turn with soft coloured chips.
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="@container mx-auto flex max-w-[944px] flex-col gap-[22px] px-8 pt-9 pb-12">
        <div className="flex flex-col gap-1.5">
          <a href="#/settings" className="w-fit text-[13px] leading-4 text-mute hover:text-ink">← Settings</a>
          <h2 className="page-title text-[34px] leading-10">Proof</h2>
          <p className="max-w-[700px] text-[14px] leading-5 text-mute">
            What every turn really ran: the engine, the process, where its calls went, which login it used (names only, never a value) and the model that answered.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-4">
          {(
            [
              ["Agent SDK turns", sdk],
              ["claude -p turns", cli],
              ["Provider turns", other],
              ["Claude turns", n - other],
            ] as const
          ).map(([label, v]) => (
            <div key={label} className="flex flex-col gap-1 rounded-[14px] border border-raise px-4 py-[13px]">
              <p className="text-[12px] leading-4 text-faint">{label}</p>
              <p className="text-[26px] leading-[30px] font-semibold tabular">
                {v}
                <span className="text-[13px] font-normal text-faint"> / {n}</span>
              </p>
            </div>
          ))}
        </div>
        <section className="flex flex-col gap-3.5 rounded-[14px] border border-raise px-[18px] py-4">
          <div className="flex flex-col gap-x-6 gap-y-3 @min-[640px]:flex-row @min-[640px]:items-center">
            <div className="flex min-w-0 grow flex-col gap-1">
              <h3 className="text-[15px] leading-5 font-semibold">Run the check</h3>
              <p className="text-[13px] leading-[18px] text-mute">One tiny turn per engine and login, in a scratch folder. Each must answer PONG.</p>
              <p className="text-[12px] leading-4 text-faint">
                Same as <span className="font-mono text-[11.5px] text-soft">{sameAs}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-x-6 gap-y-2 max-[420px]:flex-wrap">
              <SelectBox
                wrap="w-[170px]"
                aria-label="Credentials to test"
                title="Server env always; add a maw token to test Claude too."
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="h-9 rounded-[10px] border border-select bg-field pl-3 text-[13.5px] leading-[18px] outline-none focus:border-hint"
              >
                {tokenOptions}
              </SelectBox>
              <button
                type="button"
                disabled={run.busy}
                onClick={check}
                className="h-9 shrink-0 rounded-[9px] bg-ginger-fill px-4 text-[14px] leading-[18px] font-medium whitespace-nowrap text-ginger-ink hover:bg-ginger-hover disabled:opacity-60"
              >
                {run.busy ? "Running… (about a minute)" : "Run the check"}
              </button>
            </div>
          </div>
          {run.output && (
            <pre className={`max-h-[420px] overflow-auto rounded-[10px] px-3.5 py-3 font-mono text-[12px] leading-[18px] whitespace-pre-wrap ${run.ok ? "bg-code text-soft" : "bg-danger/10 text-danger"}`}>
              {run.ok ? withPong(run.output, "font-bold text-[#2f9e62] dark:text-[#5fc48a]") : run.output}
            </pre>
          )}
        </section>
        <div className="flex flex-col gap-2.5">
          <h3 className="text-[15px] leading-5 font-semibold">
            Every turn <span className="text-[13px] font-normal text-faint">· newest first · kept in </span>
            <span className="font-mono text-[12px] font-normal text-faint">~/.config/purrbot/proof-log.jsonl</span>
          </h3>
          {loading}
          {empty}
          {!!rows?.length && (
            <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">
              {rows.map((p) => (
                <a key={`${p.session}:${p.at}`} href={`#/s/${p.session}`} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-raise/40">
                  <BotAvatar of={p.cwd} size={30} />
                  <div className="flex min-w-0 grow flex-col gap-[5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ClaudeChip tone={p.engine === "cli" ? "cli" : p.engine === "omp" ? "omp" : "sdk"} title={p.engineName}>
                        {engineLabel(p)}
                      </ClaudeChip>
                      <ClaudeChip tone={viaProvider(p) ? "provider" : "claude"}>{modelLabel(p, "Provider")}</ClaudeChip>
                      <ClaudeChip tone="plain" title={p.dest}>
                        → {destLabel(p)}
                      </ClaudeChip>
                      <ClaudeChip tone="plain" title="The credential names this turn carried; never a value">
                        {p.creds.join(", ") || "no credential env"}
                      </ClaudeChip>
                    </div>
                    <p title={p.process ?? ""} className="truncate font-mono text-[11.5px] leading-[15px] text-faint">
                      {procShort(p.process)}
                    </p>
                    <p className="truncate text-[12px] leading-4 text-mute">{meta(p)}</p>
                  </div>
                  <span className="shrink-0 text-[12px] leading-4 text-faint tabular">{agoLong(p.at)}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
