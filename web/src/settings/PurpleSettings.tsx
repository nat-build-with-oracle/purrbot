// Purple's Settings (its Paper design): the tabs, Claude Code with the lime Save on the left, This browser and More
// on the right.
import { Check } from "lucide-react";
import { type Look, LOOK, LOOKS, SITE_LOOK_DEFAULT, setLook } from "../look";
import { shortPath } from "../util";
import { SettingsTabs, SelectBox, pBox, PCard, PRow, PMore, pBtn, pLink, PSeg, PCheck } from "./parts";
import { HiddenSessions } from "./HiddenSessions";
import { PluginList } from "./Plugins";
import { type SettingsState } from "./useSettings";

export function PurpleSettings({ s }: { s: SettingsState }) {
  const { cfg, info, error, done, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug, open, toggle, dirty, changed, set, save, engineOptionsShort: engineOptions, modelOptions, autoNote, credOptions, providers, kept, server, siteLinks, sites, notSaved, theme, sidebar } = s;
  // Purple (lilac), its Paper design: the tabs, a heavy "Settings for <machine>.", Claude Code on the left with the
  // lime Save under it; This browser and More on the right. Providers, Import defaults and the paths open in place.
  const pInput = (k: "claudePath" | "defaultArgs" | "teamFilePath" | "charterPath", placeholder?: string) => {
    const on = changed(k);
    return (
      <span className="relative flex w-full min-w-0">
        <input className={`${pBox(on, true)} w-full pl-[11px] ${on ? "pr-[70px]" : "pr-[11px]"}`} value={cfg[k] ?? ""} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
        {on && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[11px] leading-[14px] font-bold text-ginger">changed</span>}
      </span>
    );
  };
  const nProviders = (cfg.providers ?? []).length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="@container flex flex-col gap-[18px] px-14 pt-3 pb-14 max-[700px]:px-5">
        <SettingsTabs at="settings" />
        <div className="flex flex-col gap-2.5">
          <h2 className="page-title text-[56px] leading-[58px] max-[700px]:text-[40px] max-[700px]:leading-[44px]">
            Settings
            {info?.machine ? (
              <>
                {" "}
                <span className="text-ginger">for {info.machine}.</span>
              </>
            ) : (
              "."
            )}
          </h2>
          <p className="text-[14px] leading-5 text-soft">How purrbot runs Claude Code on this computer, and what it starts with.</p>
        </div>
        <div className="grid items-start gap-5 @min-[800px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3.5">
            <PCard title="Claude Code">
              <PRow label="Program" note="runs Chat and Terminal">
                {pInput("claudePath", info ? shortPath(info.claude) : undefined)}
                <p className="text-[11.5px] leading-[15px] text-faint">Now: {info ? `${shortPath(info.claude)} · ${info.claudeVersion ?? "unknown version"}` : "…"}</p>
              </PRow>
              <PRow label="Engine" note="how Chat talks to it">
                <SelectBox aria-label="Engine" className={`${pBox(changed("engine"))} pl-[11px]`} value={cfg.engine ?? "cli"} onChange={(e) => set("engine", e.target.value as "pool" | "oneshot" | "cli" | "omp")}>
                  {engineOptions}
                </SelectBox>
              </PRow>
              <PRow label="Default model" note="when none is picked">
                <SelectBox aria-label="Default model" className={`${pBox(changed("defaultModel"))} pl-[11px]`} value={cfg.defaultModel ?? ""} onChange={(e) => set("defaultModel", e.target.value)}>
                  {modelOptions}
                </SelectBox>
              </PRow>
              <PRow label="Credentials" note="a folder's .envrc still wins">
                <SelectBox aria-label="Default credentials" title={`Automatic: ${autoNote}`} className={`${pBox(changed("defaultAuth"))} pl-[11px]`} value={cfg.defaultAuth ?? ""} onChange={(e) => set("defaultAuth", e.target.value)}>
                  {credOptions("Automatic")}
                </SelectBox>
              </PRow>
              <PRow label="Default arguments" note="Claude Code flags">
                {pInput("defaultArgs", "--effort high")}
              </PRow>
              <PRow label="Idle terminal" note="ends when nobody watches">
                <span className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    max={3600}
                    aria-label="Idle terminal, seconds"
                    className={`${pBox(changed("orphanSeconds"), true)} w-[72px] px-[11px] tabular`}
                    value={cfg.orphanSeconds ?? 30}
                    onChange={(e) => set("orphanSeconds", Number(e.target.value))}
                  />
                  <span className="text-[13px] leading-4 text-soft">seconds</span>
                </span>
              </PRow>
            </PCard>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={save}
                disabled={!dirty}
                className="rounded-[28px] bg-[#d7f36a] px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-45 disabled:hover:bg-[#d7f36a]"
              >
                Save settings
              </button>
              {dirty && <span className="text-[13px] leading-4 text-soft">{notSaved}</span>}
              {done && !dirty && (
                <span className="flex items-center gap-1 text-[13px] leading-4 text-soft">
                  <Check size={14} /> Saved
                </span>
              )}
              {error && <span className="text-[13px] leading-4 text-danger">{error}</span>}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3.5">
            <PCard title="This browser" aside="saved as you click">
              <PRow label="Theme" narrow center>
                <PSeg {...theme} />
              </PRow>
              <PRow label="Debug" narrow>
                <PCheck checked={debugOpen} onChange={setDebugOpen}>
                  Open the Debug panel
                </PCheck>
                <PCheck checked={claudeDebug} onChange={setClaudeDebug}>
                  <span>
                    <span className="font-mono text-[12px]">claude --debug</span> on chat turns
                  </span>
                </PCheck>
              </PRow>
              <PRow label="Phone" note="scan to pair" narrow center>
                <a href="#/pair" className={`${pBox(false)} inline-flex items-center px-[11px] text-[14px] font-medium hover:bg-raise`}>Pair a phone</a>
              </PRow>
              <PRow label="Look" note="reloads the page" narrow center>
                <SelectBox aria-label="Look" title="Kept in this browser. Each site has its own default." className={`${pBox(false)} pl-[11px]`} value={LOOK} onChange={(e) => setLook(e.target.value as Look)}>
                  {LOOKS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.id === SITE_LOOK_DEFAULT ? " (default here)" : ""}
                    </option>
                  ))}
                </SelectBox>
              </PRow>
              {sites && (
                <PRow label="Open on a site" note="with this purrbot picked" narrow>
                  {siteLinks("rounded-full border border-[#dcddeb] px-3 py-1 text-[12.5px] hover:border-ginger/40 dark:border-line")}
                </PRow>
              )}
            </PCard>
            <PCard title="Plugins" aside="on and off at once">
              <div className="border-t border-select">
                <PluginList />
              </div>
            </PCard>
            <PCard title="More">
              <PMore
                title="Providers"
                note={
                  <>
                    other Anthropic-compatible models · {nProviders ? `${nProviders} added` : "none yet"}
                    {changed("providers") && <span className="font-bold text-ginger"> · changed</span>}
                  </>
                }
                action={
                  <button type="button" aria-expanded={open.providers} onClick={() => toggle("providers")} className={pBtn}>
                    {open.providers ? "Close" : "Edit"}
                  </button>
                }
              />
              {open.providers && <div className="border-t border-select">{providers}</div>}
              <HiddenSessions variant="purple" />
              <PMore
                title="Where things are kept"
                note={
                  <>
                    plain files on this computer ·{" "}
                    <button type="button" aria-expanded={open.paths} onClick={() => toggle("paths")} className="underline-offset-2 hover:text-ink hover:underline">
                      {open.paths ? "hide the paths" : "show the paths"}
                    </button>
                  </>
                }
                action={
                  <a href="#/data" className={pLink}>
                    Your data →
                  </a>
                }
              />
              {open.paths && (
                <div className="flex flex-col gap-1 border-t border-select py-2.5">
                  {[...kept, ["Server", null] as const].map(([k, v]) => (
                    <p key={k} className="flex items-baseline justify-between gap-3 text-[12px] leading-4">
                      <span className="shrink-0 text-soft">{k}</span>
                      <span className="min-w-0 truncate font-mono text-[11.5px] text-faint">{v === null ? server : v.replace(/^\/Users\/[^/]+/, "~")}</span>
                    </p>
                  ))}
                </div>
              )}
              <PMore
                title="Workspaces and reset"
                note="switch, import a team, delete, reset"
                action={
                  <a href="#/workspaces" className={pLink}>
                    Workspaces →
                  </a>
                }
              />
              <PMore
                title="Import defaults"
                note={
                  <>
                    the team file and charter repo Import starts from
                    {(changed("teamFilePath") || changed("charterPath")) && <span className="font-bold text-ginger"> · changed</span>}
                  </>
                }
                action={
                  <button type="button" aria-expanded={open.import} onClick={() => toggle("import")} className={pBtn}>
                    {open.import ? "Close" : "Edit"}
                  </button>
                }
              />
              {open.import && (
                <>
                  <PRow label="Team file" note="for Import a team (fleet YAML)">
                    {pInput("teamFilePath", "~/team.yaml")}
                  </PRow>
                  <PRow label="Team charter repo" note="for Import from a team charter">
                    {pInput("charterPath", "~/Code/my-team-charter")}
                  </PRow>
                </>
              )}
            </PCard>
          </div>
        </div>
      </div>
    </div>
  );
}
