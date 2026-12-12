// All of the Settings page's state, loading and saving, and the pieces every look shows (the option lists, the paths,
// the look picker): one hook, so each look's layout is its own component.
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { type AuthOptions, type Config, getAuth, getConfig, getModels, type ModelOption, putConfig } from "../lib/api";
import { enginePlugins, useEngines } from "../lib/engines";
import { LOOK, LOOKS, SITE_LOOK_DEFAULT, setLook } from "../lib/look";
import { hosted } from "../lib/host";
import { type Info, type Sec } from "./parts";
import { Providers } from "./Providers";
import { t } from "../lib/i18n";

export function useSettings(dark: boolean, setDark: (v: boolean) => void) {
  const [cfg, setCfg] = useState<Config>({});
  const [saved, setSaved] = useState<Config>({});
  const [info, setInfo] = useState<Info | null>(null);
  const [auth, setAuth] = useState<AuthOptions | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [grouping, setGrouping] = useState(() => localStorage.getItem("purrbot-sidebar") ?? "bots");
  const [debugOpen, setDebugOpen] = useState(() => localStorage.getItem("purrbot-debug") === "1");
  const [claudeDebug, setClaudeDebug] = useState(() => localStorage.getItem("purrbot-claude-debug") === "1");
  // the Claude look shows one section at a time; Purple opens Providers, Import defaults and the paths in place
  // #/settings?s=people opens one section (the People link, a pending login's notice)
  const [section, setSection] = useState<Sec>(() => {
    const s = new URLSearchParams(location.hash.split("?")[1] ?? "").get("s");
    return (["claude", "providers", "plugins", "people", "account", "import", "browser", "kept", "hidden"] as const).find((x) => x === s) ?? "claude";
  });
  const [open, setOpen] = useState({ providers: false, import: false, paths: false });
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  useEffect(() => {
    getConfig().then((c) => {
      setCfg(c);
      setSaved(c);
    });
    fetch("/api/info").then((r) => r.json()).then(setInfo);
    getAuth("~").then(setAuth).catch(() => {});
    getModels("~", "server").then(setModels).catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem("purrbot-sidebar", grouping);
  }, [grouping]);
  useEffect(() => {
    localStorage.setItem("purrbot-debug", debugOpen ? "1" : "0");
  }, [debugOpen]);
  useEffect(() => {
    localStorage.setItem("purrbot-claude-debug", claudeDebug ? "1" : "0");
  }, [claudeDebug]);

  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
  const changed = (k: keyof Config) => JSON.stringify(cfg[k]) !== JSON.stringify(saved[k]);
  const changes = Math.max(dirty ? 1 : 0, (Object.keys({ ...saved, ...cfg }) as (keyof Config)[]).filter(changed).length);
  const set = (k: keyof Config, v: string | number | undefined) => {
    setCfg({ ...cfg, [k]: v === "" ? undefined : v });
    setDone(false);
  };
  const save = async () => {
    setError(null);
    try {
      const c = await putConfig(cfg);
      setCfg(c);
      setSaved(c);
      setDone(true);
      fetch("/api/info").then((r) => r.json()).then(setInfo);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // the choices every look offers. Engine plugins follow the four built in; one that is not ready cannot be picked
  // (every turn would be refused) unless it already is the engine
  const engines = enginePlugins(useEngines());
  const pluginEngines = engines.map((e) => (
    <option key={e.id} value={e.id} disabled={!e.ready && cfg.engine !== e.id}>
      {e.ready ? e.label : t("@engine · turn it on in Plugins first", { "@engine": e.label })}
    </option>
  ));
  const engineOptions = (
    <>
      <option value="pool">{t("Warm pool · 5 min (Agent SDK)")}</option>
      <option value="oneshot">{t("One-shot · one process per turn")}</option>
      <option value="cli">{t("claude -p · the plain CLI per turn (default)")}</option>
      <option value="omp">{t("omp · oh-my-pi over ACP (approval cards, warm 5 min, its own sessions and models)")}</option>
      {pluginEngines}
    </>
  );
  // the newer looks' select is narrow: short names that fit closed (Classic keeps the long ones above)
  const engineOptionsShort = (
    <>
      <option value="pool">{t("Warm pool · 5 min")}</option>
      <option value="oneshot">{t("One-shot per turn")}</option>
      <option value="cli">{t("claude -p (default)")}</option>
      <option value="omp">omp · oh-my-pi</option>
      {pluginEngines}
    </>
  );
  const modelOptions = (
    <>
      <option value="">{t("Claude Code's own default")}</option>
      {models.filter((m) => m.value !== "default").map((m) => (
        <option key={m.value} value={m.value}>
          {m.displayName.toLowerCase() === m.value ? m.displayName : `${m.value} · ${m.displayName}`}
        </option>
      ))}
    </>
  );
  const autoNote = t("the folder's .envrc when it has Claude auth, else the server env");
  const credOptions = (auto: string) => (
    <>
      <option value="">{auto}</option>
      <option value="server">{t("Server env")}{auth?.server.gateway ? ` (${auth.server.gateway})` : ""}</option>
      <option value="folder">{t("Folder .envrc")}</option>
      {(auth?.tokens ?? []).map((tk) => (
        <option key={tk} value={`token:${tk}`}>
          maw token {tk}
        </option>
      ))}
      {(cfg.providers ?? []).map((p) => (
        <option key={p.id} value={`provider:${p.id}`}>
          {p.name}
        </option>
      ))}
    </>
  );
  const providers = <Providers list={cfg.providers ?? []} onChange={(providers) => (setCfg({ ...cfg, providers }), setDone(false))} />;
  const kept = [
    [t("Server settings"), info?.configFile ?? "~/.config/purrbot/config.json"],
    [t("Pins, tokens, models, arguments"), "~/.config/purrbot/prefs.json"],
    [t("Imported workspaces"), "~/.config/purrbot/workspaces/"],
    [t("Backups from Reset"), "~/.config/purrbot/backups/"],
    [t("Attached files"), "~/.cache/purrbot/uploads/"],
    [t("Bot icons in a repo"), t("<bot folder>/.purrbot/bot.json")],
    [t("Claude Code sessions (not purrbot's)"), "~/.claude/projects/"],
  ];
  const server = (
    <>
      {info ? `${info.host}:${info.port}` : "…"}
      {info?.gateway ? ` · ${t("model gateway @g", { "@g": info.gateway })}` : ` · ${t("Claude Code login on this computer")}`}
    </>
  );
  // the look picker: each look a card with its three colours; a pick reloads the page
  const lookCards = (grid: string) => (
    <div className={grid}>
      {LOOKS.map((l) => (
        <button
          key={l.id}
          type="button"
          onClick={() => l.id !== LOOK && setLook(l.id)}
          aria-pressed={l.id === LOOK}
          className={`flex items-center gap-3 rounded-xl border p-2.5 text-left ${l.id === LOOK ? "border-ginger-fill" : "border-line hover:bg-raise"}`}
        >
          <span className="flex h-10 w-14 shrink-0 items-center justify-center gap-1 rounded-lg border border-black/10" style={{ background: l.swatch[0] }} aria-hidden>
            <span className="size-2.5 rounded-full" style={{ background: l.swatch[1] }} />
            <span className="h-1.5 w-5 rounded-full" style={{ background: l.swatch[2] }} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
              {l.name}
              {l.id === SITE_LOOK_DEFAULT && <span className="rounded bg-raise px-1 text-[10.5px] font-normal text-faint">{t("default here")}</span>}
            </span>
            <span className="block truncate text-[12px] text-faint">{l.note}</span>
          </span>
          {l.id === LOOK && <Check size={15} className="shrink-0 text-ginger" />}
        </button>
      ))}
    </div>
  );
  // the hosted copies of this page, with this purrbot already picked (only on the page purrbot serves itself)
  const siteLinks = (pill: string) => (
    <div className="flex flex-wrap gap-2">
      {(info?.sites ?? []).map((site) => {
        const look = LOOKS.find((l) => l.site && site === `https://${l.site}.buildwithoracle.com`);
        return (
          <a key={site} href={`${site}/?host=${encodeURIComponent(location.origin)}`} target="_blank" rel="noopener" className={pill}>
            <span className="font-medium">{new URL(site).host}</span>
            {look && <span className="text-faint"> · {look.name}</span>}
          </a>
        );
      })}
    </div>
  );
  const sites = !hosted && !!info?.sites?.length;

  const theme = { label: t("Theme"), value: dark ? "dark" : "light", onChange: (v: string) => setDark(v === "dark"), options: [{ value: "light", label: t("Light") }, { value: "dark", label: t("Dark") }] };
  const sidebar = { label: t("Sidebar grouping"), value: grouping, onChange: setGrouping, options: [{ value: "bots", label: t("Bots") }, { value: "folders", label: t("Folders") }, { value: "sessions", label: t("Sessions") }] };
  const notSaved = changes === 1 ? t("@n change not saved", { "@n": changes }) : t("@n changes not saved", { "@n": changes });
  return { dark, setDark, cfg, setCfg, saved, setSaved, info, setInfo, auth, setAuth, models, setModels, error, setError, done, setDone, grouping, setGrouping, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug, section, setSection, open, setOpen, toggle, dirty, changed, changes, set, save, engineOptions, engineOptionsShort, modelOptions, autoNote, credOptions, providers, kept, server, lookCards, siteLinks, sites, theme, sidebar, notSaved };
}
export type SettingsState = ReturnType<typeof useSettings>;
