// The first screen of a hosted copy (a/b/c.buildwithoracle.com) when no machine is chosen yet: which purrbot to talk to.
// There is no login. Any purrbot this computer can reach works: localhost on this computer, or another machine's https
// address on the tailnet (tailscale serve). The server must list this site in PURRBOT_SITES (a/b/c are listed by default).
import { useState } from "react";
import { ArrowRight, ChevronRight, Monitor, Server, ShieldCheck } from "lucide-react";
import { blockedByHttps, canonical, recentHosts, setBackend } from "./host";
import { BRAND, NEW_FRAME } from "./look";
import hero from "./assets/cats/hero.jpg";
import { Cat } from "./cat";

export function ConnectPage() {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null); // the origin that did not answer: "Connect anyway" uses it
  const [busy, setBusy] = useState(false);
  const recent = recentHosts();

  const use = (origin: string) => {
    setBackend(origin);
    location.reload();
  };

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

  // the newer looks (b, c, Build with Oracle): the Paper design (c · 04 Connect): the blue point cat on a card, the address box, recent machines
  if (NEW_FRAME) {
    const isLocal = (o: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(o).hostname);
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
            {recent.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <p className="pl-1 text-[13px] text-faint">Recent machines</p>
                <div className="flex flex-col overflow-hidden rounded-[14px] border border-line">
                  {recent.map((o) => (
                    <button key={o} type="button" onClick={() => void connect(o)} className="flex items-center gap-3 border-b border-line px-4 py-3.5 text-left last:border-b-0 hover:bg-raise">
                      <span className="size-2 shrink-0 rounded-sm border-[1.5px] border-faint" />
                      <span className="truncate font-mono text-[14px] font-medium">{new URL(o).host}</span>
                      <span className="shrink-0 text-[13px] text-faint">{isLocal(o) ? "this computer" : "on the tailnet"}</span>
                      <span className="grow" />
                      <ChevronRight size={14} className="shrink-0 text-faint" />
                    </button>
                  ))}
                </div>
              </div>
            )}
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
        {recent.length > 0 && (
          <div className="mt-8">
            <p className="text-[12px] font-medium tracking-wide text-faint uppercase">Recent</p>
            <div className="mt-2 flex flex-col gap-1">
              {recent.map((o) => (
                <button key={o} type="button" onClick={() => void connect(o)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-mono text-[13.5px] text-soft hover:bg-raise hover:text-ink">
                  <Server size={15} className="shrink-0 text-faint" /> {new URL(o).host}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-10 text-[12.5px] text-faint">
          Tip: open this site with <span className="font-mono">?host=</span> to skip this screen, for example <span className="font-mono">?host=localhost:port</span>.
        </p>
      </div>
    </div>
  );
}
