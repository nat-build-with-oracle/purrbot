// Bot settings for a workspace bot, like OpenBot's Agent settings: who it is (name, title, soul) and how it runs
// (model, credentials, folder). Saved into the workspace file; the next session of this bot uses it.
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { type AuthOptions, getAuth, getModels, type ModelOption, type WsBot } from "./api";
import { useWorkspace } from "./workspace";

const SOUL_MAX = 2000;
const field = "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]";

export function BotSettings({ bot, onClose }: { bot: WsBot; onClose: () => void }) {
  const { ws, reload } = useWorkspace();
  const [form, setForm] = useState({ name: bot.name, aliases: (bot.aliases ?? []).join(", "), title: bot.title ?? "", soul: bot.soul ?? "", model: bot.model ?? "", token: bot.token ?? "", cwd: bot.cwd });
  const [models, setModels] = useState<ModelOption[]>([]);
  const [auth, setAuth] = useState<AuthOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setForm({ name: bot.name, aliases: (bot.aliases ?? []).join(", "), title: bot.title ?? "", soul: bot.soul ?? "", model: bot.model ?? "", token: bot.token ?? "", cwd: bot.cwd });
  }, [bot]);
  useEffect(() => {
    getModels(bot.cwd, bot.token ? `token:${bot.token}` : "server").then(setModels).catch(() => {});
    getAuth(bot.cwd).then(setAuth).catch(() => {});
  }, [bot.cwd, bot.token]);
  const dirty =
    form.name !== bot.name || form.aliases !== (bot.aliases ?? []).join(", ") || form.title !== (bot.title ?? "") || form.soul !== (bot.soul ?? "") || form.model !== (bot.model ?? "") || form.token !== (bot.token ?? "") || form.cwd !== bot.cwd;

  const save = async () => {
    if (!ws) return;
    setSaving(true);
    setError(null);
    try {
      const r = await fetch(`/api/workspaces/${ws.id}/bots/${bot.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l border-line bg-bg">
      <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line px-4">
        <span className="font-semibold">Bot settings</span>
        <span className="truncate text-[12px] text-faint">{ws?.name}</span>
        <button type="button" aria-label="Close bot settings" onClick={onClose} className="ml-auto grid size-8 place-items-center rounded-md text-soft hover:bg-side hover:text-ink">
          <X size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 text-[13px]">
        <section className="space-y-3">
          <p className="text-[12px] font-semibold text-faint">Who</p>
          <label className="block">
            Name
            <input className={field} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="block">
            Also called
            <input
              className={field}
              value={form.aliases}
              placeholder="e.g. Pixel, พิกเซล, the front-desk bot"
              onChange={(e) => setForm({ ...form, aliases: e.target.value })}
            />
            <span className="mt-1 block text-[12px] text-faint">Other names, separated by commas: a nickname, a Thai name, its old name. Search and the CLI find it by any of them.</span>
          </label>
          <label className="block">
            Title
            <input className={field} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block">
            <span className="flex justify-between">
              Soul <span className={`tabular ${form.soul.length > SOUL_MAX ? "text-danger" : "text-faint"}`}>{form.soul.length} / {SOUL_MAX}</span>
            </span>
            <textarea className={`${field} min-h-[180px] resize-y leading-relaxed`} value={form.soul} onChange={(e) => setForm({ ...form, soul: e.target.value })} />
            <span className="mt-1 block text-[12px] text-faint">Added to Claude Code's system prompt for every turn of this bot.</span>
          </label>
        </section>
        <section className="space-y-3">
          <p className="text-[12px] font-semibold text-faint">How it runs</p>
          <label className="block">
            Model
            <select className={field} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
              <option value="">Default (Settings, else Claude Code's)</option>
              {models.filter((m) => m.value !== "default").map((m) => (
                <option key={m.value} value={m.value}>
                  {m.displayName.toLowerCase() === m.value ? m.displayName : `${m.value} · ${m.displayName}`}
                </option>
              ))}
              {form.model && !models.some((m) => m.value === form.model) && <option value={form.model}>{form.model}</option>}
            </select>
          </label>
          <label className="block">
            Credentials
            <select className={field} value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })}>
              <option value="">Default (the folder, else Settings)</option>
              {(auth?.tokens ?? []).map((t) => (
                <option key={t} value={t}>
                  maw token {t}
                </option>
              ))}
              {form.token && !(auth?.tokens ?? []).includes(form.token) && <option value={form.token}>maw token {form.token} (not in pass)</option>}
            </select>
          </label>
          <label className="block">
            Folder
            <input className={`${field} font-mono text-[12.5px]`} value={form.cwd} onChange={(e) => setForm({ ...form, cwd: e.target.value })} />
            <span className="mt-1 block text-[12px] text-faint">Where its sessions start. Its icon comes from .purrbot/ here.</span>
          </label>
        </section>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-line px-5 py-3">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving || form.soul.length > SOUL_MAX}
          className="rounded-full bg-ginger-fill px-4 py-1.5 text-[13.5px] font-semibold text-ginger-ink hover:bg-ginger-hover disabled:bg-raise disabled:text-faint"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        {!dirty && !error && <span className="text-[12.5px] text-faint">Up to date</span>}
        {error && <span className="text-[12.5px] text-danger">{error}</span>}
      </div>
    </aside>
  );
}
