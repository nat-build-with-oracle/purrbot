// New bot in the newer looks (Paper "New bot"): the Claude look's one column, Purple's cards. NewBotPage owns the
// form, its state and the calls, and hands them in.
import { Cpu, KeyRound, Sparkle } from "lucide-react";
import { FolderInput } from "../chat/FolderInput";
import type { Workspace } from "../api";
import { Cat } from "../cat";
import { Picker, type PickOption } from "../ui";
import { LOOK } from "../look";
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
  const setId = (v: string) => (setIdTouched(true), setForm({ ...form, id: v }));
  const starter = () => setForm({ ...form, soul: starterSoul(fullName, form.title.trim()) });
  const soulNote = ws ? "Added to Claude Code's system prompt on every turn of this bot." : "Written to the bot folder's CLAUDE.md, which Claude Code reads there.";
  const count = (
    <span className={`text-[12.5px] leading-4 tabular ${form.soul.length > SOUL_MAX ? "text-danger" : "text-faint"}`}>
      {form.soul.length} / {SOUL_MAX}
    </span>
  );
  const idNotes = (
    <>
      {taken && <p className="text-[12.5px] leading-4 text-danger">{where} already has a bot with id {id}.</p>}
      {!id && form.name.trim() && <p className="text-[12.5px] leading-4 text-faint">The name has no English letters: type an ID, e.g. fah-fun.</p>}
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
      ariaLabel="Model"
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
      ariaLabel="Credentials"
      icon={P ? <KeyRound size={14} className="text-soft" /> : undefined}
      width={280}
      value={form.token}
      onChange={(v) => setForm({ ...form, token: v })}
      label={form.token ? `maw token ${form.token}` : "Default credentials"}
      options={tokenOptions}
      className="w-full"
      buttonClass={pickerButton}
    />
  );
  const sub = form.title.trim() || "Name it, say who it is, pick how it runs.";
  if (P) {
    const tail = fullName.match(/^(.*?)(oracle)$/i);
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        {scene}
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-md:px-6">
          <div className="flex items-center gap-[22px]">
            <Cat folder={folderName} size={84} />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <h2 className="page-title truncate text-[44px] leading-12">
                {tail ? (
                  <>
                    {tail[1]}
                    <span className="text-ginger">{tail[2]}</span>
                  </>
                ) : (
                  "New bot"
                )}
              </h2>
              <p className="truncate text-[16px] leading-[22px] font-medium text-soft">
                {sub} <span className="text-faint">· adds to {where}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-stretch gap-4">
            <section className="flex min-w-[320px] flex-1 basis-0 flex-col gap-3.5 rounded-[20px] border border-line bg-card px-[22px] py-5">
              <h3 className={group}>Who</h3>
              <div className="flex flex-wrap gap-3.5">
                <label className="flex min-w-[160px] flex-1 basis-0 flex-col gap-1.5">
                  <span className={label}>Name</span>
                  <input autoFocus className={`${box} h-[42px] px-3.5 text-[14px] leading-[18px]`} value={form.name} placeholder="ฟ้าฝุ่น" onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label className="flex min-w-[160px] flex-1 basis-0 flex-col gap-1.5">
                  <span className={label}>
                    ID <span className="font-normal text-soft">· English, names the folder</span>
                  </span>
                  <input className={`${box} h-[42px] px-3.5 font-mono text-[13px] leading-[17px]`} value={idShown} placeholder="fah-fun" onChange={(e) => setId(e.target.value)} />
                </label>
              </div>
              {idNotes}
              <label className="flex flex-col gap-1.5">
                <span className={label}>Title</span>
                <input className={`${box} h-[42px] px-3.5 text-[14px] leading-[18px]`} value={form.title} placeholder="Fact checker · rain, PM2.5, water levels" onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </label>
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span className={label}>Soul</span>
                  <button type="button" onClick={starter} className="flex items-center gap-[5px] rounded-full bg-select px-[9px] py-0.5 text-[12px] leading-4 font-semibold text-ginger hover:bg-ginger/15">
                    <Sparkle size={11} fill="currentColor" strokeWidth={0} /> Starter soul
                  </button>
                  <span className="flex-1" />
                  {count}
                </div>
                <textarea
                  aria-label="Soul"
                  className={`${box} min-h-[120px] flex-1 resize-y px-3.5 py-3 text-[14px] leading-[22px]`}
                  value={form.soul}
                  placeholder="Who it is, what it does, how it answers, what it must never do."
                  onChange={(e) => setForm({ ...form, soul: e.target.value })}
                />
                <p className="text-[12px] leading-4 text-soft">{soulNote}</p>
              </div>
            </section>
            <div className="flex w-[330px] max-w-full shrink-0 flex-col gap-4 max-lg:w-full">
              <section className="flex flex-col gap-3 rounded-[20px] border border-line bg-card px-[22px] py-5">
                <h3 className={group}>How it runs</h3>
                {modelPicker}
                {tokenPicker}
                <label className="flex flex-col gap-1.5 pt-0.5" title="Where its sessions start">
                  <span className={label}>
                    Folder <span className="font-normal text-soft">· empty makes a new one, or type to find a repo</span>
                  </span>
                  <FolderInput className={`${box} h-10 px-3 font-mono text-[11.5px] leading-[15px]`} value={form.cwd} placeholder={defaultFolder} onChange={(v) => setForm({ ...form, cwd: v })} />
                </label>
              </section>
              {/* a still of the awakening Awaken plays, with this bot's own cat and name (decoration only) */}
              <div
                aria-hidden
                className="relative flex min-h-[170px] flex-1 flex-col items-center gap-1.5 overflow-hidden rounded-[20px] bg-[#05040a] bg-[radial-gradient(ellipse_70%_60%_at_50%_38%,#f6b25a52_0%,#05040a00_70%)] px-[18px] pt-[22px] pb-3.5"
              >
                <span className="absolute top-[58px] left-1/2 h-7 w-[140px] -translate-x-1/2 rounded-[50%] border-[1.5px] border-[#ffcf4a8c]" />
                <span className="absolute top-0 left-1/2 h-[30px] w-5 -translate-x-1/2 bg-[linear-gradient(180deg,#fff6dc00,#fff6dc59)]" />
                <span className="relative">
                  <Cat folder={folderName} size={50} />
                </span>
                <span className="relative pt-4 text-[10.5px] leading-[14px] font-bold tracking-[0.4em] text-[#ffcf4a]">AWAKENING…</span>
                <span className="relative max-w-full truncate text-[21px] leading-[26px] font-bold text-[#fff6dc]">{fullName || "New bot"}</span>
                <span className="relative mt-auto flex w-full items-center justify-between gap-2 pt-2">
                  <span className="truncate font-mono text-[10.5px] leading-[14px] text-white/60">› purrbot: making the bot's folder…</span>
                  <span className="shrink-0 rounded-full border border-white/20 px-2.5 py-[3px] text-[11px] leading-[14px] text-white/70">Esc to skip</span>
                </span>
              </div>
              <p className="px-1 text-[12px] leading-[17px] text-soft">Awaken plays this full screen while Claude Code sets the bot up in its folder.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => create(true)}
              disabled={!ready}
              className="flex items-center gap-2 rounded-[28px] bg-[#d7f36a] px-6 py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50 disabled:hover:bg-[#d7f36a]"
            >
              <Sparkle size={16} fill="currentColor" strokeWidth={0} /> {saving ? "Awakening…" : "Awaken"}
            </button>
            <button type="button" onClick={() => create(false)} disabled={!ready} className="rounded-[28px] px-[18px] py-3.5 text-[15px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 disabled:hover:bg-transparent">
              Create quietly
            </button>
            <span className="flex-1" />
            <button type="button" onClick={() => history.back()} className="rounded-[28px] px-[18px] py-3.5 text-[15px] leading-[18px] font-medium text-soft hover:bg-select">
              Cancel
            </button>
          </div>
          {error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {scene}
      <div className="mx-auto flex max-w-[708px] flex-col gap-[26px] px-6 pt-10 pb-16">
        <div className="flex items-center gap-[18px]">
          <Cat folder={folderName} size={54} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 className="page-title truncate text-[32px] leading-[38px]">{fullName || "New bot"}</h2>
            <p className="truncate text-[14px] leading-[18px] text-mute">
              {sub} · adds to {where}
            </p>
          </div>
        </div>
        <section className="flex flex-col gap-3.5">
          <h3 className={group}>Who</h3>
          <div className="flex flex-wrap gap-3.5">
            <label className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>Name</span>
              <input autoFocus className={`${box} h-[42px] px-[13px] text-[14.5px] leading-[18px]`} value={form.name} placeholder="ฟ้าฝุ่น" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>
                ID <span className="font-normal text-faint">· English, names the folder</span>
              </span>
              {/* the folder's "-oracle" follows what is typed, greyed, unless the ID already ends with it */}
              <span className="flex h-[42px] cursor-text items-center rounded-[10px] border border-select bg-field px-[13px] font-mono text-[13.5px] leading-[18px] focus-within:border-faint/50">
                <input
                  value={idShown}
                  placeholder="fah-fun"
                  onChange={(e) => setId(e.target.value)}
                  style={{ width: `${(idShown || "fah-fun").length + 0.5}ch` }}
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
            <span className={label}>Title</span>
            <input className={`${box} h-[42px] px-[13px] text-[14.5px] leading-[18px]`} value={form.title} placeholder="Fact checker · rain, PM2.5, water levels" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <div className="flex flex-col gap-[7px]">
            <div className="flex items-center gap-3">
              <span className={label}>Soul</span>
              <span className="flex-1" />
              <button type="button" onClick={starter} className="flex items-center gap-[5px] text-[13px] leading-4 text-soft hover:text-ink">
                <span className={LOOK === "claude" ? "text-ginger" : ""}>✦</span> Starter soul
              </button>
              {count}
            </div>
            <textarea
              aria-label="Soul"
              className={`${box} min-h-24 resize-y px-[13px] py-3 text-[14.5px] leading-[22px] field-sizing-content`}
              value={form.soul}
              placeholder="Who it is, what it does, how it answers, what it must never do."
              onChange={(e) => setForm({ ...form, soul: e.target.value })}
            />
            <p className="text-[12.5px] leading-4 text-faint">{soulNote}</p>
          </div>
        </section>
        <section className="flex flex-col gap-3.5">
          <h3 className={group}>How it runs</h3>
          <div className="flex flex-wrap gap-3.5">
            <div className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>Model</span>
              {modelPicker}
            </div>
            <div className="flex min-w-[200px] flex-1 basis-0 flex-col gap-[7px]">
              <span className={label}>Credentials</span>
              {tokenPicker}
            </div>
          </div>
          <label className="flex flex-col gap-[7px]">
            <span className={label}>
              Folder <span className="font-normal text-faint">· where its sessions start: empty makes a new one, or type to find a repo</span>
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
              <span className={LOOK === "claude" ? "text-ginger" : ""}>✦</span> {saving ? "Awakening…" : "Awaken"}
            </button>
            <button type="button" onClick={() => create(false)} disabled={!ready} className="flex h-10 items-center rounded-[9px] border border-select px-4 text-[14.5px] leading-[18px] hover:bg-raise disabled:opacity-35 disabled:hover:bg-transparent">
              Create quietly
            </button>
            <span className="flex-1" />
            <button type="button" onClick={() => history.back()} className="px-1.5 text-[14.5px] leading-[18px] text-mute hover:text-ink">
              Cancel
            </button>
          </div>
          {error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>}
          <p className="text-[12.5px] leading-[18px] text-faint">Awaken starts a short first talk: it asks you a few questions, writes its soul and builds its brain. Create quietly only saves it.</p>
        </div>
      </div>
    </div>
  );
}
