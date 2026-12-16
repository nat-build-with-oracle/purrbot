// Proof: what every turn REALLY ran (Nat 2026-11-29: "proove about use claude code agent sdk or claude -p ... vs zai",
// "ui log page ? prooving page?"). Each row is written by the server when the turn starts (proof.ts): the engine, the
// child process it started, where its API calls go, the credential NAMES it carried and the model that answered.
// "Run the check" sends one tiny turn per engine x credential (scripts/prove-engine.ts) and shows the raw result.
// The newer looks follow their Paper designs: Purple under the Settings | Your data | Proof tabs, the counts beside the
// check; the Claude look four quiet counts, the check in one row, then every turn.
import { useEffect, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { BotAvatar } from "./identity";
import { SelectBox } from "./SettingsPage";
import { t } from "../lib/i18n";

type P = { at: number; session: string; cwd: string; engine: string; engineName: string; process: string | null; viaP: boolean; sdkStdio: boolean | null; dest: string; creds: string[]; model: string | null; claudeCode: string | null };

const isZai = (p: P) => /z\.ai/.test(p.dest) || /^glm/i.test(p.model ?? "");

// ── the newer looks ──
// a turn whose calls left api.anthropic.com went to another provider (Z.ai, or any ANTHROPIC_BASE_URL)
const viaProvider = (p: P) => isZai(p) || !/^api\.anthropic\.com\b/.test(p.dest);
// "claude -p" is the command itself, so it stays as written
const ENGINES: Record<string, string> = { pool: t("Agent SDK · warm pool"), oneshot: t("Agent SDK · one-shot"), cli: "claude -p" };
const engineLabel = (p: P) => ENGINES[p.engine] ?? p.engineName;
// Claude models by family ("opus", not "claude-opus-5-5"), as in the designs; other providers keep their own name
const modelLabel = (p: P, other: string) => `${isZai(p) ? "Z.ai" : viaProvider(p) ? other : "Claude"} · ${viaProvider(p) ? (p.model ?? "?") : (p.model ?? "?").replace(/^claude-/, "").replace(/(-\d+)+$/, "")}`;
// the process line with session UUIDs cut to 8 characters (the full line stays in the tooltip)
const procShort = (s: string | null) => s ? s.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "$1") : t("(process not found)");
// "api.anthropic.com (Claude, default)": the host is the fact; the note in brackets repeats the model chip
const destLabel = (p: P) => p.dest.replace(/\s*\(.*\)$/, "");
const agoLong = (at: number) => {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return t("just now");
  if (s < 3600) return t("@n min ago", { "@n": Math.floor(s / 60) });
  if (s < 86400) return t("@n h ago", { "@n": Math.floor(s / 3600) });
  if (s < 86400 * 7) return t("@n d ago", { "@n": Math.floor(s / 86400) });
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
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

const EVENTS: BusEventType[] = ["proof.changed"];

export function ProofPage() {
  const [rows, setRows] = useState<P[] | null>(null);
  const [token, setToken] = useState("");
  const [tokens, setTokens] = useState<string[]>([]);
  const [run, setRun] = useState<{ busy: boolean; output?: string; ok?: boolean }>({ busy: false });
  const load = () => fetch("/api/proof?limit=300").then((r) => r.json()).then(setRows).catch(() => setRows([]));
  useEffect(() => {
    fetch("/api/auth").then((r) => r.json()).then((a) => setTokens(a.tokens ?? [])).catch(() => {});
  }, []);
  // a new proof row is told on the bus (sessions/proof.ts logProof); on focus and a slow safety poll too
  useLive(EVENTS, () => void load());
  const check = async () => {
    setRun({ busy: true });
    const r = await fetch("/api/proof/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(token ? { token } : {}) }).then((x) => x.json()).catch((e) => ({ ok: false, output: String(e) }));
    setRun({ busy: false, ...r });
    load();
  };
  const n = rows?.length ?? 0;
  const count = (f: (p: P) => boolean) => (rows ?? []).filter(f).length;

  // shared by both newer looks: the counts, the token picker's choices, each turn's facts
  const sdk = count((p) => p.engine === "pool" || p.engine === "oneshot");
  const cli = count((p) => p.engine === "cli");
  const other = count(viaProvider);
  const tokenOptions = (
    <>
      <option value="">{t("Server env only")}</option>
      {tokens.map((tok) => (
        <option key={tok} value={tok}>
          {t("Server env + token @token", { "@token": tok })}
        </option>
      ))}
    </>
  );
  const sameAs = `bun scripts/prove-engine.ts${token ? ` --token ${token}` : ""}`;
  const meta = (p: P) =>
    t("@folder · session @id@code", {
      "@folder": p.cwd.split("/").slice(-1)[0],
      "@id": p.session.slice(0, 8),
      "@code": p.claudeCode ? t(" · Claude Code @version", { "@version": p.claudeCode }) : "",
    });
  const empty = rows?.length === 0 && <p className="text-[13px] leading-[18px] text-soft">{t("No turns logged yet. Every turn from now on writes a row here.")}</p>;
  const loading = rows === null && <p className="text-[13px] leading-[18px] text-faint">{t("reading…")}</p>;

  // One Proof page in every look, like Settings (Nat 2026-12-08: "make ux menu consistency of each theme").
  // The Claude look (flame) and Build with Oracle, its Paper design: the serif heading, four quiet counts, the check in one
  // row (its output under it), then every turn with soft coloured chips.
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="@container mx-auto flex max-w-[944px] flex-col sp-gap-22 px-8 pt-9 pb-12">
        <div className="flex flex-col gap-1.5">
          <a href="#/settings" className="hit w-fit text-[13px] leading-4 text-mute hover:text-ink">{t("← Settings")}</a>
          <h2 className="page-title text-[34px] leading-10">{t("Proof")}</h2>
          <p className="max-w-[700px] text-[14px] leading-5 text-mute">
            {t("What every turn really ran: the engine, the process, where its calls went, which login it used (names only, never a value) and the model that answered.")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-4">
          {(
            [
              [t("Agent SDK turns"), sdk],
              [t("claude -p turns"), cli],
              [t("Provider turns"), other],
              [t("Claude turns"), n - other],
            ] as const
          ).map(([label, v]) => (
            <div key={label} className="flex flex-col gap-1 rounded-[14px] border border-raise px-4 sp-py-13">
              <p className="text-[12px] leading-4 text-faint">{label}</p>
              <p className="text-[26px] leading-[30px] font-semibold tabular">
                {v}
                <span className="text-[13px] font-normal text-faint"> / {n}</span>
              </p>
            </div>
          ))}
        </div>
        <section className="flex flex-col gap-3.5 rounded-[14px] border border-raise sp-px-18 py-4">
          <div className="flex flex-col gap-x-6 gap-y-3 @min-[640px]:flex-row @min-[640px]:items-center">
            <div className="flex min-w-0 grow flex-col gap-1">
              <h3 className="text-[15px] leading-5 font-semibold">{t("Run the check")}</h3>
              <p className="text-[13px] leading-[18px] text-mute">{t("One tiny turn per engine and login, in a scratch folder. Each must answer PONG.")}</p>
              <p className="text-[12px] leading-4 text-faint">
                {t("Same as")} <span className="font-mono text-[11.5px] text-soft">{sameAs}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-x-6 gap-y-2 max-[420px]:flex-wrap">
              <SelectBox
                wrap="w-[170px]"
                aria-label={t("Credentials to test")}
                title={t("Server env always; add a maw token to test Claude too.")}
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
                {run.busy ? t("Running… (about a minute)") : t("Run the check")}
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
            {t("Every turn")} <span className="text-[13px] font-normal text-faint">{t("· newest first · kept in")}{" "}</span>
            <span className="font-mono text-[12px] font-normal text-faint">~/.config/purrbot/proof-log.jsonl</span>
          </h3>
          {loading}
          {empty}
          {!!rows?.length && (
            <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">
              {rows.map((p) => (
                <a key={`${p.session}:${p.at}`} href={`#/s/${p.session}`} className="flex items-start gap-3 border-b border-line px-4 row-y-12 last:border-b-0 hover:bg-raise/40">
                  <BotAvatar of={p.cwd} size={30} />
                  <div className="flex min-w-0 grow flex-col sp-gap-5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ClaudeChip tone={p.engine === "cli" ? "cli" : p.engine === "omp" ? "omp" : "sdk"} title={p.engineName}>
                        {engineLabel(p)}
                      </ClaudeChip>
                      <ClaudeChip tone={viaProvider(p) ? "provider" : "claude"}>{modelLabel(p, t("Provider"))}</ClaudeChip>
                      <ClaudeChip tone="plain" title={p.dest}>
                        → {destLabel(p)}
                      </ClaudeChip>
                      <ClaudeChip tone="plain" title={t("The credential names this turn carried; never a value")}>
                        {p.creds.join(", ") || t("no credential env")}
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
