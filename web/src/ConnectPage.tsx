// The first screen of a hosted copy (a/b/c.buildwithoracle.com) when no machine is chosen yet: which purrbot to talk to.
// There is no login. Any purrbot this computer can reach works: localhost on this computer, or another machine's https
// address on the tailnet (tailscale serve). The server must list this site in PURRBOT_SITES (a/b/c are listed by default).
import { useState } from "react";
import { ArrowRight, Server } from "lucide-react";
import { blockedByHttps, canonical, recentHosts, setBackend } from "./host";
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
