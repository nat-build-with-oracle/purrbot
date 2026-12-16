// The plugin library in Settings (and on its own page, #/plugins): every plugin purrbot found, a switch that turns it on
// or off at once, and, opened, its settings, its buttons, what it reports and its log. Drawn from plugin.json and the
// plugin's own status (plugin-manager.ts): nothing here knows MQTT or Cloudflare by name.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { Check, ChevronRight, Copy, ExternalLink, KeyRound, LoaderCircle } from "lucide-react";
import { getPlugins, runPluginAction, setPlugin, type PluginInfo, type PluginLibrary } from "../lib/api";
import { loadEngines } from "../lib/engines";
import { DOT, TONE } from "../lib/lib";
import { LOOK } from "../lib/look";
import { copyText } from "../lib/util";
import { input } from "./parts";
import { t } from "../lib/i18n";

const WORD = { on: t("On"), starting: t("Starting"), error: t("Needs a look"), off: t("Off") } as const;
const DOTS = { on: DOT.idle, starting: DOT.work, error: DOT.need, off: DOT.rest } as const;
const TONES = { on: TONE.idle, starting: TONE.work, error: TONE.need, off: TONE.rest } as const;

// the list, polled: quickly while something is starting, slowly otherwise
const EVENTS: BusEventType[] = ["plugins.changed"];

export function usePlugins() {
  const [lib, setLib] = useState<PluginLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      getPlugins()
        .then((l) => (setLib(l), setError(null)))
        .catch((e: Error) => setError(e.message === "not found" ? t("This server has no plugin library yet: restart it on the new version.") : e.message)),
    [],
  );
  const busy = lib?.plugins.some((p) => p.status.state === "starting" || (p.on && p.status.state === "off")) ?? false;
  // a plugin's run state or log is told on the bus (host/plugin-manager.ts); while one is starting, a 2 s look as well
  useLive(EVENTS, () => void load(), { safetyMs: busy ? 2000 : undefined });
  // an engine plugin switched on or off, or come up: the engine pickers ask again
  const engines = lib?.plugins.filter((p) => p.provides?.includes("engine")).map((p) => `${p.id}:${p.on}:${p.status.state}`).join(",") ?? "";
  useEffect(() => {
    if (engines) void loadEngines(true);
  }, [engines]);
  return { lib, error, load };
}

export function PluginList() {
  const { lib, error, load } = usePlugins();
  if (error) return <p className="py-4 text-[13px] text-soft">{error}</p>;
  if (!lib) return <p className="py-4 text-[13px] text-faint">{t("Looking for plugins…")}</p>;
  if (!lib.plugins.length)
    return (
      <p className="py-4 text-[13px] text-soft">
        {t("No plugins found. A plugin is a folder with a plugin.json, in")} <span className="font-mono text-[12px]">{lib.dirs.join(t(" or "))}</span>.
      </p>
    );
  return (
    <div>
      {lib.plugins.map((p) => (
        <PluginRow key={p.id} p={p} reload={load} />
      ))}
    </div>
  );
}

function Switch({ on, busy, label, onClick, disabled }: { on: boolean; busy: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  const P = LOOK === "purple";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={busy || disabled}
      onClick={onClick}
      className={`hit flex shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${P ? "h-[22px] w-10 sp-px-3" : "h-5 w-[34px] p-0.5"} ${on ? `justify-end ${P ? "bg-ginger" : "bg-[#5fc48a]"}` : "justify-start bg-raise"}`}
    >
      <span className={`grid place-items-center rounded-full bg-white shadow-sm size-4`}>{busy && <LoaderCircle size={11} className="animate-spin text-soft" />}</span>
    </button>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => void copyText(text).then((ok) => ok && (setDone(true), setTimeout(() => setDone(false), 1500)))}
      className="grid size-7 shrink-0 place-items-center rounded-md text-soft hover:bg-raise hover:text-ink"
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

const same = (a: Record<string, string>, b: Record<string, string>, keys: string[]) => keys.every((k) => (a[k] ?? "") === (b[k] ?? ""));

function PluginRow({ p, reload }: { p: PluginInfo; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>(p.settings);
  const [busy, setBusy] = useState<string | null>(null); // "switch" | "save" | an action id
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const keys = p.fields.map((f) => f.key);
  const dirty = !same(draft, p.settings, keys);
  // what the server has, when nothing is being typed
  const shown = useRef(p.settings);
  useEffect(() => {
    if (!same(shown.current, p.settings, keys) && !dirty) setDraft(p.settings);
    shown.current = p.settings;
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const tell = (ok: boolean, text: string) => {
    setSaid({ ok, text });
    setTimeout(() => setSaid((s) => (s?.text === text ? null : s)), 6000);
  };
  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await fn();
    } catch (e) {
      tell(false, (e as Error).message);
    } finally {
      setBusy(null);
      void reload();
    }
  };
  // the switch saves what was typed too, so settings and "on" can be one click
  const toggle = () => run("switch", () => setPlugin(p.id, { on: !p.on, ...(dirty ? { settings: draft } : {}) }));
  const save = () => run("save", async () => (await setPlugin(p.id, { settings: draft }), tell(true, p.on ? t("Saved: restarted with the new settings") : t("Saved"))));
  const act = (id: string) => run(id, async () => {
    const r = await runPluginAction(p.id, id);
    tell(r.ok, r.message);
  });

  const st = p.status;
  const state = p.on && st.state === "off" ? "starting" : st.state;
  const line = state === "error" ? st.error : st.summary ?? (p.on ? undefined : p.description);
  const link = st.url && /^https?:\/\//.test(st.url) ? st.url : null;
  const usable = (id: string) => p.on && state !== "error" && (!st.actions || st.actions.includes(id));

  return (
    <div className="border-b border-line py-4 last:border-b-0">
      <div className="flex items-start gap-3">
        <span className={`mt-[7px] size-2 shrink-0 rounded-full ${DOTS[state]}`} />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="group min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2">
            <span className="text-[14px] font-medium">{p.name}</span>
            <span className={`text-[12px] ${TONES[state]}`}>{WORD[state]}</span>
            <ChevronRight size={14} className={`text-faint transition-transform group-hover:text-soft ${open ? "rotate-90" : ""}`} />
          </span>
          {line && <span className={`mt-0.5 block text-[12.5px] ${state === "error" ? TONE.need : "text-faint"} ${open ? "" : "line-clamp-2"}`}>{line}</span>}
        </button>
        <Switch on={p.on} busy={busy === "switch"} label={p.on ? t("Turn @name off", { "@name": p.name }) : t("Turn @name on", { "@name": p.name })} onClick={toggle} />
      </div>

      {link && p.on && (
        <div className="mt-2.5 ml-5 flex items-center gap-1 rounded-lg border border-line bg-bg py-1 pr-1 pl-3">
          <a href={link} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-mono text-[12.5px] hover:underline">
            {link}
          </a>
          <CopyButton text={link} label={t("Copy the address")} />
          <a href={link} target="_blank" rel="noopener noreferrer" aria-label={t("Open the address")} title={t("Open the address")} className="grid size-7 shrink-0 place-items-center rounded-md text-soft hover:bg-raise hover:text-ink">
            <ExternalLink size={14} />
          </a>
        </div>
      )}
      {p.warning && p.on && state === "on" && !open && <p className={`mt-2 ml-5 text-[12px] ${TONE.need}`}>{p.warning}</p>}
      {said && !open && <p className={`mt-2 ml-5 text-[12.5px] ${said.ok ? TONE.idle : TONE.need}`}>{said.text}</p>}

      {open && (
        <div className="mt-3 ml-5 flex flex-col gap-3.5">
          {p.description && line !== p.description && <p className="text-[13px] text-soft">{p.description}</p>}
          {p.warning && <p className="rounded-lg border border-[#b7791f]/30 bg-[#b7791f]/[0.07] px-3 py-2 text-[12.5px] text-[#8a5a12] dark:text-[#f0c36d]">{p.warning}</p>}

          {p.fields.length > 0 && (
            <div className="flex flex-col gap-3">
              {p.fields.map((f) => (
                <label key={f.key} className="flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">
                    {f.label}
                    {f.type === "pass" && (
                      <span className="flex items-center gap-1 text-[11.5px] font-normal text-faint">
                        <KeyRound size={11} /> {t("a pass entry's name")}
                      </span>
                    )}
                  </span>
                  <input
                    className={`${input} ${f.type === "pass" ? "font-mono" : ""}`}
                    value={draft[f.key] ?? ""}
                    placeholder={f.placeholder}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && dirty && void save()}
                  />
                  {f.note && <span className="text-[12px] text-faint">{f.note}</span>}
                </label>
              ))}
              {dirty && (
                <div className="flex items-center gap-2">
                  <button type="button" disabled={busy === "save"} onClick={() => void save()} className="rounded-full bg-ink px-4 py-1.5 text-[13px] font-medium text-bg disabled:opacity-50">
                    {busy === "save" ? t("Saving…") : p.on ? t("Save and restart") : t("Save")}
                  </button>
                  <button type="button" onClick={() => setDraft(p.settings)} className="rounded-full px-3 py-1.5 text-[13px] text-soft hover:bg-raise">
                    {t("Undo")}
                  </button>
                </div>
              )}
            </div>
          )}

          {st.facts && st.facts.length > 0 && p.on && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
              {st.facts.map((f) => (
                <div key={f.label} className="contents">
                  <dt className="text-faint">{f.label}</dt>
                  <dd className="min-w-0 break-words text-soft">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {st.copy && (
            <div className="flex items-center gap-1 rounded-lg border border-line bg-bg py-1 pr-1 pl-3">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-soft">{st.copy}</code>
              <CopyButton text={st.copy} label={t("Copy the command")} />
            </div>
          )}

          {p.actions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {p.actions.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  title={usable(a.id) ? a.note : p.on ? t("Not available right now") : t("Turn @name on first", { "@name": p.name })}
                  disabled={!usable(a.id) || busy === a.id}
                  onClick={() => void act(a.id)}
                  className="rounded-full border border-line px-3.5 py-1.5 text-[13px] font-medium hover:bg-raise disabled:opacity-40"
                >
                  {busy === a.id ? "…" : a.label}
                </button>
              ))}
            </div>
          )}
          {said && <p className={`text-[12.5px] ${said.ok ? TONE.idle : TONE.need}`}>{said.text}</p>}

          {p.log.length > 0 && (
            <details className="text-[12px]">
              <summary className="cursor-pointer text-faint select-none hover:text-soft">{t("Log · last @n lines", { "@n": p.log.length })}</summary>
              <pre className="mt-1.5 max-h-48 overflow-auto rounded-lg bg-raise/60 p-2.5 font-mono text-[11.5px] leading-[1.45] whitespace-pre-wrap text-soft">{p.log.slice(-30).join("\n")}</pre>
            </details>
          )}
          <p className="text-[11.5px] text-faint">
            {p.id}
            {p.version ? ` ${p.version}` : ""} · {p.from === "library" ? t("ships with purrbot") : p.from === "home" ? t("installed in @dir", { "@dir": "~/.config/purrbot/plugins" }) : t("not found")}
            {p.since && p.on ? ` · ${t("running since @time", { "@time": new Date(p.since).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) })}` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
