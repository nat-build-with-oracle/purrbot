// Pair a phone (Paper P1, Nat 2026-12-07: "make server scan to pair"): the computer shows a QR code, the phone's camera
// (or the purrbot app) scans it, opens the link and is paired. The link is this computer's tailnet address + the
// pairing token (pair.ts); it is made at run time by the server and never stored in the page.
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { apiUrl } from "../lib/host";
import { t } from "../lib/i18n";

import type { UnwrapSchema } from "elysia";
import type { SystemPairLink } from "../../../server/models/system";
type Pair = UnwrapSchema<typeof SystemPairLink>;

const STEPS = [t("Open the camera on your iPhone or iPad, or the purrbot app"), t("Point it at this code"), t("Tap the link. The phone is paired and opens Today.")];

export function PairPage() {
  const [p, setP] = useState<Pair | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const load = useCallback(() => {
    setErr(null);
    fetch(apiUrl("/api/pair"))
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
        return (await r.json()) as Pair;
      })
      .then(setP, (e: Error) => setErr(e.message));
  }, []);
  useEffect(load, [load]);
  const copy = (text: string, what: string) =>
    void navigator.clipboard?.writeText(text).then(() => (setCopied(what), setTimeout(() => setCopied((c) => (c === what ? null : c)), 1600)));
  const renew = async () => {
    if (!confirm(t("A new code unpairs every phone and tablet paired before. Make a new one?"))) return;
    const r = await fetch(apiUrl("/api/pair"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ renew: true }) });
    if (!r.ok) return setErr(t("Only the computer running purrbot can make a new code."));
    setP(null);
    load();
  };
  const done = () => (history.length > 1 ? history.back() : (location.hash = "#/"));
  const serve = p ? `tailscale serve --bg --https=${p.port + 1} http://127.0.0.1:${p.port}` : "";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[660px] flex-col gap-5 px-4 py-6 sm:px-6 sm:py-10">
        <section className="@container flex flex-col gap-5 rounded-[28px] border border-line bg-card p-5 shadow-[0_30px_80px_-40px_rgb(0_0_0/0.35)] sm:p-7">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] leading-4 font-bold tracking-[0.08em] text-ginger uppercase">{t("Scan to pair")}</span>
              <h1 className="text-[26px] leading-8 font-extrabold tracking-[-0.015em] text-ink">{t("Put purrbot on your phone")}</h1>
            </div>
            <button type="button" onClick={done} className="shrink-0 rounded-full bg-raise px-3.5 py-2 text-[14px] leading-[18px] font-semibold text-ink">
              {t("Done")}
            </button>
          </div>

          {err && <p className="rounded-xl bg-raise px-3.5 py-2.5 text-[14px] text-danger">{err}</p>}
          {!p && !err && <p className="text-[15px] text-soft">{t("Making the code…")}</p>}

          {p?.link && p.qr && (
            <>
              <div className="flex flex-col items-center gap-6 @min-[540px]:flex-row">
                <div
                  aria-label={t("QR code with the pairing link")}
                  role="img"
                  className="size-[220px] shrink-0 rounded-[22px] bg-white p-2.5 shadow-[0_0_0_1px_var(--line),0_12px_30px_-14px_color-mix(in_srgb,var(--ginger)_45%,transparent)] [&>svg]:size-full"
                  dangerouslySetInnerHTML={{ __html: p.qr }}
                />
                <ol className="flex flex-1 flex-col gap-3.5">
                  {STEPS.map((s, i) => (
                    <li key={s} className="flex items-start gap-3">
                      <span className={`grid size-[26px] shrink-0 place-items-center rounded-full text-[13px] font-extrabold ${i === 2 ? "bg-[#e6f4ec] text-[#198154] dark:bg-[#12301f] dark:text-[#6fd39b]" : "bg-ginger-wash text-ginger"}`}>{i + 1}</span>
                      <span className="text-[15px] leading-[21px] font-semibold text-ink">{s}</span>
                    </li>
                  ))}
                  <li className="pl-[38px] font-mono text-[12px] leading-[17px] text-soft">{t("The phone reaches this computer over your tailnet, so Tailscale must be on there.")}</li>
                </ol>
              </div>
              <div className="flex items-center gap-2.5 rounded-[14px] bg-raise py-2.5 pr-2.5 pl-3.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] leading-4 text-soft">{p.link.replace(/pair=.*$/, "pair=••••••••••••")}</span>
                <button type="button" onClick={() => copy(p.link!, "link")} className="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-[13px] leading-4 font-bold text-bg">
                  {copied === "link" ? <Check size={14} /> : <Copy size={14} />} {copied === "link" ? t("Copied") : t("Copy link")}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] leading-[18px] text-soft">{t("Keep this code private: it opens purrbot.")}</span>
                {p.here && (
                  <button type="button" onClick={() => void renew()} className="text-[13px] leading-[18px] font-bold text-danger">
                    {t("New code (unpairs every phone)")}
                  </button>
                )}
              </div>
            </>
          )}

          {p && !p.link && (
            <div className="flex flex-col gap-3">
              <p className="text-[15px] leading-[22px] text-ink">
                {t("A phone reaches purrbot through your tailnet, over HTTPS. Serve it there once, on this computer:")}
              </p>
              <div className="flex items-center gap-2.5 rounded-[14px] bg-raise py-2.5 pr-2.5 pl-3.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink">{serve}</code>
                <button type="button" onClick={() => copy(serve, "serve")} className="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-[13px] leading-4 font-bold text-bg">
                  {copied === "serve" ? <Check size={14} /> : <Copy size={14} />} {copied === "serve" ? t("Copied") : t("Copy")}
                </button>
              </div>
              <button type="button" onClick={load} className="flex items-center gap-1.5 self-start rounded-full bg-raise px-3.5 py-2 text-[14px] font-semibold text-ink">
                <RefreshCw size={14} /> {t("Check again")}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
