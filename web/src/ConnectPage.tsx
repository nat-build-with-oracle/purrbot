// The first screen of a hosted copy (ginger/lilac/flame.buildwithoracle.com) when no machine is chosen yet: which purrbot to talk to.
// There is no login. Any purrbot this computer can reach works: localhost on this computer, or another machine's https
// address on the tailnet (tailscale serve). The server must list this site in PURRBOT_SITES (the three are listed by default).
// The screen finds machines by itself (discover.ts): the ones this browser used, and the purrbots on their tailnet.
import { useEffect, useState } from "react";
import { Activity, ArrowRight, Bot, ChevronRight, Info, Layers, ListChecks, MessagesSquare, Monitor, PanelLeft, Search, Settings, ShieldCheck, SquarePen, Users } from "lucide-react";
import { blockedByHttps, canonical, picking, setBackend, usedAt } from "./host";
import { type Discovery, type Found, useDiscovery } from "./discover";
import { BRAND, LOOK, NEW_FRAME } from "./look";
import hero from "./assets/cats/hero-wide.jpg"; // the whole picture, as in both designs (1200x800, cut to 720)
import { Cat } from "./cat";

export function ConnectPage() {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null); // the origin that did not answer: "Connect anyway" uses it
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState(() => !matchMedia("(max-width: 767px)").matches);
  const d = useDiscovery();
  // Purple's Theme pill (the app is not running yet: set the theme the way App does)
  const flipTheme = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("purrbot-theme", next);
  };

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

  const form = (purple: boolean) => (
    <form
      className={
        purple
          ? "flex w-full max-w-[560px] items-center gap-2.5 pt-3.5"
          : "flex h-15 items-center gap-3 rounded-[18px] border border-select bg-raise pr-2.5 pl-5 shadow-[0_6px_24px_rgb(0_0_0/0.25)]"
      }
      onSubmit={(e) => {
        e.preventDefault();
        void connect(value);
      }}
    >
      {!purple && <Monitor size={18} className="shrink-0 text-mute" />}
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="localhost:port or https://machine"
        aria-label="Machine address"
        spellCheck={false}
        autoCapitalize="off"
        className={
          purple
            ? "h-13 min-w-0 flex-1 rounded-[14px] border border-line bg-field px-[18px] font-mono text-[15px] leading-[18px] outline-none placeholder:text-faint focus:border-ginger/50"
            : "min-w-0 flex-1 bg-transparent font-mono text-[14.5px] leading-5 outline-none placeholder:text-[#8f8f8f]"
        }
      />
      <button
        type="submit"
        disabled={busy || !value.trim()}
        className={
          purple
            ? "h-13 shrink-0 rounded-[14px] bg-ginger-fill px-6 text-[16px] leading-5 font-semibold text-ginger-ink hover:bg-ginger-hover disabled:opacity-60"
            : "h-10 shrink-0 rounded-[10px] bg-ginger-fill px-4 text-[14.5px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-60"
        }
      >
        {busy ? "Checking…" : "Connect"}
      </button>
    </form>
  );
  const errorBox = error && (
    <div className="w-full max-w-[560px] rounded-xl border border-line bg-side px-4 py-2.5 text-[13px] text-soft">
      {error}
      {failed && (
        <button type="button" onClick={() => use(failed)} className="ml-2 font-semibold text-ink underline-offset-2 hover:underline">
          Connect anyway
        </button>
      )}
    </div>
  );

  // Purple (lilac), its Paper design (Connect, Nat 2026-12-06): the app frame with nothing in it yet, the cat on a small
  // card, a heavy heading, the address and a purple Connect, the machines as pills
  if (NEW_FRAME && LOOK === "purple") {
    return (
      <div className="flex h-dvh bg-bg text-ink">
        {side && <ConnectSidebar />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[72px] shrink-0 items-center justify-between pr-[22px] pl-[26px]">
            <div className="flex items-center gap-[22px]">
              <button type="button" onClick={() => setSide(!side)} aria-label={side ? "Hide sidebar" : "Show sidebar"} className="-m-1.5 grid size-8 place-items-center rounded-lg text-soft hover:bg-select hover:text-ink">
                <PanelLeft size={20} strokeWidth={1.8} />
              </button>
              <p className="text-[19px] leading-6 font-semibold">Connect</p>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={flipTheme} className="flex items-center gap-2 rounded-full bg-[#e7e1fa] px-[15px] py-[9px] text-[14px] leading-[18px] font-semibold hover:bg-[#ddd5f8] dark:bg-select dark:hover:bg-raise">
                <span className="size-[11px] rounded-full bg-ginger" /> Theme
              </button>
              <span title="This page has no data of its own: it talks to the purrbot you pick." className="grid size-8 -mr-1.5 place-items-center text-soft">
                <Info size={20} strokeWidth={1.8} />
              </span>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-20 pb-10 text-center max-[700px]:px-6">
            <img src={hero} alt="A blue point Siamese cat beside a closed laptop" className="h-40 w-60 shrink-0 rounded-[22px] object-cover" />
            <h1 className="page-title text-[54px] leading-[58px] max-[700px]:text-[38px] max-[700px]:leading-[42px]">Which machine today?</h1>
            <p className="text-[17px] leading-[22px] font-medium text-soft">Name a machine on your tailnet. This page talks to it directly.</p>
            {form(true)}
            {errorBox}
            <Pills d={d} onPick={pick} />
            <p className="pt-3.5 text-[14px] leading-[18px] text-faint">No login. Works for any machine this computer can reach on the tailnet.</p>
          </div>
        </div>
      </div>
    );
  }

  // the Claude look and Build with Oracle: their Paper design (c · 04 Connect): the blue point cat on a card, the
  // address box, the machines this browser used (and the purrbots on their tailnet)
  if (NEW_FRAME) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg text-ink">
        <div className="flex h-16 shrink-0 items-center gap-2.5 px-7">
          <img src={BRAND} alt="" width={22} height={22} className="rounded-md" />
          <span className="brand-name text-[24px] leading-[30px] font-medium tracking-[-0.01em]"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-24">
          <div className="flex w-full max-w-[560px] flex-col gap-7">
            <div className="flex h-[230px] items-center gap-2 overflow-hidden rounded-[20px] bg-[#f8f1e9]">
              <img src={hero} alt="A blue point Siamese cat beside a closed laptop" className="h-full w-[262px] shrink-0 object-cover object-left max-[520px]:hidden" />
              <div className="flex min-w-0 grow flex-col gap-2.5 pr-7.5 max-[520px]:pl-7">
                <h1 className="page-title text-[30px] leading-9 tracking-[-0.015em] text-[#25243b]">Which machine today?</h1>
                <p className="text-[14px] leading-5 text-[#5d6076]">This page is only the window. Your oracles live on the machine you pick.</p>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              {form(false)}
              {errorBox}
            </div>
            <Machines d={d} onPick={pick} />
            <p className="flex items-center justify-center gap-2 pt-1 text-center text-[13px] leading-[18px] text-faint">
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
// tailnet. A click connects (the same check as typing the address). The newer looks follow the Claude look's Paper design
// (Recent machines: dot, name, how it answers, when this browser last used it); Classic keeps its two-line rows.
function Machines({ d, onPick }: { d: Discovery; onPick: (f: Found) => void }) {
  const rows = d.found.filter((f) => f.from === "recent" || f.state !== "none");
  const anyLocal = d.found.some((f) => f.local);
  const notes = (
    <>
      {anyLocal && !d.localDone && d.lna === "prompt" && <Note>Chrome may ask to let this site reach your local network. Click Allow, and the search goes on.</Note>}
      {anyLocal && d.lna === "denied" && <Note>Chrome blocks this site from your local network, so purrbot on this computer cannot answer. Allow it in the site settings, left of the address bar.</Note>}
    </>
  );
  const empty = <p className="pl-1 text-[13px] leading-5 text-soft">No purrbot answered on this computer. Start it, or connect to another machine by address; from then on this page finds that machine, and the purrbots on its tailnet, by itself.</p>;
  if (!NEW_FRAME)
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
        {notes}
        {rows.length > 0 ? (
          <div className="flex flex-col overflow-hidden rounded-[14px] border border-line">
            {rows.map((f) => (
              <MachineRow key={f.key} f={f} onPick={onPick} />
            ))}
          </div>
        ) : (
          d.done && empty
        )}
      </div>
    );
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
      {recent.length > 0 && list(d.localDone ? "Recent machines" : "Looking for purrbot…", recent)}
      {peers.length > 0 && list("On the tailnet", peers, d.tailnet ? `${d.tailnet.online} online, seen from ${d.tailnet.via}` : undefined)}
      {!rows.length && (d.done ? empty : <p className="pl-1 text-[13px] leading-4 text-mute">Looking for purrbot…</p>)}
    </div>
  );
}

// Purple's machines: pills under the address (its Paper design: RECENT, then the names)
function Pills({ d, onPick }: { d: Discovery; onPick: (f: Found) => void }) {
  const rows = d.found.filter((f) => f.from === "recent" || f.state !== "none");
  const anyLocal = d.found.some((f) => f.local);
  const recent = rows.filter((f) => f.from !== "tailnet");
  const peers = rows.filter((f) => f.from === "tailnet");
  const dup = dupTitles(rows);
  const group = (label: string, items: Found[], note?: string) => (
    <div className="flex flex-col items-center gap-3 pt-[22px]">
      <p className="text-[12px] leading-4 font-bold tracking-[0.1em] text-faint uppercase">{label}</p>
      <div className="flex flex-wrap justify-center gap-2.5">
        {items.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => onPick(f)}
            title={hintOf(f)}
            className={`flex items-center gap-2 rounded-full border border-[#dcddeb] bg-card px-4 py-[9px] text-[15px] leading-[18px] font-semibold hover:border-ginger/40 dark:border-line ${f.state === "none" ? "text-soft" : ""}`}
          >
            <span className={`size-[7px] shrink-0 rounded-full ${DOT2[f.state]}`} />
            {titleOf(f)}
            {dup.has(titleOf(f)) && <span className="font-mono text-[12px] font-normal text-faint">{new URL(f.origin).host}</span>}
            {f.local && f.state === "ok" && <span> · this computer</span>}
          </button>
        ))}
      </div>
      {note && <p className="text-[12.5px] leading-4 text-faint">{note}</p>}
    </div>
  );
  return (
    <>
      {anyLocal && !d.localDone && d.lna === "prompt" && <Note>Chrome may ask to let this site reach your local network. Click Allow, and the search goes on.</Note>}
      {anyLocal && d.lna === "denied" && <Note>Chrome blocks this site from your local network, so purrbot on this computer cannot answer. Allow it in the site settings, left of the address bar.</Note>}
      {recent.length > 0 && group(d.localDone ? "Recent" : "Looking for purrbot…", recent)}
      {peers.length > 0 && group("On the tailnet", peers, d.tailnet ? `${d.tailnet.online} online, seen from ${d.tailnet.via}` : undefined)}
      {!rows.length &&
        (d.done ? (
          <p className="max-w-[480px] pt-[22px] text-[14px] leading-5 text-soft">No purrbot answered on this computer. Start it, or connect to another machine by address; from then on this page finds it by itself.</p>
        ) : (
          <p className="pt-[22px] text-[12px] leading-4 font-bold tracking-[0.1em] text-faint uppercase">Looking for purrbot…</p>
        ))}
    </>
  );
}

// Purple's Connect: the sidebar as it looks before any machine (its design: nothing in History, Not connected)
function ConnectSidebar() {
  const top = [
    { I: SquarePen, l: "New chat", h: "⇧⌘O" },
    { I: Search, l: "Search", h: "⌘K" },
    { I: Activity, l: "Live board" },
  ];
  const rest = [
    { I: Bot, l: "Bots" },
    { I: Users, l: "Team" },
    { I: MessagesSquare, l: "Rooms" },
    { I: ListChecks, l: "Tasks" },
    { I: Layers, l: "Workspaces" },
  ];
  return (
    <aside aria-label="purrbot, not connected yet" className="flex w-[272px] shrink-0 flex-col border-r border-line bg-side max-[767px]:hidden">
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
        <img src={BRAND} alt="" width={22} height={22} className="rounded-md" />
        <span className="brand-name text-[21px] leading-[26px] font-semibold tracking-[-0.02em]"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
      </div>
      <div className="flex shrink-0 flex-col gap-0.5 px-3.5">
        {top.map(({ I, l, h }) => (
          <div key={l} className="flex items-center gap-3 rounded-[10px] px-3.5 py-[9px] text-[15px] leading-[18px] font-medium text-soft">
            <I size={18} strokeWidth={1.9} className="shrink-0" />
            <span className="flex-1">{l}</span>
            {h && <span className="text-[12px] leading-4 font-normal tracking-[0.04em] text-hint">{h}</span>}
          </div>
        ))}
      </div>
      <div className="flex shrink-0 flex-col gap-0.5 px-3.5 pt-2">
        <div className="h-px bg-line" />
        <div className="h-1.5" />
        {rest.map(({ I, l }) => (
          <div key={l} className="flex h-[34px] items-center gap-3 rounded-[10px] px-4 text-[14px] leading-[18px] font-medium text-soft">
            <I size={16} className="shrink-0" />
            {l}
          </div>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 px-3.5 pt-4 pb-2">
        <p className="px-1.5 pb-1.5 text-[14px] leading-[18px] font-semibold">History</p>
        <div className="flex flex-col gap-1 px-2 pt-2.5">
          <p className="text-[13.5px] leading-[18px] font-semibold">Nothing here yet</p>
          <p className="text-[12.5px] leading-[17px] font-medium text-faint">Chats show up after you connect to a machine.</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 border-t border-select px-5 pt-3.5 pb-[18px]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-[9px]">
            <span className="size-2 rounded-full bg-hint" />
            <span className="text-[14px] leading-[18px] font-medium">Not connected</span>
          </div>
          <Settings size={18} strokeWidth={1.8} className="text-soft" />
        </div>
        <p className="text-[12px] leading-4 text-soft">
          Server <span className="font-mono text-[11px] leading-[14px] text-ink">none yet</span>
        </p>
      </div>
    </aside>
  );
}

const DOT: Record<Found["state"], string> = {
  checking: "animate-pulse bg-faint/60",
  ok: "bg-[#4cae6a]",
  pair: "bg-[#d9a400]",
  site: "bg-[#d9a400]",
  none: "border-[1.5px] border-faint",
};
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
  if (f.state === "pair") return "That purrbot asks for pairing: run purrbot pair on that machine, or open it from the tailnet login that owns the machine.";
  if (f.state === "site") return `That purrbot does not allow ${location.host} yet: update it, or add ${location.origin} to PURRBOT_SITES, then restart it.`;
  if (f.state === "none") return "No purrbot answered there just now.";
  return f.origin;
}

const labelOf = (f: Found) =>
  f.state === "checking" ? "checking…" : f.state === "ok" ? (f.local ? "this computer" : "on the tailnet") : f.state === "pair" ? "needs pairing" : f.state === "site" ? "not open to this site" : "not answering";

// "used now", "2 h ago", "yesterday": when this browser last opened that machine
function usedLabel(t: number | null) {
  if (!t) return "";
  const s = (Date.now() - t) / 1000;
  if (s < 120) return "used now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function MachineRow({ f, onPick }: { f: Found; onPick: (f: Found) => void }) {
  const host = new URL(f.origin).host;
  const title = titleOf(f);
  return (
    <button type="button" onClick={() => onPick(f)} title={hintOf(f)} className="flex items-center gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-raise">
      <span className={`size-2 shrink-0 rounded-full ${DOT[f.state]}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{title}</span>
        {title !== host && <span className="block truncate font-mono text-[12px] text-faint">{host}</span>}
      </span>
      <span className={`shrink-0 text-[12.5px] ${f.state === "pair" || f.state === "site" ? "text-soft" : "text-faint"}`}>{labelOf(f)}</span>
      <ChevronRight size={14} className={`shrink-0 text-faint ${f.state === "ok" ? "" : "invisible"}`} />
    </button>
  );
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
