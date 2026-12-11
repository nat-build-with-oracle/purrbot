// The awaken route: one bot's awakening replayed (AwakenPreview), or every bot of the workspace at once (AwakenAll).
import { lazy, useEffect, useRef, useState } from "react";
import { type WsBot } from "../lib/api";
import { t } from "../lib/i18n";
import { botKeyOf } from "../lib/bots";
import { type Route } from "../lib/lib";
import { useIdentities, useIdentity } from "../components/identity";
import type { AwakenLine } from "../components/Awaken";
import { type AwakenBot, useAwakening } from "../lib/awakening";
const AwakenScene = lazy(() =>
  import("../components/Awaken").then((m) => {
    if (location.hash.includes("rec=1")) (window as unknown as { __awakenWav: typeof m.scoreWav }).__awakenWav = m.scoreWav;
    return { default: m.AwakenScene };
  }),
);

// One bot's real awakening inside "Awaken all": runs as soon as it mounts and reports up; draws nothing itself.
type RunState = { log: AwakenLine[]; progress: number; awake: boolean; ask: ReturnType<typeof useAwakening>["ask"] };
function AwakenRunner({ bot, lang, onState }: { bot: AwakenBot; lang: string | null; onState: (s: RunState) => void }) {
  const aw = useAwakening();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void aw.run(bot, "again", "/", { lang, auto: true });
  }, []);
  useEffect(() => {
    onState({ log: aw.log, progress: aw.progress, awake: aw.awake, ask: aw.ask });
  }, [aw.log, aw.progress, aw.awake, aw.ask]);
  return null;
}

// "Awaken all" (Nat 2026-11-29: "it should all at once, not queue for n bots"): every bot of the workspace wakes
// at the same moment. The language is asked once; each bot decides its own answers (no N question panels); the
// one scene shows all of them: their lines interleaved by name, progress = the average, the burst when all are done.
export function AwakenAll({ bots, ws }: { bots: WsBot[]; ws?: string }) {
  const LANGS = ["ไทย", "English", "日本語", "中文"];
  const last = localStorage.getItem("purrbot-awaken-lang");
  const [lang, setLang] = useState<string | null | undefined>(undefined);
  const [st, setSt] = useState<Record<string, RunState>>({});
  const { ids } = useIdentities();
  const list: AwakenBot[] = bots.map((b) => ({ name: b.name, title: b.title, soul: b.soul, folder: b.cwd, workspace: ws, botId: b.id, model: b.model, token: b.token }));
  const runs = Object.values(st);
  const log: AwakenLine[] = list.flatMap((b) => (st[b.folder]?.log ?? []).slice(-12).map((l) => ({ ...l, text: `${b.name.replace(/ Oracle$/i, "")} · ${l.text}` })));
  const progress = list.length ? list.reduce((a, b) => a + (st[b.folder]?.progress ?? 0), 0) / list.length : 0;
  const allAwake = list.length > 0 && runs.length === list.length && runs.every((r) => r.awake);
  const pending = list.find((b) => st[b.folder]?.ask);   // an approval card from one bot; answered one at a time
  const ask =
    lang === undefined
      ? { text: t("@n bots are waking up together. Which language?", { "@n": list.length }), choices: last && LANGS.includes(last) ? [last, ...LANGS.filter((l) => l !== last)] : LANGS, onAnswer: (a: string | null) => (a && localStorage.setItem("purrbot-awaken-lang", a), setLang(a)) }
      : pending ? { ...st[pending.folder].ask!, text: t("@bot: @ask", { "@bot": pending.name, "@ask": st[pending.folder].ask!.text }) } : undefined;
  return (
    <>
      {lang !== undefined && list.map((b) => <AwakenRunner key={b.folder} bot={b} lang={lang} onState={(s) => setSt((x) => ({ ...x, [b.folder]: s }))} />)}
      <AwakenScene
        name={t("@n bots", { "@n": list.length })}
        title={list.map((b) => b.name.replace(/ Oracle$/i, "")).join(" · ")}
        folder={ws ?? t("workspace")}
        canFinish={allAwake}
        log={log}
        awake={allAwake}
        progress={undefined /* many bots: the scene is an animation on its own clock (Nat), the runs go on behind it */}
        ask={ask}
        onFinish={() => history.back()}
        onSkip={() => history.back()}
        bodies={list.map((b) => ({ folder: b.folder, icon: ids[botKeyOf(b.folder).key]?.iconUrl }))}
      />
    </>
  );
}

// Replay a bot's awakening (its own face and name). all=1 is AwakenAll: every bot at once, for real.
export function AwakenPreview({ route, bots }: { route: Extract<Route, { page: "awaken" }>; bots: WsBot[] }) {
  const list = route.all && bots.length ? bots.map((b) => ({ name: b.name, title: b.title, folder: b.cwd })) : [{ name: route.name, title: route.folder ? undefined : t("Preview of the awakening scene"), folder: route.folder ?? `${route.name}-oracle` }];
  const [i, setI] = useState(0);
  const cur = list[Math.min(i, list.length - 1)];
  const id = useIdentity(cur.folder);
  const next = () => (i + 1 < list.length ? setI(i + 1) : history.back());
  // a recorder can play a real run back into the preview: window.__awakenFeed = { lines, progress, done, ask }
  type Feed = { lines?: AwakenLine[]; progress?: number; done?: boolean; ask?: string };
  const [feed, setFeed] = useState<Feed | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      const w = (window as unknown as { __awakenFeed?: Feed }).__awakenFeed;
      if (w) setFeed({ ...w, lines: w.lines ? [...w.lines] : undefined });
    }, 30);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!route.all || route.at !== undefined) return;
    const roll = setTimeout(next, 10000); // roll call: each bot gets its moment, then the next one comes through
    return () => clearTimeout(roll);
  }, [i, route.all]);
  return (
    <AwakenScene
      key={`${i}:${cur.folder}`}
      name={/\boracle$/i.test(cur.name) ? cur.name : `${cur.name} Oracle`}
      title={route.all ? `${cur.title ?? ""}${cur.title ? " · " : ""}${i + 1} / ${list.length}` : cur.title}
      folder={cur.folder}
      icon={id?.iconUrl}
      canFinish
      at={route.at}
      log={feed?.lines}
      awake={feed ? Boolean(feed.done) : true}
      progress={feed?.progress}
      ask={feed?.ask ? { text: feed.ask, onAnswer: () => {} } : undefined}
      onFinish={next}
      onSkip={() => history.back()}
    />
  );
}
