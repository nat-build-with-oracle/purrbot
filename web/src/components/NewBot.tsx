// New bot: name it, say who it is, pick how it runs. purrbot makes its folder (~/.purrbot-bots/...),
// writes .purrbot/bot.json, and adds it to the current workspace (or to This computer). Then its page opens,
// where the icon can be set and the first session started.
import { useEffect, useMemo, useState } from "react";
import { type AuthOptions, getAuth, getModels, type ModelOption } from "../lib/api";
import { useAwakening } from "../lib/awakening";
import { useIdentities } from "./identity";
import { go } from "../lib/lib";
import { t } from "../lib/i18n";
import { lazy, Suspense } from "react";

const AwakenScene = lazy(() => import("./Awaken").then((m) => ({ default: m.AwakenScene })));
import { useWorkspace } from "./workspace";
import { oracleName, slugOf, SOUL_MAX } from "../newbot/newBotText";
import { SiteNewBot } from "../newbot/SiteNewBot";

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
  const where = ws ? ws.name : t("This computer");
  const taken = Boolean(ws && id && ws.bots.some((b) => b.id === id));
  const fullName = oracleName(form.name);
  const ready = form.name.trim() && id && !taken && form.soul.length <= SOUL_MAX && !saving;
  const modelLabel = useMemo(() => (form.model ? form.model : t("Default model")), [form.model]);

  // The real awakening: Claude Code runs once in the new folder (file edits allowed there) and sets the bot
  // up in the spirit of /awaken --fast. Its tool calls stream into the terminal over the scene.
  // The real awakening, in two turns like /awaken: the bot greets its human and asks what it needs to know
  // (no tools), the human answers in the scene (or lets it decide), then it sets itself up with its tools in its
  // own folder (file edits allowed there), and its ψ/ becomes a brain. The scene follows the progress; the burst
  // waits for the end.
  const create = async (ceremony = false) => {
    setSaving(true);
    setError(null);
    if (ceremony) (setLog([{ kind: "sys", text: t("purrbot: making the bot's folder…") }]), setAwaken({ done: null }));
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
    { value: "", label: t("Default"), note: t("Settings, else Claude Code's own default") },
    ...models.filter((m) => m.value !== "default").map((m) => ({ value: m.value, label: m.value, hint: m.displayName.toLowerCase() === m.value.toLowerCase() ? undefined : m.displayName, note: m.description })),
  ];
  const tokenOptions = [
    { value: "", label: t("Default"), note: t("The folder's .envrc, else Settings") },
    ...(auth?.tokens ?? []).map((tok) => ({ value: tok, label: tok, group: t("maw tokens"), note: t("Read from pass when a session starts") })),
  ];

  // One New bot form in every look (Nat 2026-12-08): one quiet column of fields, then Awaken or Create quietly.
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
}
