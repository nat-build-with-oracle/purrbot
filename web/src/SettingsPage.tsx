// Settings: how purrbot runs Claude Code, its defaults, and where everything is kept.
import { Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { type AuthOptions, type Config, getAuth, getConfig, getModels, type ModelOption, type Provider, putConfig } from "./api";
import { Segmented } from "./ui";
import { LOOK, LOOKS, SITE_LOOK_DEFAULT, setLook } from "./look";
import { hosted } from "./host";

type Info = { claude: string; claudeVersion: string | null; gateway: string | null; host: string; port: number; configFile?: string; sites?: string[] };

function Row({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[220px_1fr] items-start gap-6 border-b border-line py-4 last:border-0">
      <div>
        <p className="text-[14px] font-medium">{label}</p>
        {note && <p className="mt-0.5 text-[12.5px] text-faint">{note}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h3 className="text-[13px] font-semibold text-soft">{title}</h3>
      <div className="mt-2 rounded-xl border border-line px-5">{children}</div>
    </section>
  );
}

const input = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]";

export function SettingsPage({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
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

  useEffect(() => {
    getConfig().then((c) => {
      setCfg(c);
      setSaved(c);
    });
    fetch("/api/info").then((r) => r.json()).then(setInfo);
    getAuth("~").then(setAuth).catch(() => {});
    getModels("~", "server").then(setModels).catch(() => {});
  }, []);
  useEffect(() => localStorage.setItem("purrbot-sidebar", grouping), [grouping]);
  useEffect(() => localStorage.setItem("purrbot-debug", debugOpen ? "1" : "0"), [debugOpen]);
  useEffect(() => localStorage.setItem("purrbot-claude-debug", claudeDebug ? "1" : "0"), [claudeDebug]);

  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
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
              <option value="pool">Warm pool · 5 min (Agent SDK)</option>
              <option value="oneshot">One-shot · one process per turn</option>
              <option value="cli">claude -p · the plain CLI per turn (default)</option>
              <option value="omp">omp · oh-my-pi over ACP (approval cards, warm 5 min, its own sessions and models)</option>
            </select>
          </Row>
          <Row label="Default model" note="For a folder or bot with no model chosen.">
            <select className={input} value={cfg.defaultModel ?? ""} onChange={(e) => set("defaultModel", e.target.value)}>
              <option value="">Claude Code's own default</option>
              {models.filter((m) => m.value !== "default").map((m) => (
                <option key={m.value} value={m.value}>
                  {m.displayName.toLowerCase() === m.value ? m.displayName : `${m.value} · ${m.displayName}`}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Default credentials" note="For a folder with no choice yet. A folder's .envrc still applies when you pick it there.">
            <select className={input} value={cfg.defaultAuth ?? ""} onChange={(e) => set("defaultAuth", e.target.value)}>
              <option value="">Automatic (the folder's .envrc when it has Claude auth, else the server env)</option>
              <option value="server">Server env{auth?.server.gateway ? ` (${auth.server.gateway})` : ""}</option>
              <option value="folder">Folder .envrc</option>
              {(auth?.tokens ?? []).map((t) => (
                <option key={t} value={`token:${t}`}>
                  maw token {t}
                </option>
              ))}
              {(cfg.providers ?? []).map((p) => (
                <option key={p.id} value={`provider:${p.id}`}>
                  {p.name}
                </option>
              ))}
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

        <Group title="Providers">
          <Providers list={cfg.providers ?? []} onChange={(providers) => (setCfg({ ...cfg, providers }), setDone(false))} />
        </Group>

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

        <Group title="This browser">
          <Row label="Look" note="Kept in this browser. Each site has its own default; a change reloads the page.">
            <div className="grid grid-cols-1 gap-2 min-[900px]:grid-cols-2">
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
                      {l.id === SITE_LOOK_DEFAULT && <span className="rounded bg-raise px-1 text-[10.5px] font-normal text-faint">default here</span>}
                    </span>
                    <span className="block truncate text-[12px] text-faint">{l.note}</span>
                  </span>
                  {l.id === LOOK && <Check size={15} className="shrink-0 text-ginger" />}
                </button>
              ))}
            </div>
          </Row>
          {!hosted && !!info?.sites?.length && (
            <Row label="Open on a site" note="The hosted copies of this page, with this purrbot already picked: nothing to type there.">
              <div className="flex flex-wrap gap-2">
                {info.sites.map((site) => {
                  const look = LOOKS.find((l) => l.site && site === `https://${l.site}.buildwithoracle.com`);
                  return (
                    <a
                      key={site}
                      href={`${site}/?host=${encodeURIComponent(location.origin)}`}
                      target="_blank"
                      rel="noopener"
                      className="rounded-full border border-line px-3.5 py-1.5 text-[13px] hover:bg-raise"
                    >
                      <span className="font-medium">{new URL(site).host}</span>
                      {look && <span className="text-faint"> · {look.name}</span>}
                    </a>
                  );
                })}
              </div>
            </Row>
          )}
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
          {[
            ["Server settings", info?.configFile ?? "~/.config/purrbot/config.json"],
            ["Pins, tokens, models, arguments", "~/.config/purrbot/prefs.json"],
            ["Imported workspaces", "~/.config/purrbot/workspaces/"],
            ["Backups from Reset", "~/.config/purrbot/backups/"],
            ["Attached files", "~/.cache/purrbot/uploads/"],
            ["Bot icons in a repo", "<bot folder>/.purrbot/bot.json"],
            ["Claude Code sessions (not purrbot's)", "~/.claude/projects/"],
          ].map(([k, v]) => (
            <Row key={k} label={k}>
              <span className="font-mono text-[12.5px] text-soft">{v.replace(/^\/Users\/[^/]+/, "~")}</span>
            </Row>
          ))}
          <Row label="Server">
            <span className="font-mono text-[12.5px] text-soft">
              {info ? `${info.host}:${info.port}` : "…"}
              {info?.gateway ? ` · model gateway ${info.gateway}` : " · Claude Code login on this computer"}
            </span>
          </Row>
        </Group>

        <HiddenSessions />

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

// Sessions hidden with "Hide from purrbot" (a right-click on a session): count and bring them all back.
function HiddenSessions() {
  const [n, setN] = useState<number | null>(null);
  const load = () => fetch("/api/prefs").then((r) => r.json()).then((p) => setN((p.hiddenSessions ?? []).length));
  useEffect(() => {
    load();
  }, []);
  const unhide = async () => {
    const p = await fetch("/api/prefs").then((r) => r.json());
    await fetch("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...p, hiddenSessions: [] }) });
    load();
  };
  return (
    <Group title="Hidden sessions">
      <Row label="Hidden from purrbot" note="Right-click a session, Hide from purrbot. The session itself stays in Claude Code.">
        <div className="flex items-center gap-3">
          <span className="text-[13.5px] tabular">{n ?? "…"} hidden</span>
          <button type="button" onClick={unhide} disabled={!n} className="rounded-full border border-line px-3 py-1 text-[13px] font-medium hover:bg-side disabled:opacity-40">
            Show them again
          </button>
        </div>
      </Row>
    </Group>
  );
}

// Providers (Nat 2026-11-29: "มันต้องไม่ใช่ .sh แล้วป่ะ"): model services besides Claude, chosen per turn in the composer's
// credentials picker. The key stays in pass: only the entry's NAME is saved. Z.ai is a preset so nobody types a URL.
const ZAI: Provider = { id: "zai", name: "Z.ai (GLM)", baseUrl: "https://api.z.ai/api/anthropic", keyRef: "glm/zai-2", models: { default: "glm-5.4", opus: "glm-5.4", sonnet: "glm-5.4", haiku: "glm-5.3-flash" } };
function Providers({ list, onChange }: { list: Provider[]; onChange: (l: Provider[]) => void }) {
  const put = (i: number, p: Provider) => onChange(list.map((x, k) => (k === i ? p : x)));
  const cell = "rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-[12.5px] outline-none";
  return (
    <div className="py-4">
      <p className="text-[12.5px] text-faint">
        A provider is a model service Claude Code talks to instead of Claude (an Anthropic-compatible door). Pick it per folder or session in the
        composer's credentials. The key is read from <span className="font-mono">pass</span> when a turn starts; only the entry name is saved here.
      </p>
      {list.map((p, i) => (
        <div key={i} className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-line p-3">
          <input className={cell} value={p.name} placeholder="Name" onChange={(e) => put(i, { ...p, name: e.target.value })} />
          <input className={cell} value={p.id} placeholder="id (a-z, 0-9, -)" onChange={(e) => put(i, { ...p, id: e.target.value })} />
          <input className={`${cell} col-span-2`} value={p.baseUrl} placeholder="https://… (Anthropic-compatible)" onChange={(e) => put(i, { ...p, baseUrl: e.target.value })} />
          <input className={cell} value={p.keyRef} placeholder="pass entry, e.g. glm/zai-2" onChange={(e) => put(i, { ...p, keyRef: e.target.value })} />
          <input className={cell} value={p.models?.default ?? ""} placeholder="default model" onChange={(e) => put(i, { ...p, models: { ...p.models, default: e.target.value } })} />
          {(["opus", "sonnet", "haiku"] as const).map((k) => (
            <input key={k} className={cell} value={p.models?.[k] ?? ""} placeholder={`${k} →`} onChange={(e) => put(i, { ...p, models: { ...p.models, [k]: e.target.value } })} />
          ))}
          <button type="button" onClick={() => onChange(list.filter((_, k) => k !== i))} className="flex items-center justify-center gap-1.5 rounded-lg border border-line text-[12.5px] text-soft hover:text-ink">
            <Trash2 size={13} /> Remove
          </button>
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        {!list.some((p) => p.id === "zai") && (
          <button type="button" onClick={() => onChange([...list, ZAI])} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink">
            <Plus size={13} /> Add Z.ai (GLM)
          </button>
        )}
        <button type="button" onClick={() => onChange([...list, { id: "", name: "", baseUrl: "https://", keyRef: "", models: {} }])} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink">
          <Plus size={13} /> Add another
        </button>
      </div>
    </div>
  );
}
