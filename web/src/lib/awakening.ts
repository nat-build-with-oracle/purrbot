// The real awakening, reusable: a first awakening (New bot) or awakening again (bot pages). Two turns on one
// session, like /awaken: the bot talks first and asks its human, then works with its tools in its own folder;
// then its brain is built. The scene (AwakenScene) follows the progress and bursts when everything is done.
import { useState } from "react";
import { answerApproval, buildBrain, runTurn, type TurnEvent } from "./api";
import type { AwakenLine } from "../components/Awaken";
import { toolSummary } from "./transcript";
import { t } from "./i18n";

export type AwakenBot = { name: string; title?: string; soul?: string; folder: string; workspace?: string; botId?: string; model?: string; token?: string };

export function useAwakening() {
  const [scene, setScene] = useState<{ done: null | { href: string } } | null>(null);
  const [log, setLog] = useState<AwakenLine[]>([]);
  const [awake, setAwake] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ask, setAsk] = useState<{ text: string; choices?: string[]; onAnswer: (a: string | null) => void } | null>(null);

  // opts (Awaken all): lang = already chosen once for every bot (no language panel); auto = the bot decides its own
  // answers, so N bots can run at the same time without N question panels waiting on one human
  const run = async (b: AwakenBot, mode: "first" | "again", fallback: string, opts: { lang?: string | null; auto?: boolean } = {}) => {
    const push = (l: AwakenLine) => setLog((x) => [...x.slice(-80), l]);
    const say = (l: AwakenLine) => setLog((x) => (x.length && x[x.length - 1].kind === l.kind && (l.kind === "think" || l.kind === "say") ? [...x.slice(0, -1), l] : [...x.slice(-80), l]));
    setLog([{ kind: "sys", text: mode === "first" ? t("bot folder ready: @folder", { "@folder": b.folder }) : t("awakening @name again in @folder", { "@name": b.name, "@folder": b.folder }) }]);
    setAwake(false);
    setAsk(null);
    setProgress(0.05);
    setScene({ done: null });
    let session: string | null = null, thinking = "", words = "", results = 0, writes = 0;
    const started = Date.now();
    const onEvent = (phaseFrom: number, phaseTo: number, expect: number) => (e: TurnEvent) => {
      const step = () => setProgress(phaseFrom + (phaseTo - phaseFrom) * Math.min(1, results / expect));
      if (e.type === "init") (session = e.sessionId), push({ kind: "sys", text: `claude ${e.claudeCode ?? ""} · ${e.model ?? t("default model")} · ${t("session @id", { "@id": e.sessionId.slice(0, 8) })}` });
      else if (e.type === "thinking_delta") (thinking += e.text), say({ kind: "think", text: thinking.trim().split("\n").filter(Boolean).pop()?.slice(0, 160) ?? "" });
      else if (e.type === "delta") (words += e.text), say({ kind: "say", text: words.trim().slice(-220) });
      else if (e.type === "assistant") {
        thinking = "";
        for (const bl of e.blocks) if (bl.type === "tool_use" && "name" in bl && /^(Write|Edit|MultiEdit|NotebookEdit|Bash)$/.test(bl.name ?? "")) writes++;
        for (const bl of e.blocks) if (bl.type === "tool_use" && "name" in bl) push({ kind: "cmd", text: `${bl.name} ${toolSummary(bl.name ?? "", "input" in bl ? bl.input : undefined)}` });
      } else if (e.type === "user") {
        for (const bl of e.blocks)
          if (bl.type === "tool_result" && "text" in bl) {
            results++;
            push({ kind: bl.isError ? "err" : "ok", text: ((bl.text ?? "").split("\n").find((x) => x.trim()) ?? t("(no output)")).replace(/\s*\(file state is current[^)]*\)/, "").slice(0, 110) });
          }
        words = "";
        step();
      } else if (e.type === "result") push({ kind: e.subtype === "success" ? "sys" : "err", text: `${e.subtype} · ${t("@n turns", { "@n": e.turns })} · ${Math.round((Date.now() - started) / 1000)} s${e.denied?.length ? ` · ${t("denied: @tools", { "@tools": e.denied.join(", ") })}` : ""}` });
      else if (e.type === "error") push({ kind: "err", text: e.message });
      // a tool that needs permission (a folder set to Ask me): the card shows in the scene, or the awakening
      // would wait forever on a card nobody can see
      else if (e.type === "approval") {
        const ap = e as unknown as { id: string; tool: string; input?: unknown };
        push({ kind: "sys", text: t("asks permission: @tool", { "@tool": ap.tool }) });
        setAsk({
          text: t("@name wants to run @tool: @what", { "@name": b.name, "@tool": ap.tool, "@what": toolSummary(ap.tool, ap.input).slice(0, 220) }),
          choices: [t("Allow"), t("Always allow"), t("Deny")],
          onAnswer: (a) => {
            setAsk(null);
            void answerApproval(ap.id, a === t("Allow") || a === t("Always allow"), a === t("Always allow")).catch(() => {});
          },
        });
      } else if (e.type === "approval_done") setAsk(null);
    };
    const base = { origin: "human" as const, via: "awaken", cwd: b.folder, model: b.model || undefined, auth: b.token ? `token:${b.token}` : undefined, permissionMode: "acceptEdits" as const, ...(b.workspace && b.workspace !== "local" && b.botId ? { workspace: b.workspace, bot: b.botId } : {}) };
    const who = [b.title ? `Your title: ${b.title}.` : "", b.soul ? `Your soul (who you are):\n${b.soul}` : ""].filter(Boolean).join("\n");
    const date = new Date().toISOString().slice(0, 10);
    const stamp = new Date().toTimeString().slice(0, 5).replace(":", "");

    // 0 · which language: a quick select before the first word, so the greeting is already in it
    const LANGS = ["ไทย", "English", "日本語", "中文"];
    const last = localStorage.getItem("purrbot-awaken-lang");
    const langs = last && LANGS.includes(last) ? [last, ...LANGS.filter((l) => l !== last)] : LANGS;
    const lang =
      opts.lang !== undefined
        ? opts.lang
        : await new Promise<string | null>((resolve) =>
            setAsk({ text: mode === "first" ? t("@name is about to wake up. Which language do you two talk in?", { "@name": b.name }) : t("@name is waking up again. Which language?", { "@name": b.name }), choices: langs, onAnswer: resolve }),
          );
    setAsk(null);
    if (lang) localStorage.setItem("purrbot-awaken-lang", lang);
    push({ kind: "sys", text: t("language: @lang", { "@lang": lang ?? t("the bot decides") }) });
    const speak = lang ? `Speak ${lang} with your human, from your first word (code, paths and names stay as they are).` : "Speak your human's language (the one they write to you in; your notes show it), not the language of this instruction.";

    // 1 · the bot talks first
    const greet =
      mode === "first"
        ? [
            `You are ${b.name}, an Oracle that purrbot created a moment ago in this folder. This is your awakening, and your human is watching it happen.`,
            who,
            "",
            "Before you set yourself up, talk to your human: greet them in one line, then ask up to 3 short numbered questions whose answers you need to become useful (for example who they are, what they want from you first, how they like their answers). " + speak + " Do not use any tools in this message, and stop after the questions.",
          ]
        : [
            `You are ${b.name}. You are being awakened again, and your human is watching.`,
            who,
            "",
            "First read who you are now: CLAUDE.md, ψ/memory/resonance/ (soul.md and the newest awaken_* record, if any) and the newest few notes in ψ/memory/learnings/. Read only; change nothing yet.",
            "Then greet your human in one line, say in one line who you are today, and ask up to 3 short numbered questions about what has changed since your last awakening (new work, new people, new rules, what they want you to do differently). " + speak + " Stop after the questions.",
          ];
    let question = "";
    try {
      words = "";
      await runTurn({ ...base, prompt: greet.filter(Boolean).join("\n") }, onEvent(0.05, 0.25, mode === "first" ? 1 : 3), new AbortController().signal);
      question = words.trim();
    } catch (e) {
      push({ kind: "err", text: (e as Error).message });
    }
    setProgress(0.25);

    // 2 · the human answers (or lets it decide)
    const answer = question && !opts.auto ? await new Promise<string | null>((resolve) => setAsk({ text: question, onAnswer: resolve })) : null;
    setAsk(null);
    push({ kind: "sys", text: answer ? t("you: @answer", { "@answer": answer.replace(/\s+/g, " ").slice(0, 160) }) : t("you: decide yourself") });

    // 3 · it works with its tools, in this folder only
    const setup =
      mode === "first"
        ? [
            answer ? `My answers:\n${answer}` : "Decide the answers yourself, with sensible defaults for a new team member.",
            "",
            "Now set yourself up, using your tools, in this folder only (no network, no git push, no gh, nothing outside this folder). If my answers ask you to ask again, or you truly need more, reply with only the questions and no tools:",
            "1. Look at what is here (list the folder, read CLAUDE.md and .purrbot/bot.json if present).",
            "2. Create your brain: ψ/memory/resonance, ψ/memory/learnings, ψ/inbox, ψ/outbox, ψ/writing.",
            `3. Write ψ/memory/resonance/soul.md in your own words, using my answers, with a "## " heading for each part: who I am, what I am for, how I answer, what I never do, who I work with.`,
            `4. Write ψ/outbox/awaken_${date}.md: a short birth note (your name, your purpose, one line to your team). Never include secrets.`,
            "5. If CLAUDE.md is missing, write one: your name, purpose, and the rule that you are an AI and never pretend to be human.",
            `Then introduce yourself in two short lines, in your human's language, and sign "— ${b.name} (AI)".`,
          ]
        : [
            answer ? `My answers:\n${answer}` : "Decide yourself what has changed, from your recent notes and sessions.",
            "",
            "Now grow, using your tools, in this folder only (no network, no git push, no gh, nothing outside this folder). If my answers ask you to ask again, or you truly need more, reply with only the questions and no tools. Nothing is deleted: add, never rewrite what is there.",
            `1. Append to ψ/memory/resonance/soul.md a section "## Growth ${date}": what changed and what you will do differently, in your own words, using my answers. Create the file if it is missing.`,
            `2. Write ψ/memory/resonance/awaken_${date}_again-${stamp}.md: a growth record (frontmatter mode: again, date, name), then what you were, what changed, what you are now.`,
            `3. Write ψ/memory/learnings/${date}_reawaken.md with one transferable lesson from this awakening.`,
            "4. If CLAUDE.md lacks something my answers made important, append it under a dated heading.",
            `Then say in two short lines who you are now, in your human's language, and sign "— ${b.name} (AI)".`,
          ];
    // a conversation, not one question: while the bot ends a turn with questions and has written nothing,
    // the question panel opens again (Nat 2026-11-28: "it can only shown once?"), up to 3 more rounds
    let prompt = setup.join("\n");
    for (let round = 0; ; round++) {
      results = 0;
      writes = 0;
      words = "";
      try {
        await runTurn({ ...base, prompt, sessionId: session }, onEvent(0.28, 0.85, mode === "first" ? 6 : 4), new AbortController().signal);
      } catch (e) {
        push({ kind: "err", text: (e as Error).message });
        break;
      }
      const said = words.trim();
      if (round >= 3 || writes > 0 || !/[?？]/.test(said.slice(-600))) break;
      setProgress(0.27);
      const more = opts.auto ? null : await new Promise<string | null>((resolve) => setAsk({ text: said, onAnswer: resolve }));
      setAsk(null);
      push({ kind: "sys", text: more ? t("you: @answer", { "@answer": more.replace(/\s+/g, " ").slice(0, 160) }) : t("you: decide yourself") });
      prompt = [more ? `My answers:\n${more}` : "Decide the rest yourself.", "", "Now do the steps from before, with your tools, in this folder only. If you truly still need something, ask it in one short message without tools."].join("\n");
    }
    setProgress(0.88);

    // 4 · the brain is (re)built from its notes: recalled before every chat turn
    push({ kind: "cmd", text: `maw brain build  (${b.name})` });
    try {
      const r = await buildBrain({ cwd: b.folder, name: b.name, title: b.title, model: b.model, workspace: b.workspace !== "local" ? b.workspace : undefined });
      for (const l of r.log) push({ kind: "ok", text: l.slice(0, 110) });
      push({ kind: "sys", text: t("brain: @n notes · built in @s s · recall on", { "@n": r.points ?? 0, "@s": r.seconds ?? "?" }) });
    } catch (e) {
      push({ kind: "err", text: t("brain: @error", { "@error": (e as Error).message }) });
    }
    setProgress(1);
    setAwake(true);
    setScene({ done: { href: session ? `/s/${session}` : fallback } });
  };

  return { scene, setScene, log, setLog, awake, progress, ask, run };
}
