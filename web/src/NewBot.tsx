// New bot: name it, say who it is, pick how it runs. purrbot makes its folder (~/.purrbot-bots/...),
// writes .purrbot/bot.json, and adds it to the current workspace (or to This computer). Then its page opens,
// where the icon can be set and the first session started.
import { Cpu, KeyRound, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type AuthOptions, buildBrain, getAuth, getModels, type ModelOption, runTurn, type TurnEvent } from "./api";
import { toolSummary } from "./transcript";
import type { AwakenLine } from "./Awaken";
import { Cat } from "./cat";
import { useIdentities } from "./identity";
import { go } from "./lib";
import { Picker } from "./ui";
import { lazy, Suspense } from "react";
import { AwakenButton } from "./AwakenButton";

const AwakenScene = lazy(() => import("./Awaken").then((m) => ({ default: m.AwakenScene })));
import { useWorkspace } from "./workspace";

const SOUL_MAX = 2000;
const field =
  "mt-1.5 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-[14px] outline-none transition-colors focus:border-[color-mix(in_oklab,var(--ginger-fill)_60%,var(--line))]";
const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

// Every bot is an Oracle: its name ends with "Oracle" (Nat 2026-11-28, same rule as /awaken).
const oracleName = (n: string) => (n.trim() ? (/\boracle$/i.test(n.trim()) ? n.trim() : `${n.trim()} Oracle`) : "");

function starterSoul(name: string, title: string) {
  const n = name || "this bot";
  return `You are ${n}${title ? `, ${title}` : ""}. Answer in the language you are asked in, short and concrete. Say first in one line what you will do for long work, then do it. Never invent numbers or sources. Sign every answer "— ${n} (AI)".`;
}

export function NewBotPage() {
  const { ws, id: wsId, reload } = useWorkspace();
  const { refresh } = useIdentities();
  const [form, setForm] = useState({ name: "", id: "", title: "", soul: "", model: "", token: "", cwd: "" });
  const [idTouched, setIdTouched] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [auth, setAuth] = useState<AuthOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [awaken, setAwaken] = useState<{ done: null | { href: string } } | null>(null);
  const [log, setLog] = useState<AwakenLine[]>([]);
  const [awake, setAwake] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ask, setAsk] = useState<{ text: string; onAnswer: (a: string | null) => void } | null>(null);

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
  const awakenRun = async (made: { bot: { id: string; name: string }; workspace: string; folder: string }, fallback: string) => {
    const push = (l: AwakenLine) => setLog((x) => [...x.slice(-80), l]);
    const say = (l: AwakenLine) => setLog((x) => (x.length && x[x.length - 1].kind === l.kind && (l.kind === "think" || l.kind === "say") ? [...x.slice(0, -1), l] : [...x.slice(-80), l]));
    setLog([{ kind: "sys", text: `bot folder ready: ${made.folder}` }]);
    setAwake(false);
    setAsk(null);
    setProgress(0.05);
    setAwaken({ done: null });
    let session: string | null = null, thinking = "", words = "", results = 0;
    const started = Date.now();
    const onEvent = (phaseFrom: number, phaseTo: number, expect: number) => (e: TurnEvent) => {
      const step = () => setProgress(phaseFrom + (phaseTo - phaseFrom) * Math.min(1, results / expect));
      if (e.type === "init") (session = e.sessionId), push({ kind: "sys", text: `claude ${e.claudeCode ?? ""} · ${e.model ?? "default model"} · session ${e.sessionId.slice(0, 8)}` });
      else if (e.type === "thinking_delta") (thinking += e.text), say({ kind: "think", text: thinking.trim().split("\n").filter(Boolean).pop()?.slice(0, 160) ?? "" });
      else if (e.type === "delta") (words += e.text), say({ kind: "say", text: words.trim().slice(-220) });
      else if (e.type === "assistant") {
        thinking = "";
        for (const b of e.blocks) if (b.type === "tool_use" && "name" in b) push({ kind: "cmd", text: `${b.name} ${toolSummary(b.name ?? "", "input" in b ? b.input : undefined)}` });
      } else if (e.type === "user") {
        for (const b of e.blocks)
          if (b.type === "tool_result" && "text" in b) {
            results++;
            push({ kind: b.isError ? "err" : "ok", text: ((b.text ?? "").split("\n").find((x) => x.trim()) ?? "(no output)").replace(/\s*\(file state is current[^)]*\)/, "").slice(0, 110) });
          }
        words = "";
        step();
      } else if (e.type === "result") push({ kind: e.subtype === "success" ? "sys" : "err", text: `${e.subtype} · ${e.turns} turns · ${Math.round((Date.now() - started) / 1000)} s${e.denied?.length ? ` · denied: ${e.denied.join(", ")}` : ""}` });
      else if (e.type === "error") push({ kind: "err", text: e.message });
    };
    const base = { cwd: made.folder, model: form.model || undefined, auth: form.token ? `token:${form.token}` : undefined, permissionMode: "acceptEdits" as const, ...(made.workspace !== "local" ? { workspace: made.workspace, bot: made.bot.id } : {}) };
    const who = [form.title.trim() ? `Your title: ${form.title.trim()}.` : "", form.soul.trim() ? `Your soul (who you are):\n${form.soul.trim()}` : ""].filter(Boolean).join("\n");

    // 1 · the bot talks first
    const greet = [
      `You are ${fullName}, an Oracle that purrbot created a moment ago in this folder. This is your awakening, and your human is watching it happen.`,
      who,
      "",
      "Before you set yourself up, talk to your human: greet them in one line, then ask up to 3 short numbered questions whose answers you need to become useful (for example who they are, what they want from you first, how they like their answers). Use the language of your soul. Do not use any tools in this message, and stop after the questions.",
    ].filter(Boolean).join("\n");
    let question = "";
    try {
      words = "";
      await runTurn({ ...base, prompt: greet }, onEvent(0.05, 0.25, 1), new AbortController().signal);
      question = words.trim();
    } catch (e) {
      push({ kind: "err", text: (e as Error).message });
    }
    setProgress(0.25);

    // 2 · the human answers (or lets it decide)
    const answer = question
      ? await new Promise<string | null>((resolve) => setAsk({ text: question, onAnswer: resolve }))
      : null;
    setAsk(null);
    push({ kind: "sys", text: answer ? `you: ${answer.replace(/\s+/g, " ").slice(0, 160)}` : "you: decide yourself" });

    // 3 · it sets itself up, using the answers
    const date = new Date().toISOString().slice(0, 10);
    const setup = [
      answer ? `My answers:\n${answer}` : "Decide the answers yourself, with sensible defaults for a new team member.",
      "",
      "Now set yourself up, using your tools, in this folder only (no network, no git push, no gh, nothing outside this folder, no more questions):",
      "1. Look at what is here (list the folder, read CLAUDE.md and .purrbot/bot.json if present).",
      "2. Create your brain: ψ/memory/resonance, ψ/memory/learnings, ψ/inbox, ψ/outbox, ψ/writing.",
      `3. Write ψ/memory/resonance/soul.md in your own words, using my answers, with a "## " heading for each part: who I am, what I am for, how I answer, what I never do, who I work with.`,
      `4. Write ψ/outbox/awaken_${date}.md: a short birth note (your name, your purpose, one line to your team). Never include secrets.`,
      "5. If CLAUDE.md is missing, write one: your name, purpose, and the rule that you are an AI and never pretend to be human.",
      `Then introduce yourself in two short lines, in the language of your soul, and sign "— ${fullName} (AI)".`,
    ].join("\n");
    results = 0;
    try {
      words = "";
      await runTurn({ ...base, prompt: setup, sessionId: session }, onEvent(0.28, 0.85, 6), new AbortController().signal);
    } catch (e) {
      push({ kind: "err", text: (e as Error).message });
    }
    setProgress(0.88);

    // 4 · born with a brain: its fresh ψ/ notes become searchable by meaning, recalled before every chat turn
    push({ kind: "cmd", text: `maw brain init --name="${fullName}" --input=ψ && maw brain build` });
    try {
      const b = await buildBrain({ cwd: made.folder, name: fullName, title: form.title.trim() || undefined, model: form.model || undefined, workspace: made.workspace !== "local" ? made.workspace : undefined });
      for (const l of b.log) push({ kind: "ok", text: l.slice(0, 110) });
      push({ kind: "sys", text: `brain: ${b.points ?? 0} notes · built in ${b.seconds ?? "?"} s · recall on` });
    } catch (e) {
      push({ kind: "err", text: `brain: ${(e as Error).message}` });
    }
    setProgress(1);
    setAwake(true);
    setAwaken({ done: { href: session ? `/s/${session}` : fallback } });
  };

  const create = async (ceremony = false) => {
    setSaving(true);
    setError(null);
    if (ceremony) (setLog([{ kind: "sys", text: "purrbot: making the bot's folder…" }]), setAwake(false), setAwaken({ done: null }));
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
      await awakenRun(body, href);
    } catch (e) {
      setAwaken(null);
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {awaken && (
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
      )}
      <div className="mx-auto max-w-[680px] px-8 pt-12 pb-16">
        <div className="flex items-center gap-5">
          <Cat folder={folderName} size={72} />
          <div className="min-w-0">
            <h2 className="truncate text-[34px] leading-[1.1] font-bold tracking-[-0.03em]">{fullName || "New bot"}</h2>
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
                options={[
                  { value: "", label: "Default", note: "Settings, else Claude Code's own default" },
                  ...models.filter((m) => m.value !== "default").map((m) => ({ value: m.value, label: m.value, hint: m.displayName.toLowerCase() === m.value.toLowerCase() ? undefined : m.displayName, note: m.description })),
                ]}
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
                options={[
                  { value: "", label: "Default", note: "The folder's .envrc, else Settings" },
                  ...(auth?.tokens ?? []).map((t) => ({ value: t, label: t, group: "maw tokens", note: "Read from pass when a session starts" })),
                ]}
              />
            </div>
          </div>
          <label className="mt-4 block text-[13px] font-medium">
            Folder <span className="font-normal text-faint">· where its sessions start; made if missing</span>
            <input className={`${field} font-mono text-[13px]`} value={form.cwd} placeholder={defaultFolder} onChange={(e) => setForm({ ...form, cwd: e.target.value })} />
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
