// Classic's Settings: the one long page purrbot serves itself, group under group, the save bar sticky under Import.
import { Check } from "lucide-react";
import { Segmented } from "../ui";
import { Row, Group, input } from "./parts";
import { HiddenSessions } from "./HiddenSessions";
import { PluginList } from "./Plugins";
import { type SettingsState } from "./useSettings";

export function ClassicSettings({ s }: { s: SettingsState }) {
  const { dark, setDark, cfg, info, error, done, grouping, setGrouping, debugOpen, setDebugOpen, claudeDebug, setClaudeDebug, dirty, set, save, engineOptions, modelOptions, autoNote, credOptions, providers, kept, server, lookCards, siteLinks, sites } = s;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[820px] px-8 pt-12 pb-24">
        <h2 className="page-title text-[36px] leading-[1.1] font-bold tracking-[-0.03em]">Settings</h2>
        <p className="mt-2 text-soft">How purrbot runs Claude Code on this computer, and what it starts with.</p>

        <Group title="Claude Code">
          <Row label="Claude Code program" note="Runs both the Chat and the Terminal view. Empty: PURRBOT_CLAUDE, else claude on PATH.">
            <input className={`${input} font-mono`} value={cfg.claudePath ?? ""} placeholder={info?.claude} onChange={(e) => set("claudePath", e.target.value)} />
            <p className="mt-1.5 text-[12.5px] text-faint">Now: {info ? `${info.claude} · ${info.claudeVersion ?? "unknown version"}` : "…"}</p>
          </Row>
          <Row
            label="Engine"
            note="How a chat turn runs Claude Code. Warm pool: the session's process stays up 5 minutes after a turn, so the next message skips the start (at most 3 kept idle). One-shot: a new process every turn, nothing kept."
          >
            <select className={input} value={cfg.engine ?? "cli"} onChange={(e) => set("engine", e.target.value as "pool" | "oneshot" | "cli" | "omp")}>
              {engineOptions}
            </select>
          </Row>
          <Row label="Default model" note="For a folder or bot with no model chosen.">
            <select className={input} value={cfg.defaultModel ?? ""} onChange={(e) => set("defaultModel", e.target.value)}>
              {modelOptions}
            </select>
          </Row>
          <Row label="Default credentials" note="For a folder with no choice yet. A folder's .envrc still applies when you pick it there.">
            <select className={input} value={cfg.defaultAuth ?? ""} onChange={(e) => set("defaultAuth", e.target.value)}>
              {credOptions(`Automatic (${autoNote})`)}
            </select>
          </Row>
          <Row label="Default arguments" note="Claude Code flags for folders with none set, e.g. --effort high.">
            <input className={`${input} font-mono`} value={cfg.defaultArgs ?? ""} onChange={(e) => set("defaultArgs", e.target.value)} placeholder="--effort high" />
          </Row>
          <Row label="Idle terminal" note="A terminal nobody is watching is ended after this many seconds (switching to Chat ends it at once).">
            <input
              type="number"
              min={5}
              max={3600}
              className={`${input} !w-32 tabular`}
              value={cfg.orphanSeconds ?? 30}
              onChange={(e) => set("orphanSeconds", Number(e.target.value))}
            />
          </Row>
        </Group>

        <Group title="Providers">{providers}</Group>

        <Group title="Import">
          <Row label="Team file" note="Default for Import a team (fleet YAML).">
            <input className={`${input} font-mono`} value={cfg.teamFilePath ?? ""} placeholder="~/team.yaml" onChange={(e) => set("teamFilePath", e.target.value)} />
          </Row>
          <Row label="Team charter repo" note="Default for Import from a team charter.">
            <input className={`${input} font-mono`} value={cfg.charterPath ?? ""} placeholder="~/Code/my-team-charter" onChange={(e) => set("charterPath", e.target.value)} />
          </Row>
        </Group>

        <div className="sticky bottom-0 z-10 -mx-8 mt-6 flex items-center gap-3 border-t border-line bg-bg/90 px-8 py-3 backdrop-blur">
          <button
            type="button"
            onClick={save}
            disabled={!dirty}
            className="rounded-full bg-ginger-fill px-5 py-2 text-[14px] font-semibold text-ginger-ink shadow-[0_8px_20px_-10px_rgb(0_0_0/0.4)] hover:bg-ginger-hover disabled:bg-raise disabled:text-faint disabled:shadow-none"
          >
            Save settings
          </button>
          {done && !dirty && (
            <span className="flex items-center gap-1 text-[13px] text-soft">
              <Check size={14} /> Saved
            </span>
          )}
          {error && <span className="text-[13px] text-danger">{error}</span>}
        </div>

        <Group title="Plugins">
          <PluginList />
        </Group>

        <Group title="This browser">
          <Row label="Look" note="Kept in this browser. Each site has its own default; a change reloads the page.">
            {lookCards("grid grid-cols-1 gap-2 min-[900px]:grid-cols-2")}
          </Row>
          {sites && (
            <Row label="Open on a site" note="The hosted copies of this page, with this purrbot already picked: nothing to type there.">
              {siteLinks("rounded-full border border-line px-3.5 py-1.5 text-[13px] hover:bg-raise")}
            </Row>
          )}
          <Row label="Phone" note="Scan a QR code with the phone to pair it (scan to pair).">
            <a href="#/pair" className="inline-block rounded-full border border-line px-3.5 py-1.5 text-[13px] hover:bg-raise">Pair a phone</a>
          </Row>
          <Row label="Theme">
            <Segmented label="Theme" value={dark ? "dark" : "light"} onChange={(v) => setDark(v === "dark")} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          </Row>
          <Row label="Sidebar groups by" note="On This computer.">
            <Segmented
              label="Sidebar grouping"
              value={grouping}
              onChange={setGrouping}
              options={[
                { value: "bots", label: "Bots" },
                { value: "folders", label: "Folders" },
                { value: "sessions", label: "Sessions" },
              ]}
            />
          </Row>
          <Row label="Debug">
            <label className="flex items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={debugOpen} onChange={(e) => setDebugOpen(e.target.checked)} className="accent-[#e8892b]" /> Open the Debug panel
            </label>
            <label className="mt-2 flex items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={claudeDebug} onChange={(e) => setClaudeDebug(e.target.checked)} className="accent-[#e8892b]" />
              <span className="font-mono">claude --debug</span> and OpenTelemetry on chat turns and terminals
            </label>
          </Row>
        </Group>

        <Group title="Where things are kept">
          {kept.map(([k, v]) => (
            <Row key={k} label={k}>
              <span className="font-mono text-[12.5px] text-soft">{v.replace(/^\/Users\/[^/]+/, "~")}</span>
            </Row>
          ))}
          <Row label="Server">
            <span className="font-mono text-[12.5px] text-soft">{server}</span>
          </Row>
        </Group>

        <HiddenSessions />

        <Group title="Your data and proof">
          <Row label="Your data" note="What purrbot keeps, where, and how big; export or import it.">
            <a href="#/data" className="inline-block rounded-full border border-line px-4 py-1.5 text-[13.5px] font-medium hover:bg-side">
              Open Your data
            </a>
          </Row>
          <Row label="Proof" note="What every turn really ran: engine, process, login and model.">
            <a href="#/proof" className="inline-block rounded-full border border-line px-4 py-1.5 text-[13.5px] font-medium hover:bg-side">
              Open Proof
            </a>
          </Row>
        </Group>

        <Group title="Workspaces and reset">
          <Row label="Workspaces" note="Switch, import a team, delete, or reset purrbot.">
            <a href="#/workspaces" className="inline-block rounded-full border border-line px-4 py-1.5 text-[13.5px] font-medium hover:bg-side">
              Open Workspaces
            </a>
          </Row>
        </Group>
      </div>
    </div>
  );
}
