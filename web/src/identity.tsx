// Bot identities (icon, name) for the whole page: one request for every bot, shared through context.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SessionInfo } from "./api";
import { botKeyOf, groupByBot } from "./bots";
import { Cat } from "./cat";

export type Identity = { source: "repo" | "local" | null; name?: string; color?: string; iconUrl?: string };
type Ctx = { ids: Record<string, Identity>; folders: Record<string, string>; refresh: () => void };

const IdentityContext = createContext<Ctx>({ ids: {}, folders: {}, refresh: () => {} });

// extra: bots that have no session yet (a workspace bot) still need their icon
export function IdentityProvider({ sessions, extra = [], children }: { sessions: SessionInfo[] | null; extra?: { key: string; folder: string }[]; children: React.ReactNode }) {
  const [ids, setIds] = useState<Record<string, Identity>>({});
  const [folders, setFolders] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!sessions) return;
    const seen = new Set<string>();
    const groups = [...groupByBot(sessions).map((g) => ({ key: g.key, folder: g.folder })), ...extra].filter((g) => !seen.has(g.key) && seen.add(g.key));
    setFolders(Object.fromEntries(groups.map((g) => [g.key, g.folder])));
    fetch("/api/bots/identities", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(groups) })
      .then((r) => r.json())
      .then(setIds)
      .catch(() => {});
  }, [sessions, tick, extra.map((e) => e.key).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return <IdentityContext.Provider value={{ ids, folders, refresh }}>{children}</IdentityContext.Provider>;
}

export const useIdentities = () => useContext(IdentityContext);

// A bot key ("oracle:x" or a repo path) from a bot key or any session folder inside it.
export const keyOf = (of: string) => (of.startsWith("oracle:") ? of : botKeyOf(of).key);

export function useIdentity(of: string): Identity | undefined {
  return useIdentities().ids[keyOf(of)];
}

// The bot's face: its own icon when it has one (repo .purrbot/ or this computer), else its cat.
export function BotAvatar({ of, size = 40, live = false, className = "" }: { of: string; size?: number; live?: boolean; className?: string }) {
  const id = useIdentity(of);
  if (!id?.iconUrl) return <Cat folder={keyOf(of)} size={size} live={live} className={className} />;
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
      <img src={id.iconUrl} alt="" className="size-full rounded-[28%] object-cover" />
      {live && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-bg bg-[#4cae6a]" />}
    </span>
  );
}
