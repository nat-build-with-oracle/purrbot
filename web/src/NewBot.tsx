// New bot: name it, say who it is, pick how it runs. purrbot makes its folder (~/.purrbot-bots/...),
// writes .purrbot/bot.json, and adds it to the current workspace (or to This computer). Then its page opens,
// where the icon can be set and the first session started.
import { Cpu, KeyRound, Sparkles } from "lucide-react";
import { FolderInput } from "./chat/FolderInput";
import { useEffect, useMemo, useState } from "react";
import { type AuthOptions, getAuth, getModels, type ModelOption } from "./api";
import { useAwakening } from "./awakening";
import { Cat } from "./cat";
import { useIdentities } from "./identity";
import { go } from "./lib";
import { Picker } from "./ui";
import { lazy, Suspense } from "react";
import { AwakenButton } from "./AwakenButton";

const AwakenScene = lazy(() => import("./Awaken").then((m) => ({ default: m.AwakenScene })));
import { useWorkspace } from "./workspace";
import { NEW_FRAME } from "./look";
import { oracleName, slugOf, SOUL_MAX, starterSoul } from "./newbot/newBotText";
import { SiteNewBot } from "./newbot/SiteNewBot";

const field =
  "mt-1.5 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-[14px] outline-none transition-colors focus:border-[color-mix(in_oklab,var(--ginger-fill)_60%,var(--line))]";

export function NewBotPage() {
  const { ws, id: wsId, reload } = useWorkspace();
  const { refresh } = useIdentities();
  const [form, setForm] = useState({ name: "", id: "", title: "", soul: "", model: "", token: "", cwd: "" });
  const [idTouched, setIdTouched] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [auth, setAuth] = useState<AuthOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const aw = useAwakening();
  const awaken = aw.scene, setAwaken = aw.setScene, log = aw.log, setLog = aw.setLog, awake = aw.awake, progress = aw.progress, ask = aw.ask;

  useEffect(() => {
    getModels("~", "server").then(setModels).catch(() => {});
    getAuth("~").then(setAuth).catch(() => {});
  }, []);

  const id = idTouched ? slugOf(form.id) : slugOf(form.name);
  const folderName = id ? (id.endsWith("-oracle") ? id : `${id}-oracle`) : "<id>-oracle";
  const defaultFolder = `~/.purrbot-bots/${ws?.id ?? "local"}/${folderName}`;
  const where = ws ? ws.name : "This computer";
  const taken = Boolean(ws && id && ws.bots.some((b) => b.id === id));
  const fullName = oracleName(form.name);
  const ready = form.name.trim() && id && !taken && form.soul.length <= SOUL_MAX && !saving;
  const modelLabel = useMemo(() => (form.model ? form.model : "Default model"), [form.model]);

  // The real awakening: Claude Code runs once in the new folder (file edits allowed there) and sets the bot
  // up in the spirit of /awaken --fast. Its tool calls stream into the terminal over the scene.
  // The real awakening, in two turns like /awaken: the bot greets its human and asks what it needs to know
  // (no tools), the human answers in the scene (or lets it decide), then it sets itself up with its tools in its
  // own folder (file edits allowed there), and its ψ/ becomes a brain. The scene follows the progress; the burst
  // waits for the end.
  const create = async (ceremony = false) => {
    setSaving(true);
    setError(null);
    if (ceremony) (setLog([{ kind: "sys", text: "purrbot: making the bot's folder…" }]), setAwaken({ done: null }));
    try {
      const r = await fetch("/api/bots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, name: fullName, id, cwd: form.cwd.trim() || undefined, workspace: wsId }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      reload();
      refresh();
      // a bot on This computer shows up once it has a session, so open its first one; a workspace bot has a page
      const href = body.workspace === "local" ? `/new?cwd=${encodeURIComponent(body.folder)}` : `/wbot/${body.bot.id}`;
      if (!ceremony) return go(href);
      await aw.run(
        { name: fullName, title: form.title.trim() || undefined, soul: form.soul.trim() || undefined, folder: body.folder, workspace: body.workspace, botId: body.bot?.id, model: form.model || undefined, token: form.token || undefined },
        "first",
        href,
      );
    } catch (e) {
      setAwaken(null);
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const scene = awaken && (
    <Suspense fallback={<div className="fixed inset-0 z-[100] bg-[#05040a]" />}>
    <AwakenScene
      name={fullName}
      title={form.title.trim() || undefined}
      folder={folderName}
      canFinish={Boolean(awaken.done)}
      log={log}
      awake={awake}
      progress={progress}
      ask={ask ?? undefined}
      onFinish={() => awaken.done && go(awaken.done.href)}
      onSkip={() => (awaken.done ? go(awaken.done.href) : setAwaken(null))}
    />
    </Suspense>
  );
  const modelOptions = [
    { value: "", label: "Default", note: "Settings, else Claude Code's own default" },
    ...models.filter((m) => m.value !== "default").map((m) => ({ value: m.value, label: m.value, hint: m.displayName.toLowerCase() === m.value.toLowerCase() ? undefined : m.displayName, note: m.description })),
  ];
  const tokenOptions = [
    { value: "", label: "Default", note: "The folder's .envrc, else Settings" },
    ...(auth?.tokens ?? []).map((t) => ({ value: t, label: t, group: "maw tokens", note: "Read from pass when a session starts" })),
  ];

  // The newer looks (Paper "New bot"): the same form and the same calls. The Claude look is one quiet column of
  // fields; Purple puts Who in a card beside How it runs and a still of the awakening it starts.
  if (NEW_FRAME)
    return (
      <SiteNewBot
        form={form}
        setForm={setForm}
        idTouched={idTouched}
        setIdTouched={setIdTouched}
        id={id}
        ws={ws}
        taken={taken}
        where={where}
        fullName={fullName}
        folderName={folderName}
        defaultFolder={defaultFolder}
        ready={Boolean(ready)}
        saving={saving}
        error={error}
        modelLabel={modelLabel}
        create={create}
        scene={scene}
        modelOptions={modelOptions}
        tokenOptions={tokenOptions}
      />
    );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {scene}
      <div className="mx-auto max-w-[680px] px-8 pt-12 pb-16">
        <div className="flex items-center gap-5">
          <Cat folder={folderName} size={72} />
          <div className="min-w-0">
            <h2 className="truncate page-title text-[34px] leading-[1.1] font-bold tracking-[-0.03em]">{fullName || "New bot"}</h2>
            <p className="mt-1 truncate text-[14px] text-soft">
              {form.title.trim() || "Name it, say who it is, pick how it runs."} <span className="text-faint">· adds to {where}</span>
            </p>
          </div>
        </div>

        <section className="mt-10 rounded-3xl border border-line p-6">
          <p className="text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">Who</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-[13px] font-medium">
              Name
              <input autoFocus className={field} value={form.name} placeholder="ฟ้าฝุ่น" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="block text-[13px] font-medium">
              ID <span className="font-normal text-faint">· English, names the folder</span>
              <input
                className={`${field} font-mono text-[13px]`}
                value={idTouched ? form.id : id}
                placeholder="fah-fun"
                onChange={(e) => (setIdTouched(true), setForm({ ...form, id: e.target.value }))}
              />
            </label>
          </div>
          {taken && <p className="mt-2 text-[12.5px] text-danger">{where} already has a bot with id {id}.</p>}
          {!id && form.name.trim() && <p className="mt-2 text-[12.5px] text-faint">The name has no English letters: type an ID, e.g. fah-fun.</p>}
          <label className="mt-4 block text-[13px] font-medium">
            Title
            <input className={field} value={form.title} placeholder="Fact checker · rain, PM2.5, water levels" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="mt-4 block text-[13px] font-medium">
            <span className="flex items-center gap-2">
              Soul
              <button
                type="button"
                onClick={() => setForm({ ...form, soul: starterSoul(fullName, form.title.trim()) })}
                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-normal text-ginger hover:bg-raise"
              >
                <Sparkles size={12} /> Starter soul
              </button>
              <span className={`ml-auto font-normal tabular ${form.soul.length > SOUL_MAX ? "text-danger" : "text-faint"}`}>
                {form.soul.length} / {SOUL_MAX}
              </span>
            </span>
            <textarea
              className={`${field} min-h-[150px] resize-y leading-relaxed`}
              value={form.soul}
              placeholder="Who it is, what it does, how it answers, what it must never do."
              onChange={(e) => setForm({ ...form, soul: e.target.value })}
            />
            <span className="mt-1.5 block text-[12px] font-normal text-faint">
              {ws ? "Added to Claude Code's system prompt on every turn of this bot." : "Written to the bot folder's CLAUDE.md, which Claude Code reads there."}
            </span>
          </label>
        </section>

        <section className="mt-6 rounded-3xl border border-line p-6">
          <p className="text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">How it runs</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <div className="rounded-xl border border-line px-1.5 py-1">
              <Picker
                up={false}
                ariaLabel="Model"
                icon={<Cpu size={13} />}
                width={320}
                value={form.model}
                onChange={(v) => setForm({ ...form, model: v })}
                label={modelLabel}
                options={modelOptions}
              />
            </div>
            <div className="rounded-xl border border-line px-1.5 py-1">
              <Picker
                up={false}
                ariaLabel="Credentials"
                icon={<KeyRound size={13} />}
                width={280}
                value={form.token}
                onChange={(v) => setForm({ ...form, token: v })}
                label={form.token ? `maw token ${form.token}` : "Default credentials"}
                options={tokenOptions}
              />
            </div>
          </div>
          <label className="mt-4 block text-[13px] font-medium">
            Folder <span className="font-normal text-faint">· where its sessions start: empty makes a new one, or type to find a repo</span>
            <FolderInput className={`${field} font-mono text-[13px]`} value={form.cwd} placeholder={defaultFolder} onChange={(v) => setForm({ ...form, cwd: v })} />
          </label>
        </section>

        <div className="mt-8 flex items-center gap-3">
          <AwakenButton disabled={!ready} onClick={() => create(true)} label={saving ? "Awakening…" : "Awaken"} />
          <button
            type="button"
            onClick={() => create(false)}
            disabled={!ready}
            className="rounded-full px-4 py-2.5 text-[14px] text-soft hover:bg-side disabled:text-faint"
          >
            Create quietly
          </button>
          <button type="button" onClick={() => history.back()} className="ml-auto rounded-full px-4 py-2.5 text-[14px] text-faint hover:bg-side">
            Cancel
          </button>
          {error && <span className="text-[13px] text-danger">{error}</span>}
        </div>
      </div>
    </div>
  );
}
