// The first screen of a hosted copy (ginger/lilac/flame.buildwithoracle.com) when no machine is chosen yet: which purrbot to talk to.
// There is no login. Any purrbot this computer can reach works: localhost on this computer, or another machine's https
// address on the tailnet (tailscale serve). The server must list this site in PURRBOT_SITES (the three are listed by default).
// The screen finds machines by itself (discover.ts): the ones this browser used, and the purrbots on their tailnet.
import { useEffect, useState } from "react";
import { ChevronRight, Monitor, ShieldCheck } from "lucide-react";
import { blockedByHttps, canonical, picking, setBackend, usedAt } from "../lib/host";
import { type Discovery, type Found, useDiscovery } from "../lib/discover";
import { BRAND } from "../lib/look";
import { t } from "../lib/i18n";
import hero from "../assets/cats/hero-wide.jpg"; // the whole picture, as in both designs (1200x800, cut to 720)

// purrbot itself answered, with a refusal (403, another status): its message shows as it is, in whatever language
class Answered extends Error {}

export function ConnectPage() {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null); // the origin that did not answer: "Connect anyway" uses it
  const [busy, setBusy] = useState(false);
  const d = useDiscovery();

  const use = (origin: string) => {
    setBackend(origin);
    location.reload();
  };

  // One machine answers on this computer or among the ones this browser used: go straight in. Not after "Change
  // machine": then the person is picking.
  useEffect(() => {
    if (!d.localDone || picking()) return;
    const ok = d.found.filter((f) => f.from !== "tailnet" && f.state === "ok");
    if (ok.length === 1) use(ok[0].origin);
  }, [d.localDone]); // eslint-disable-line react-hooks/exhaustive-deps

  async function connect(raw: string) {
    const origin = canonical(raw);
    setFailed(null);
    if (!origin) return setError(t("Type a machine, like localhost:<port> or https://<machine>."));
    if (blockedByHttps(origin)) return setError(t("This page is https, so the browser allows plain http only on this computer. Use the machine's https address."));
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${origin}/api/prefs`, { cache: "no-store" });
      if (r.status === 403) throw new Answered(t("purrbot there does not allow @host yet: add it to PURRBOT_SITES and restart it.", { "@host": location.host }));
      if (!r.ok) throw new Answered(t("purrbot answered @status.", { "@status": r.status }));
      use(origin);
    } catch (e) {
      // purrbot's own words about itself show as they are; any other error means it did not answer
      setError(e instanceof Answered ? e.message : t("No answer from @host. Is purrbot running there? Chrome may first ask to allow access to your local network.", { "@host": new URL(origin).host }));
      setFailed(origin);
    } finally {
      setBusy(false);
    }
  }

  // a found machine: a usable one is checked and opened; for one that cannot be used from here, say why
  const pick = (f: Found) => {
    if (f.state !== "pair" && f.state !== "site") return void connect(f.origin);
    setError(hintOf(f));
    setFailed(f.origin);
  };

  const form = (
    <form
      className="flex h-15 items-center gap-3 rounded-[18px] border border-select bg-raise pr-2.5 pl-5 shadow-[0_6px_24px_rgb(0_0_0/0.25)]"
      onSubmit={(e) => {
        e.preventDefault();
        void connect(value);
      }}
    >
      <Monitor size={18} className="shrink-0 text-mute" />
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("localhost:port or https://machine")}
        aria-label={t("Machine address")}
        spellCheck={false}
        autoCapitalize="off"
        className="min-w-0 flex-1 bg-transparent font-mono text-[14.5px] leading-5 outline-none placeholder:text-[#8f8f8f]"
      />
      <button
        type="submit"
        disabled={busy || !value.trim()}
        className="h-10 shrink-0 rounded-[10px] bg-ginger-fill px-4 text-[14.5px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-60"
      >
        {busy ? t("Checking…") : t("Connect")}
      </button>
    </form>
  );
  const errorBox = error && (
    <div className="w-full max-w-[560px] rounded-xl border border-line bg-side px-4 py-2.5 text-[13px] text-soft">
      {error}
      {failed && (
        <button type="button" onClick={() => use(failed)} className="ml-2 font-semibold text-ink underline-offset-2 hover:underline">
          {t("Connect anyway")}
        </button>
      )}
    </div>
  );

  // every look: the Paper design (c · 04 Connect): the blue point cat on a card, the
  // address box, the machines this browser used (and the purrbots on their tailnet)
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-7">
        <img src={BRAND} alt="" width={22} height={22} className="rounded-md" />
        <span className="brand-name text-[24px] leading-[30px] font-medium tracking-[-0.01em]"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
      </div>
      <div className="flex flex-1 items-center justify-center px-6 pb-24">
        <div className="flex w-full max-w-[560px] flex-col gap-7">
          <div className="flex h-[230px] items-center gap-2 overflow-hidden rounded-[20px] bg-[#f8f1e9]">
            <img src={hero} alt={t("A blue point Siamese cat beside a closed laptop")} className="h-full w-[262px] shrink-0 object-cover object-left max-[520px]:hidden" />
            <div className="flex min-w-0 grow flex-col gap-2.5 pr-7.5 max-[520px]:pl-7">
              <h1 className="page-title text-[30px] leading-9 tracking-[-0.015em] text-[#25243b]">{t("Which machine today?")}</h1>
              <p className="text-[14px] leading-5 text-[#5d6076]">{t("This page is only the window. Your oracles live on the machine you pick.")}</p>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {form}
            {errorBox}
          </div>
          <Machines d={d} onPick={pick} />
          <p className="flex items-center justify-center gap-2 pt-1 text-center text-[13px] leading-[18px] text-faint">
            <ShieldCheck size={14} className="shrink-0" /> {t("No login. Works for any machine this computer can reach on the tailnet.")}
          </p>
        </div>
      </div>
    </div>
  );
}

// What the screen found by itself: the machines this browser used, with how each answers now, then the purrbots on their
// tailnet. A click connects (the same check as typing the address). The newer looks follow the Claude look's Paper design
// (Recent machines: dot, name, how it answers, when this browser last used it); Classic keeps its two-line rows.
function Machines({ d, onPick }: { d: Discovery; onPick: (f: Found) => void }) {
  const rows = d.found.filter((f) => f.from === "recent" || f.state !== "none");
  const anyLocal = d.found.some((f) => f.local);
  const notes = (
    <>
      {anyLocal && !d.localDone && d.lna === "prompt" && <Note>{t("Chrome may ask to let this site reach your local network. Click Allow, and the search goes on.")}</Note>}
      {anyLocal && d.lna === "denied" && <Note>{t("Chrome blocks this site from your local network, so purrbot on this computer cannot answer. Allow it in the site settings, left of the address bar.")}</Note>}
    </>
  );
  const empty = <p className="pl-1 text-[13px] leading-5 text-soft">{t("No purrbot answered on this computer. Start it, or connect to another machine by address; from then on this page finds that machine, and the purrbots on its tailnet, by itself.")}</p>;
  const recent = rows.filter((f) => f.from !== "tailnet");
  const peers = rows.filter((f) => f.from === "tailnet");
  const dup = dupTitles(rows);
  const list = (title: string, items: Found[], note?: string) => (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3 pl-1">
        <p className="shrink-0 text-[13px] leading-4 text-mute">{title}</p>
        {note && <p className="truncate text-[12px] leading-4 text-faint">{note}</p>}
      </div>
      <div className="flex flex-col overflow-hidden rounded-[14px] border border-line">
        {items.map((f) => (
          <SiteMachineRow key={f.key} f={f} dup={dup.has(titleOf(f))} onPick={onPick} />
        ))}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      {notes}
      {recent.length > 0 && list(d.localDone ? t("Recent machines") : t("Looking for purrbot…"), recent)}
      {peers.length > 0 && list(t("On the tailnet"), peers, d.tailnet ? t("@n online, seen from @via", { "@n": d.tailnet.online, "@via": d.tailnet.via }) : undefined)}
      {!rows.length && (d.done ? empty : <p className="pl-1 text-[13px] leading-4 text-mute">{t("Looking for purrbot…")}</p>)}
    </div>
  );
}



// the newer looks' dots (the designs' green, amber, and a hollow ring for no answer)
const DOT2: Record<Found["state"], string> = {
  checking: "animate-pulse bg-faint/60",
  ok: "bg-[#5fc48a]",
  pair: "bg-[#f0b35a]",
  site: "bg-[#f0b35a]",
  none: "border-[1.5px] border-faint",
};

const titleOf = (f: Found) => f.machine ?? f.name ?? new URL(f.origin).host;
function dupTitles(rows: Found[]) {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const f of rows) (seen.has(titleOf(f)) ? dup : seen).add(titleOf(f));
  return dup;
}

// what a click on the row would meet, in a sentence (the row's tooltip; the error line for pair / site)
function hintOf(f: Found) {
  if (f.state === "pair") return t("That purrbot asks for pairing: run purrbot pair on that machine, or open it from the tailnet login that owns the machine.");
  if (f.state === "site") return t("That purrbot does not allow @host yet: update it, or add @origin to PURRBOT_SITES, then restart it.", { "@host": location.host, "@origin": location.origin });
  if (f.state === "none") return t("No purrbot answered there just now.");
  return f.origin;
}

const labelOf = (f: Found) =>
  f.state === "checking" ? t("checking…") : f.state === "ok" ? (f.local ? t("this computer") : t("on the tailnet")) : f.state === "pair" ? t("needs pairing") : f.state === "site" ? t("not open to this site") : t("not answering");

// "used now", "2 h ago", "yesterday": when this browser last opened that machine
function usedLabel(at: number | null) {
  if (!at) return "";
  const s = (Date.now() - at) / 1000;
  if (s < 120) return t("used now");
  if (s < 3600) return t("@n min ago", { "@n": Math.floor(s / 60) });
  if (s < 86400) return t("@n h ago", { "@n": Math.floor(s / 3600) });
  if (s < 172800) return t("yesterday");
  if (s < 86400 * 30) return t("@n days ago", { "@n": Math.floor(s / 86400) });
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}


function SiteMachineRow({ f, dup, onPick }: { f: Found; dup: boolean; onPick: (f: Found) => void }) {
  const tone = f.state === "none" ? "text-danger" : f.state === "pair" || f.state === "site" ? "text-[#b7791f] dark:text-[#f0b35a]" : f.state === "checking" ? "text-faint" : "text-mute";
  return (
    <button type="button" onClick={() => onPick(f)} title={hintOf(f)} className="flex items-center gap-3 border-b border-line px-4 py-3.5 text-left last:border-b-0 hover:bg-raise/60">
      <span className="flex w-2.5 shrink-0 justify-center">
        <span className={`size-2 rounded-full ${DOT2[f.state]}`} />
      </span>
      <span className="max-w-[45%] shrink-0 truncate text-[15px] leading-[18px] font-medium">{titleOf(f)}</span>
      {dup && <span className="min-w-0 shrink-[2] truncate font-mono text-[12px] leading-4 text-faint">{new URL(f.origin).host}</span>}
      <span className={`shrink-0 text-[13px] leading-4 ${tone}`}>{labelOf(f)}</span>
      <span className="min-w-0 flex-1" />
      <span className="w-[110px] shrink-0 text-right text-[13px] leading-4 text-faint">{usedLabel(usedAt(f.key) ?? usedAt(f.origin))}</span>
      <ChevronRight size={12} strokeWidth={2.4} className="shrink-0 text-mute" />
    </button>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="rounded-xl border border-line bg-side px-4 py-2.5 text-[13px] leading-5 text-soft">{children}</p>;
