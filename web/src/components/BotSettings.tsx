// Bot settings for a workspace bot, like OpenBot's Agent settings: who it is (name, title, soul) and how it runs
// (model, credentials, folder). Saved into the workspace file; the next session of this bot uses it.
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { type AuthOptions, getAuth, getModels, type ModelOption, type WsBot } from "../lib/api";
import { useWorkspace } from "./workspace";
import { LOOK, NEW_FRAME } from "../lib/look";
import { t } from "../lib/i18n";

const SOUL_MAX = 2000;
const field = "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]";
// The newer looks: the Claude look's panel takes the place of the bot page's right panel (340 wide), Purple's is a
// white column with its lime Save. Classic keeps the strings it had.
const NEW_FIELD =
  LOOK === "purple"
    ? "mt-1.5 w-full rounded-xl border border-[#dcddeb] bg-[#fbfbfe] px-3 py-[9px] outline-none focus:border-ginger/50 dark:border-line dark:bg-field"
    : "mt-1.5 w-full rounded-[10px] border border-select bg-field px-3 py-2 outline-none focus:border-faint/50";
const S = !NEW_FRAME
  ? {
      aside: "flex w-[380px] shrink-0 flex-col border-l border-line bg-bg",
      head: "flex h-[60px] shrink-0 items-center gap-2 border-b border-line px-4",
      title: "font-semibold",
      where: "truncate text-[12px] text-faint",
      close: "ml-auto grid size-8 place-items-center rounded-md text-soft hover:bg-side hover:text-ink",
      body: "min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 text-[13px]",
      group: "text-[12px] font-semibold text-faint",
      input: field,
      soul: `${field} min-h-[180px] resize-y leading-relaxed`,
      folder: `${field} font-mono text-[12.5px]`,
      foot: "flex shrink-0 items-center gap-2 border-t border-line px-5 py-3",
      save: "rounded-full bg-ginger-fill px-4 py-1.5 text-[13.5px] font-semibold text-ginger-ink hover:bg-ginger-hover disabled:bg-raise disabled:text-faint",
    }
  : LOOK === "purple"
    ? {
        aside: "flex w-[380px] shrink-0 flex-col border-l border-line bg-card",
        head: "flex h-[72px] shrink-0 items-center gap-2 border-b border-line px-5",
        title: "text-[17px] leading-[22px] font-bold",
        where: "truncate text-[12.5px] text-faint",
        close: "ml-auto grid size-9 place-items-center rounded-full text-soft hover:bg-select hover:text-ink",
        body: "min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 text-[13.5px] font-medium",
        group: "text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase",
        input: `${NEW_FIELD} text-[13.5px] font-normal`,
        soul: `${NEW_FIELD} min-h-[180px] resize-y text-[13.5px] leading-relaxed font-normal`,
        folder: `${NEW_FIELD} font-mono text-[12.5px] font-normal`,
        foot: "flex shrink-0 items-center gap-3 border-t border-line px-5 py-4",
        save: "rounded-[28px] bg-[#d7f36a] px-5 py-2.5 text-[14px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50 disabled:hover:bg-[#d7f36a]",
      }
    : {
        aside: "flex w-[340px] shrink-0 flex-col border-l border-line bg-bg max-lg:w-auto max-lg:border-t max-lg:border-l-0",
        head: "flex shrink-0 items-center gap-2 px-[22px] pt-[22px] pb-2",
        title: "text-[15px] leading-5 font-medium",
        where: "truncate text-[12.5px] text-faint",
        close: "ml-auto grid size-8 place-items-center rounded-md text-mute hover:bg-raise hover:text-ink",
        body: "min-h-0 flex-1 space-y-6 overflow-y-auto px-[22px] py-4 text-[13.5px]",
        group: "text-[12px] leading-4 font-medium tracking-[0.06em] text-faint uppercase",
        input: `${NEW_FIELD} text-[14px]`,
        soul: `${NEW_FIELD} min-h-[180px] resize-y text-[13.5px] leading-[21px]`,
        folder: `${NEW_FIELD} font-mono text-[12.5px]`,
        foot: "flex shrink-0 items-center gap-2 border-t border-line px-[22px] py-3",
        save: "flex h-[34px] items-center rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-35 disabled:hover:bg-ginger-fill",
      };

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
    <aside className={S.aside}>
      <div className={S.head}>
        <span className={S.title}>{t("Bot settings")}</span>
        <span className={S.where}>{ws?.name}</span>
        <button type="button" aria-label={t("Close bot settings")} onClick={onClose} className={S.close}>
          <X size={16} />
        </button>
      </div>
      <div className={S.body}>
        <section className="space-y-3">
          <p className={S.group}>{t("Who")}</p>
          <label className="block">
            {t("Name")}
            <input className={S.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="block">
            {t("Also called")}
            <input
              className={S.input}
              value={form.aliases}
              placeholder={t("e.g. Pixel, พิกเซล, the front-desk bot")}
              onChange={(e) => setForm({ ...form, aliases: e.target.value })}
            />
            <span className="mt-1 block text-[12px] text-faint">{t("Other names, separated by commas: a nickname, a Thai name, its old name. Search and the CLI find it by any of them.")}</span>
          </label>
          <label className="block">
            {t("Title")}
            <input className={S.input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block">
            <span className="flex justify-between">
              {t("Soul")} <span className={`tabular ${form.soul.length > SOUL_MAX ? "text-danger" : "text-faint"}`}>{form.soul.length} / {SOUL_MAX}</span>
            </span>
            <textarea className={S.soul} value={form.soul} onChange={(e) => setForm({ ...form, soul: e.target.value })} />
            <span className="mt-1 block text-[12px] text-faint">{t("Added to Claude Code's system prompt for every turn of this bot.")}</span>
          </label>
        </section>
        <section className="space-y-3">
          <p className={S.group}>{t("How it runs")}</p>
          <label className="block">
            {t("Model")}
            <select className={S.input} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
              <option value="">{t("Default (Settings, else Claude Code's)")}</option>
              {models.filter((m) => m.value !== "default").map((m) => (
                <option key={m.value} value={m.value}>
                  {m.displayName.toLowerCase() === m.value ? m.displayName : `${m.value} · ${m.displayName}`}
                </option>
              ))}
              {form.model && !models.some((m) => m.value === form.model) && <option value={form.model}>{form.model}</option>}
            </select>
          </label>
          <label className="block">
            {t("Credentials")}
            <select className={S.input} value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })}>
              <option value="">{t("Default (the folder, else Settings)")}</option>
              {(auth?.tokens ?? []).map((tok) => (
                <option key={tok} value={tok}>
                  {t("maw token @token", { "@token": tok })}
                </option>
              ))}
              {form.token && !(auth?.tokens ?? []).includes(form.token) && <option value={form.token}>{t("maw token @token (not in pass)", { "@token": form.token })}</option>}
            </select>
          </label>
          <label className="block">
            {t("Folder")}
            <input className={S.folder} value={form.cwd} onChange={(e) => setForm({ ...form, cwd: e.target.value })} />
            <span className="mt-1 block text-[12px] text-faint">{t("Where its sessions start. Its icon comes from .purrbot/ here.")}</span>
          </label>
        </section>
      </div>
      <div className={S.foot}>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving || form.soul.length > SOUL_MAX}
          className={S.save}
        >
          {saving ? t("Saving…") : t("Save")}
        </button>
        {!dirty && !error && <span className="text-[12.5px] text-faint">{t("Up to date")}</span>}
        {error && <span className="text-[12.5px] text-danger">{error}</span>}
      </div>
    </aside>
  );
}
