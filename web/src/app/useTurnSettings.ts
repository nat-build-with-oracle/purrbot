// The settings a turn runs with, remembered per folder or bot: credentials, model, arguments, permissions, engine.
import { useEffect, useState } from "react";
import { type Config, type Permission, type Prefs, type SessionInfo, type WsBot, getAuth, getEngineModels, getModels, getOmpModels } from "../lib/api";
import { botKeyOf } from "../lib/bots";
import { ownModel, useEngines } from "../lib/engines";
import { type Route } from "../lib/lib";
import { type AppState } from "./useAppState";

type Deps = Pick<AppState, "authOpts" | "setAuthOpts" | "setModels"> & {
  cwd: string;
  route: Route;
  wsBot: WsBot | undefined;
  config: Config;
  prefs: Prefs;
  savePrefs: (next: Prefs) => void;
  current: SessionInfo | undefined;
};

export function useTurnSettings({ cwd, route, wsBot, config, authOpts, setAuthOpts, prefs, savePrefs, current, setModels }: Deps) {
  // credentials: remembered per folder; default = the folder's .envrc when it carries Claude auth, else the server env
  useEffect(() => {
    if (!cwd) return setAuthOpts(null);
    let stop = false;
    getAuth(cwd)
      .then((o) => !stop && setAuthOpts(o))
      .catch(() => !stop && setAuthOpts(null));
    return () => {
      stop = true;
    };
  }, [cwd]);
  const auth =
    prefs.auth[cwd] ??
    (route.page === "new" ? route.auth : undefined) ?? // Team charter: the member's own token
    // an existing session of a charter member keeps the member's token (claude_token): after "Close pane · chat here"
    // the claude -p turns go on the same key the pane used (Viral team on t2, 2026-11-29)
    (wsBot?.token ? `token:${wsBot.token}` : undefined) ??
    config.defaultAuth ??
    (authOpts?.folder.status === "allowed" && authOpts.folder.hasClaudeAuth ? "folder" : "server");
  const setAuth = (a: string) => savePrefs({ ...prefs, auth: { ...prefs.auth, [cwd]: a } });

  // model and Claude Code arguments, remembered per bot (Heeler: kind + Arguments field)
  const botKey = cwd ? botKeyOf(cwd).key : "";
  // the engine this folder's turns run on: the session's own (omp, an engine plugin), else the folder's, else Settings'
  const engines = useEngines();
  const engineNow = current?.engine || (cwd ? (prefs.engine?.[cwd] ?? config.engine ?? "cli") : "cli");
  // an engine that picks its own models (omp, thClaws) lists them (provider/id), kept apart from the Claude choice
  // under "<engine>:<bot>" ("omp:<bot>" as before)
  const ownEngine = ownModel(engines, engineNow) ? engineNow : "";
  const modelKey = ownEngine ? `${ownEngine}:${botKey}` : botKey;
  const modelChoice = prefs.model[modelKey] ?? (ownEngine ? "" : (wsBot?.model ?? config.defaultModel ?? "")); // chosen here > the bot's own > Settings default
  const args = prefs.args[botKey] ?? config.defaultArgs ?? "";
  // permissions, remembered per folder on the server (prefs.perm), so turns started by ⌘J, sync or another bot
  // use the same choice; an older choice kept only in this browser still counts until it is saved there
  const [permTick, setPermTick] = useState(0);
  const permission = ((cwd && (prefs.perm?.[cwd] || localStorage.getItem(`purrbot-perm:${cwd}`))) || config.defaultPermission || "default") as Permission;
  // a choice made before it was kept on the server: copy it up once, so hub turns see it too
  useEffect(() => {
    const local = cwd ? localStorage.getItem(`purrbot-perm:${cwd}`) : null;
    if (cwd && local && !prefs.perm?.[cwd] && prefs.pinnedSessions) savePrefs({ ...prefs, perm: { ...(prefs.perm ?? {}), [cwd]: local } });
  }, [cwd, prefs.perm?.[cwd ?? ""]]);
  // engine per folder (prefs.engine): "" = Settings' engine. An omp session is fixed to omp.
  const engineChoice = cwd ? (prefs.engine?.[cwd] ?? "") : "";
  const setEngine = (e: string) => {
    if (!cwd) return;
    const next = { ...(prefs.engine ?? {}) };
    if (e) next[cwd] = e;
    else delete next[cwd];
    savePrefs({ ...prefs, engine: next });
  };
  const setPermission = (p: Permission) => {
    if (!cwd) return;
    localStorage.setItem(`purrbot-perm:${cwd}`, p);
    savePrefs({ ...prefs, perm: { ...(prefs.perm ?? {}), [cwd]: p } });
    setPermTick(permTick + 1);
  };

  const setModelChoice = (m: string) => savePrefs({ ...prefs, model: { ...prefs.model, [modelKey]: m } });
  const setArgs = (a: string) => savePrefs({ ...prefs, args: { ...prefs.args, [botKey]: a } });
  useEffect(() => {
    if (!cwd) return setModels(null);
    let stop = false;
    (ownEngine === "omp" ? getOmpModels() : ownEngine ? getEngineModels(ownEngine) : getModels(cwd, auth))
      .then((m) => !stop && setModels(m))
      .catch(() => !stop && setModels(null));
    return () => {
      stop = true;
    };
  }, [cwd, auth, ownEngine]);
  return { auth, setAuth, modelChoice, args, permission, engineChoice, setEngine, setPermission, setModelChoice, setArgs };
}
