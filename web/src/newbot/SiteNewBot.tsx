// New bot, the same form in every look (Nat 2026-12-08): one column of fields. NewBotPage owns the form, its state and
// the calls, and hands them in.
import { Cpu, KeyRound } from "lucide-react";
import { FolderInput } from "../chat/FolderInput";
import type { Workspace } from "../lib/api";
import { Cat } from "../components/cat";
import { Picker, type PickOption } from "../components/ui";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";
import { type BotForm, SOUL_MAX, starterSoul } from "./newBotText";

export function SiteNewBot({ form, setForm, idTouched, setIdTouched, id, ws, taken, where, fullName, folderName, defaultFolder, ready, saving, error, modelLabel, create, scene, modelOptions, tokenOptions }: {
  form: BotForm;
  setForm: (f: BotForm) => void;
  idTouched: boolean;
  setIdTouched: (v: boolean) => void;
  id: string;
  ws: Workspace | null;
  taken: boolean;
  where: string;
  fullName: string;
  folderName: string;
  defaultFolder: string;
  ready: boolean;
  saving: boolean;
  error: string | null;
  modelLabel: string;
  create: (ceremony?: boolean) => Promise<void>;
  scene: React.ReactNode;
  modelOptions: PickOption[];
  tokenOptions: PickOption[];
}) {
  const P = LOOK === "purple";
  const idShown = idTouched ? form.id : id;
  const idExample = t("fah-fun"); // what an ID looks like: the empty box's placeholder, and what gives it a width
  const setId = (v: string) => (setIdTouched(true), setForm({ ...form, id: v }));
  const starter = () => setForm({ ...form, soul: starterSoul(fullName, form.title.trim()) });
  const soulNote = ws ? t("Added to Claude Code's system prompt on every turn of this bot.") : t("Written to the bot folder's CLAUDE.md, which Claude Code reads there.");
  const count = (
    <span className={`text-[12.5px] leading-4 tabular ${form.soul.length > SOUL_MAX ? "text-danger" : "text-faint"}`}>
      {form.soul.length} / {SOUL_MAX}
    </span>
  );
  const idNotes = (
    <>
      {taken && <p className="text-[12.5px] leading-4 text-danger">{t("@where already has a bot with id @id.", { "@where": where, "@id": id })}</p>}
      {!id && form.name.trim() && <p className="text-[12.5px] leading-4 text-faint">{t("The name has no English letters: type an ID, e.g. fah-fun.")}</p>}
    </>
  );
  const group = P ? "text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase" : "text-[12px] leading-4 font-medium tracking-[0.06em] text-faint uppercase";
  const label = P ? "text-[13px] leading-4 font-semibold" : "text-[13px] leading-4 font-medium text-ink/90";
  const box = P
    ? "w-full rounded-xl border border-[#dcddeb] bg-bg outline-none placeholder:text-faint focus:border-ginger/50 dark:border-line"
    : "w-full rounded-[10px] border border-select bg-field text-ink outline-none placeholder:text-faint focus:border-faint/50";
  const pickerButton = P
    ? "flex w-full items-center gap-[7px] rounded-xl border border-[#dcddeb] px-3 py-2 text-left text-[13px] leading-4 font-medium hover:bg-select aria-expanded:bg-select dark:border-line [&>span:last-of-type]:flex-1"
    : "flex h-[42px] w-full items-center gap-2.5 rounded-[10px] border border-select bg-field px-[13px] text-left text-[14.5px] leading-[18px] text-ink hover:border-faint/50 aria-expanded:border-faint/50 [&>span:last-of-type]:flex-1";
  const modelPicker = (
    <Picker
      up={false}
      ariaLabel={t("Model")}
      icon={P ? <Cpu size={14} className="text-soft" /> : undefined}
      width={320}
      value={form.model}
      onChange={(v) => setForm({ ...form, model: v })}
      label={modelLabel}
      options={modelOptions}
      className="w-full"
      buttonClass={pickerButton}
    />
  );
  const tokenPicker = (
    <Picker
      up={false}
      ariaLabel={t("Credentials")}
      icon={P ? <KeyRound size={14} className="text-soft" /> : undefined}
      width={280}
      value={form.token}
      onChange={(v) => setForm({ ...form, token: v })}
      label={form.token ? t("maw token @token", { "@token": form.token }) : t("Default credentials")}
      options={tokenOptions}
      className="w-full"
      buttonClass={pickerButton}
    />
  );
  const sub = form.title.trim() || t("Name it, say who it is, pick how it runs.");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {scene}
      <div className="mx-auto flex max-w-[708px] flex-col gap-[26px] px-6 pt-10 pb-16">
        <div className="flex items-center gap-[18px]">
          <Cat folder={folderName} size={54} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 className="page-title truncate text-[32px] leading-[38px]">{fullName || t("New bot")}</h2>
            <p className="truncate text-[14px] leading-[18px] text-mute">
              {t("@sub · adds to @where", { "@sub": sub, "@where": where })}
            </p>
          </div>
        </div>
        <section className="flex flex-col gap-3.5">
          <h3 className={group}>{t("Who")}</h3>
          <div className="flex flex-wrap gap-3.5">
            <label className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>{t("Name")}</span>
              <input autoFocus className={`${box} h-[42px] px-[13px] text-[14.5px] leading-[18px]`} value={form.name} placeholder={t("ฟ้าฝุ่น")} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>
                {t("ID")} <span className="font-normal text-faint">{t("· English, names the folder")}</span>
              </span>
              {/* the folder's "-oracle" follows what is typed, greyed, unless the ID already ends with it */}
              <span className="flex h-[42px] cursor-text items-center rounded-[10px] border border-select bg-field px-[13px] font-mono text-[13.5px] leading-[18px] focus-within:border-faint/50">
                <input
                  value={idShown}
                  placeholder={idExample}
                  onChange={(e) => setId(e.target.value)}
                  style={{ width: `${(idShown || idExample).length + 0.5}ch` }}
                  className="min-w-0 bg-transparent text-ink outline-none placeholder:text-faint"
                />
                {!/-oracle$/i.test(idShown) && (
                  <span aria-hidden className="shrink-0 text-hint">
                    -oracle
                  </span>
                )}
              </span>
            </label>
          </div>
          {idNotes}
          <label className="flex flex-col gap-[7px]">
            <span className={label}>{t("Title")}</span>
            <input className={`${box} h-[42px] px-[13px] text-[14.5px] leading-[18px]`} value={form.title} placeholder={t("Fact checker · rain, PM2.5, water levels")} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <div className="flex flex-col gap-[7px]">
            <div className="flex items-center gap-3">
              <span className={label}>{t("Soul")}</span>
              <span className="flex-1" />
              <button type="button" onClick={starter} className="flex items-center gap-[5px] text-[13px] leading-4 text-soft hover:text-ink">
                <span className={LOOK === "claude" ? "text-ginger" : ""}>✦</span> {t("Starter soul")}
              </button>
              {count}
            </div>
            <textarea
              aria-label={t("Soul")}
              className={`${box} min-h-24 resize-y px-[13px] py-3 text-[14.5px] leading-[22px] field-sizing-content`}
              value={form.soul}
              placeholder={t("Who it is, what it does, how it answers, what it must never do.")}
              onChange={(e) => setForm({ ...form, soul: e.target.value })}
            />
            <p className="text-[12.5px] leading-4 text-faint">{soulNote}</p>
          </div>
        </section>
        <section className="flex flex-col gap-3.5">
          <h3 className={group}>{t("How it runs")}</h3>
          <div className="flex flex-wrap gap-3.5">
            <div className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>{t("Model")}</span>
              {modelPicker}
            </div>
            <div className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>{t("Credentials")}</span>
              {tokenPicker}
            </div>
          </div>
          <label className="flex flex-col gap-[7px]">
            <span className={label}>
              {t("Folder")} <span className="font-normal text-faint">{t("· where its sessions start: empty makes a new one, or type to find a repo")}</span>
            </span>
            <FolderInput className={`${box} h-[42px] px-[13px] font-mono text-[13.5px] leading-[18px]`} value={form.cwd} placeholder={defaultFolder} onChange={(v) => setForm({ ...form, cwd: v })} />
          </label>
        </section>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => create(true)}
              disabled={!ready}
              className="flex h-10 items-center gap-2 rounded-[9px] bg-ginger-fill px-[18px] text-[14.5px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-35 disabled:hover:bg-ginger-fill"
            >
              <span className={LOOK === "claude" ? "text-ginger" : ""}>✦</span> {saving ? t("Awakening…") : t("Awaken")}
            </button>
            <button type="button" onClick={() => create(false)} disabled={!ready} className="flex h-10 items-center rounded-[9px] border border-select px-4 text-[14.5px] leading-[18px] hover:bg-raise disabled:opacity-35 disabled:hover:bg-transparent">
              {t("Create quietly")}
            </button>
            <span className="flex-1" />
            <button type="button" onClick={() => history.back()} className="px-1.5 text-[14.5px] leading-[18px] text-mute hover:text-ink">
              {t("Cancel")}
            </button>
          </div>
          {error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>}
          <p className="text-[12.5px] leading-[18px] text-faint">{t("Awaken starts a short first talk: it asks you a few questions, writes its soul and builds its brain. Create quietly only saves it.")}</p>
        </div>
      </div>
    </div>
  );
}
