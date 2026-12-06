// The first screen of a hosted copy (ginger/lilac/flame.buildwithoracle.com) when no machine is chosen yet: which purrbot to talk to.
// There is no login. Any purrbot this computer can reach works: localhost on this computer, or another machine's https
// address on the tailnet (tailscale serve). The server must list this site in PURRBOT_SITES (the three are listed by default).
// The screen finds machines by itself (discover.ts): the ones this browser used, and the purrbots on their tailnet.
import { useEffect, useState } from "react";
import { ArrowRight, ChevronRight, Monitor, ShieldCheck } from "lucide-react";
import { blockedByHttps, canonical, picking, setBackend } from "./host";
import { type Discovery, type Found, useDiscovery } from "./discover";
import { BRAND, NEW_FRAME } from "./look";
import hero from "./assets/cats/hero.jpg";
import { Cat } from "./cat";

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
    if (!origin) return setError("Type a machine, like localhost:<port> or https://<machine>.");
    if (blockedByHttps(origin)) return setError("This page is https, so the browser allows plain http only on this computer. Use the machine's https address.");
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${origin}/api/prefs`, { cache: "no-store" });
      if (r.status === 403) throw new Error(`purrbot there does not allow ${location.host} yet: add it to PURRBOT_SITES and restart it.`);
      if (!r.ok) throw new Error(`purrbot answered ${r.status}.`);
      use(origin);
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.startsWith("purrbot") ? msg : `No answer from ${new URL(origin).host}. Is purrbot running there? Chrome may first ask to allow access to your local network.`);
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

  // the newer looks (Purple, Claude look, Build with Oracle): the Paper design (c · 04 Connect): the blue point cat on a card, the machines it found, the address box
  if (NEW_FRAME) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg text-ink">
        <div className="flex h-16 shrink-0 items-center gap-2.5 px-7">
          <img src={BRAND} alt="" width={22} height={22} className="rounded-md" />
          <span className="brand-name text-[22px] leading-[30px] font-semibold tracking-[-0.01em]"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-24">
          <div className="flex w-full max-w-[560px] flex-col gap-7">
            <div className="flex h-[230px] items-center gap-2 overflow-hidden rounded-[20px] bg-[#f8f1e9]">
              <img src={hero} alt="A blue point Siamese cat beside a closed laptop" className="h-full w-auto shrink-0 [mask-image:linear-gradient(to_right,black_82%,transparent)] max-[520px]:hidden" />
              <div className="flex min-w-0 grow flex-col gap-2.5 pr-7.5 max-[520px]:pl-7">
                <h1 className="page-title text-[30px] leading-9 font-semibold tracking-[-0.015em] text-[#25243b]">Which machine today?</h1>
                <p className="text-[14px] leading-5 text-[#5d6076]">This page is only the window. Your oracles live on the machine you pick.</p>
              </div>
            </div>
            <Machines d={d} onPick={pick} />
            <div>
              <form
                className="flex h-15 items-center gap-3 rounded-[18px] border border-line bg-raise pr-2.5 pl-5 shadow-[0_6px_24px_rgb(0_0_0/0.18)]"
                onSubmit={(e) => {
                  e.preventDefault();
                  void connect(value);
                }}
              >
                <Monitor size={18} className="shrink-0 text-faint" />
                <input
                  autoFocus
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="localhost:port or https://machine"
                  aria-label="Machine address"
                  spellCheck={false}
                  autoCapitalize="off"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[14.5px] outline-none placeholder:text-faint"
                />
                <button type="submit" disabled={busy || !value.trim()} className="h-10 shrink-0 rounded-[10px] bg-ginger-fill px-4 text-[14.5px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-40">
                  {busy ? "Checking…" : "Connect"}
                </button>
              </form>
              {error && (
                <div className="mt-3 rounded-xl border border-line bg-side px-4 py-2.5 text-[13px] text-soft">
                  {error}
                  {failed && (
                    <button type="button" onClick={() => use(failed)} className="ml-2 font-semibold text-ink underline-offset-2 hover:underline">
                      Connect anyway
                    </button>
                  )}
                </div>
              )}
            </div>
            <p className="flex items-center justify-center gap-2 pt-1 text-center text-[13px] text-faint">
              <ShieldCheck size={14} className="shrink-0" /> No login. Works for any machine this computer can reach on the tailnet.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-6 text-ink">
      <div className="w-full max-w-[460px]">
        <div className="flex items-center gap-3">
          <Cat folder="purrbot" size={44} />
          <p className="text-[26px] font-semibold tracking-tight">purrbot</p>
        </div>
        <h1 className="mt-8 text-[34px] leading-[1.1] font-bold tracking-tight">Which machine?</h1>
        <p className="mt-2 text-[14.5px] text-soft">This page has no data of its own. It talks to a purrbot you name: this computer, or any machine you can reach on the tailnet. No login.</p>
        <div className="mt-6">
          <Machines d={d} onPick={pick} />
        </div>
        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void connect(value);
          }}
        >
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="localhost:port or https://machine"
            spellCheck={false}
            autoCapitalize="off"
            className="min-w-0 flex-1 rounded-xl border border-line bg-side px-3.5 py-2.5 font-mono text-[14px] outline-none placeholder:text-faint focus:border-soft"
          />
          <button type="submit" disabled={busy || !value.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2.5 text-[14px] font-semibold text-bg disabled:opacity-40">
            {busy ? "Checking…" : "Connect"} <ArrowRight size={15} />
          </button>
        </form>
        {error && (
          <div className="mt-3 rounded-xl border border-line bg-side px-3.5 py-2.5 text-[13px] text-soft">
            {error}
            {failed && (
              <button type="button" onClick={() => use(failed)} className="ml-2 font-semibold text-ink underline-offset-2 hover:underline">
                Connect anyway
              </button>
            )}
          </div>
        )}
        <p className="mt-10 text-[12.5px] text-faint">
          Tip: open this site with <span className="font-mono">?host=</span> to skip this screen, for example <span className="font-mono">?host=localhost:port</span>.
        </p>
      </div>
    </div>
  );
}

// What the screen found by itself: the machines this browser used, with how each answers now, then the purrbots on their
// tailnet. A click connects (the same check as typing the address).
function Machines({ d, onPick }: { d: Discovery; onPick: (f: Found) => void }) {
  const rows = d.found.filter((f) => f.from === "recent" || f.state !== "none");
  const anyLocal = d.found.some((f) => f.local);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3 pl-1">
        <p className="shrink-0 text-[13px] text-faint">{d.done ? "Machines" : "Looking for purrbot…"}</p>
        {d.tailnet && (
          <p className="truncate text-[12px] text-faint">
            {d.tailnet.online} online on the tailnet, seen from {d.tailnet.via}
          </p>
        )}
      </div>
      {anyLocal && !d.localDone && d.lna === "prompt" && <Note>Chrome may ask to let this site reach your local network. Click Allow, and the search goes on.</Note>}
      {anyLocal && d.lna === "denied" && <Note>Chrome blocks this site from your local network, so purrbot on this computer cannot answer. Allow it in the site settings, left of the address bar.</Note>}
      {rows.length > 0 ? (
        <div className="flex flex-col overflow-hidden rounded-[14px] border border-line">
          {rows.map((f) => (
            <MachineRow key={f.key} f={f} onPick={onPick} />
          ))}
        </div>
      ) : (
        d.done && <p className="pl-1 text-[13px] leading-5 text-soft">No purrbot answered on this computer. Start it, or connect to another machine by address; from then on this page finds that machine, and the purrbots on its tailnet, by itself.</p>
      )}
    </div>
  );
}

const DOT: Record<Found["state"], string> = {
  checking: "animate-pulse bg-faint/60",
  ok: "bg-[#4cae6a]",
  pair: "bg-[#d9a400]",
  site: "bg-[#d9a400]",
  none: "border-[1.5px] border-faint",
};

// what a click on the row would meet, in a sentence (the row's tooltip; the error line for pair / site)
function hintOf(f: Found) {
  if (f.state === "pair") return "That purrbot asks for pairing: run purrbot pair on that machine, or open it from the tailnet login that owns the machine.";
  if (f.state === "site") return `That purrbot does not allow ${location.host} yet: update it, or add ${location.origin} to PURRBOT_SITES, then restart it.`;
  if (f.state === "none") return "No purrbot answered there just now.";
  return f.origin;
}

function MachineRow({ f, onPick }: { f: Found; onPick: (f: Found) => void }) {
  const host = new URL(f.origin).host;
  const title = f.machine ?? f.name ?? host;
  const label =
    f.state === "checking" ? "checking…" : f.state === "ok" ? (f.local ? "this computer" : "on the tailnet") : f.state === "pair" ? "needs pairing" : f.state === "site" ? "not open to this site" : "not answering";
  return (
    <button type="button" onClick={() => onPick(f)} title={hintOf(f)} className="flex items-center gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-raise">
      <span className={`size-2 shrink-0 rounded-full ${DOT[f.state]}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{title}</span>
        {title !== host && <span className="block truncate font-mono text-[12px] text-faint">{host}</span>}
      </span>
      <span className={`shrink-0 text-[12.5px] ${f.state === "pair" || f.state === "site" ? "text-soft" : "text-faint"}`}>{label}</span>
      <ChevronRight size={14} className={`shrink-0 text-faint ${f.state === "ok" ? "" : "invisible"}`} />
    </button>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="rounded-xl border border-line bg-side px-4 py-2.5 text-[13px] leading-5 text-soft">{children}</p>;
