// The Claude look's Settings (and Build with Oracle's): the sections on the left, one at a time on the right, the save
// bar along the bottom.
import { ArrowUpRight, Check } from "lucide-react";
import { Segmented } from "../components/ui";
import { Checkbox } from "./Checkbox";
import { DensityPicker } from "./DensityPicker";
import { LanguagePicker } from "./LanguagePicker";
import { shortPath } from "../lib/util";
import { SelectBox, cBox, CRow, CCard, type Sec, SECTIONS, KEYS } from "./parts";
import { HiddenSessions } from "./HiddenSessions";
import { AccountSettings, PeopleSettings } from "./People";
import { PluginList } from "./Plugins";
import { type SettingsState } from "./useSettings";
import { t } from "../lib/i18n";

export function ClaudeSettings({ s }: { s: SettingsState }) {
  const { cfg, info, error, done, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug, section, setSection, dirty, changed, set, save, engineOptionsShort: engineOptions, modelOptions, credOptions, providers, kept, server, lookCards, siteLinks, sites, notSaved, theme, sidebar } = s;
  // The Claude look (flame) and Build with Oracle, its Paper design (c · 15): the serif heading, the sections on the
  // left (then Workspaces, Your data and Proof, which open their pages), one section on the right, the save bar below.
  const sec = SECTIONS.find((s) => s.id === section)!;
  const body: Record<Sec, React.ReactNode> = {
    claude: (
      <CCard>
        <CRow label={t("Claude Code program")} note={t("Runs both Chat and Terminal. Leave empty to use PURRBOT_CLAUDE, else claude on PATH.")} dot={changed("claudePath")}>
          <input className={`${cBox(changed("claudePath"), true)} w-full px-3`} value={cfg.claudePath ?? ""} placeholder={info ? shortPath(info.claude) : undefined} onChange={(e) => set("claudePath", e.target.value)} />
          <p className="text-[12.5px] leading-4 text-faint">
            {t("Now:")}{" "}
            {info ? (
              <>
                <span className="font-mono text-[12px]">{shortPath(info.claude)}</span> · {info.claudeVersion ? t("version @v", { "@v": info.claudeVersion }) : t("unknown version")}
              </>
            ) : (
              "…"
            )}
          </p>
        </CRow>
        <CRow label={t("Engine")} note={t("How a chat turn runs Claude Code. Warm pool skips the start on the next turn.")} dot={changed("engine")}>
          <SelectBox aria-label={t("Engine")} className={`${cBox(changed("engine"))} pl-3`} value={cfg.engine ?? "cli"} onChange={(e) => set("engine", e.target.value as "pool" | "oneshot" | "cli" | "omp")}>
            {engineOptions}
          </SelectBox>
        </CRow>
        <CRow label={t("Default model")} note={t("For a folder or bot with no model chosen.")} dot={changed("defaultModel")}>
          <SelectBox aria-label={t("Default model")} className={`${cBox(changed("defaultModel"))} pl-3`} value={cfg.defaultModel ?? ""} onChange={(e) => set("defaultModel", e.target.value)}>
            {modelOptions}
          </SelectBox>
        </CRow>
        <CRow label={t("Default credentials")} note={t("For a folder with no choice yet. A folder's .envrc still applies.")} dot={changed("defaultAuth")}>
          <SelectBox aria-label={t("Default credentials")} className={`${cBox(changed("defaultAuth"))} pl-3`} value={cfg.defaultAuth ?? ""} onChange={(e) => set("defaultAuth", e.target.value)}>
            {credOptions(t("Automatic"))}
          </SelectBox>
          {!cfg.defaultAuth && <p className="text-[12.5px] leading-4 text-faint">{t("The folder's .envrc when it has a Claude login, else the server's.")}</p>}
        </CRow>
        <CRow label={t("Default arguments")} note={t("Claude Code flags for folders with none set.")} dot={changed("defaultArgs")}>
          <input className={`${cBox(changed("defaultArgs"), true)} w-full px-3`} value={cfg.defaultArgs ?? ""} onChange={(e) => set("defaultArgs", e.target.value)} placeholder="--effort high" />
        </CRow>
        <CRow label={t("Idle terminal")} note={t("A terminal nobody watches ends after this long.")} dot={changed("orphanSeconds")}>
          <span className="flex items-center gap-2.5">
            <input
              type="number"
              min={5}
              max={3600}
              aria-label={t("Idle terminal, seconds")}
              className={`${cBox(changed("orphanSeconds"))} w-[90px] px-3 tabular`}
              value={cfg.orphanSeconds ?? 30}
              onChange={(e) => set("orphanSeconds", Number(e.target.value))}
            />
            <span className="text-[14px] leading-[18px] text-mute">{t("seconds")}</span>
          </span>
        </CRow>
      </CCard>
    ),
    providers: <CCard>{providers}</CCard>,
    plugins: (
      <CCard>
        <PluginList />
      </CCard>
    ),
    import: (
      <CCard>
        <CRow label={t("Team file")} note={t("Default for Import a team (fleet YAML).")} dot={changed("teamFilePath")}>
          <input className={`${cBox(changed("teamFilePath"), true)} w-full px-3`} value={cfg.teamFilePath ?? ""} placeholder="~/team.yaml" onChange={(e) => set("teamFilePath", e.target.value)} />
        </CRow>
        <CRow label={t("Team charter repo")} note={t("Default for Import from a team charter.")} dot={changed("charterPath")}>
          <input className={`${cBox(changed("charterPath"), true)} w-full px-3`} value={cfg.charterPath ?? ""} placeholder="~/Code/my-team-charter" onChange={(e) => set("charterPath", e.target.value)} />
        </CRow>
      </CCard>
    ),
    browser: (
      <CCard>
        <CRow label={t("Look")} note={t("Each site has its own default; a change reloads the page.")} wide>
          {lookCards("grid w-full grid-cols-1 gap-2 @min-[480px]:grid-cols-2")}
        </CRow>
        {sites && (
          <CRow label={t("Open on a site")} note={t("The hosted copies of this page, with this purrbot already picked: nothing to type there.")}>
            {siteLinks("rounded-lg border border-select px-3 py-1.5 text-[13px] hover:bg-raise")}
          </CRow>
        )}
        <CRow label={t("Phone")} note={t("Scan a QR code with the phone to pair it (scan to pair).")}>
          <a href="#/pair" className="rounded-lg border border-select px-3 py-1.5 text-[13px] hover:bg-raise">{t("Pair a phone")}</a>
        </CRow>
        <CRow label={t("Theme")}>
          <Segmented {...theme} />
        </CRow>
        <CRow label={t("Density")} note={t("How tight the lists sit: the sidebar, sessions, rooms and the other lists. Used at once.")} wide>
          <DensityPicker />
        </CRow>
        <CRow label={t("Language")} note={t("Used for every page in this browser; a change reloads the page.")} wide>
          <LanguagePicker />
        </CRow>
        <CRow label={t("Debug")}>
          <Checkbox checked={debugOpen} onChange={(e) => setDebugOpen(e.target.checked)}>{t("Open the Debug panel")}</Checkbox>
          <Checkbox checked={claudeDebug} onChange={(e) => setClaudeDebug(e.target.checked)}>
            <span>
              <span className="font-mono text-[13px]">claude --debug</span> {t("and OpenTelemetry on chat turns and terminals")}
            </span>
          </Checkbox>
        </CRow>
      </CCard>
    ),
    kept: (
      <CCard>
        {kept.map(([k, v]) => (
          <CRow key={k} label={k}>
            <span className="font-mono text-[12.5px] leading-[18px] break-all text-soft">{v.replace(/^\/Users\/[^/]+/, "~")}</span>
          </CRow>
        ))}
        <CRow label={t("Server")}>
          <span className="font-mono text-[12.5px] leading-[18px] text-soft">{server}</span>
        </CRow>
      </CCard>
    ),
    hidden: (
      <CCard>
        <HiddenSessions />
      </CCard>
    ),
    people: <PeopleSettings />,
    account: <AccountSettings />,
  };
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[944px] flex-col sp-gap-26 px-8 pt-9 pb-12">
          <div className="flex flex-col gap-1.5">
            <h2 className="page-title text-[34px] leading-10">{t("Settings")}</h2>
            <p className="text-[14px] leading-[18px] text-mute">{t("How purrbot runs Claude Code on this computer, and what it starts with.")}</p>
          </div>
          <div className="flex flex-col gap-6 @min-[824px]:flex-row @min-[824px]:items-start @min-[824px]:gap-9">
            <nav aria-label={t("Settings sections")} className="flex flex-wrap gap-0.5 @min-[824px]:w-[190px] @min-[824px]:shrink-0 @min-[824px]:flex-col">
              {SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  aria-current={section === s.id ? "true" : undefined}
                  className={`flex h-[34px] shrink-0 items-center gap-2 rounded-lg px-3 text-left text-[14px] leading-[18px] ${section === s.id ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise/60 hover:text-ink"}`}
                >
                  {s.label}
                  {KEYS[s.id]?.some(changed) && <span title={t("Changed, not saved yet")} className="size-1.5 shrink-0 rounded-full bg-[#f0b35a]" />}
                </button>
              ))}
              <div className="hidden px-3 py-2.5 @min-[824px]:flex">
                <span className="h-px grow bg-line" />
              </div>
              {(
                [
                  ["#/workspaces", t("Workspaces"), t("Switch, import a team, delete, or reset purrbot")],
                  ["#/data", t("Your data"), t("What purrbot keeps, where, and how big; download or import it")],
                  ["#/proof", t("Proof"), t("What every turn really ran")],
                ] as const
              ).map(([href, label, title]) => (
                <a key={href} href={href} title={title} className="flex h-[34px] shrink-0 items-center justify-between gap-2 rounded-lg px-3 text-[14px] leading-[18px] text-soft hover:bg-raise/60 hover:text-ink">
                  {label}
                  <ArrowUpRight size={13} strokeWidth={1.8} className="shrink-0 text-faint" />
                </a>
              ))}
            </nav>
            <div className="flex min-w-0 grow flex-col gap-3.5">
              <div className="flex flex-col sp-gap-3">
                <h3 className="text-[16px] leading-5 font-semibold">{sec.label}</h3>
                <p className="text-[13px] leading-[17px] text-mute">{sec.note}</p>
              </div>
              {body[section]}
            </div>
          </div>
        </div>
      </div>
      <div className="shrink-0 border-t border-line bg-bg py-3">
        <div className="mx-auto flex max-w-[944px] flex-wrap items-center gap-3 px-8 @min-[824px]:pl-[258px]">
          <button
            type="button"
            onClick={save}
            disabled={!dirty}
            className="h-9 rounded-[9px] bg-ginger-fill px-4 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:bg-raise disabled:text-faint"
          >
            {t("Save settings")}
          </button>
          {dirty && (
            <span className="flex items-center sp-gap-7 text-[13px] leading-4 text-mute">
              <span className="size-1.5 rounded-full bg-[#f0b35a]" />
              {notSaved}
            </span>
          )}
          {done && !dirty && (
            <span className="flex items-center gap-1 text-[13px] leading-4 text-mute">
              <Check size={14} /> {t("Saved")}
            </span>
          )}
          {error && <span className="text-[13px] leading-4 text-danger">{error}</span>}
        </div>
      </div>
    </div>
  );
}
