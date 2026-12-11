// Bot identities (icon, name) for the whole page: one request for every bot, shared through context.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SessionInfo } from "../lib/api";
import { botKeyOf, groupByBot } from "../lib/bots";
import { Cat } from "./cat";
import { apiUrl, backend } from "../lib/host";

export type { BotIdentity as Identity } from "../../../server/models/team";
import type { BotIdentity as Identity } from "../../../server/models/team";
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
    // workspace bots first: their folder is the bot's real home; a session's folder can be a copy with the same
    // name and no icon (a test run in /opt/tmp/.../fah-fun-oracle hid ฟ้าฝุ่น's icon, Nat 2026-11-29)
    const groups = [...extra, ...groupByBot(sessions).map((g) => ({ key: g.key, folder: g.folder }))].filter((g) => !seen.has(g.key) && seen.add(g.key));
    setFolders(Object.fromEntries(groups.map((g) => [g.key, g.folder])));
    fetch("/api/bots/identities", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(groups) })
      .then((r) => r.json())
      .then((all: Record<string, Identity>) => setIds(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v?.iconUrl ? { ...v, iconUrl: apiUrl(v.iconUrl) } : v]))))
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

// A bot's card color: bot.json `color` when set, else the average saturated color of its avatar.
const tints = new Map<string, Promise<string | null>>();
function sampleTint(url: string): Promise<string | null> {
  let p = tints.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      if (backend()) img.crossOrigin = "anonymous"; // a hosted page reads the pixels of another origin's icon
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = c.height = 24;
          const g = c.getContext("2d", { willReadFrequently: true });
          if (!g) return resolve(null);
          g.drawImage(img, 0, 0, 24, 24);
          const d = g.getImageData(0, 0, 24, 24).data;
          // the icon's backdrop is the color of its corners; the character is whatever differs from it
          const px = (x: number, y: number) => { const i = (y * 24 + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
          const corners = [px(2, 2), px(21, 2), px(2, 21), px(21, 21)];
          const bg = [0, 1, 2].map((k) => corners.reduce((t, c) => t + c[k], 0) / 4);
          let r = 0, gr = 0, b = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) {
            const [R, G, B, A] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
            const max = Math.max(R, G, B), min = Math.min(R, G, B);
            if (A < 200 || max - min < 40 || max < 60) continue; // skip grey, dark and see-through pixels
            if (Math.abs(R - bg[0]) + Math.abs(G - bg[1]) + Math.abs(B - bg[2]) < 90) continue; // skip the backdrop
            r += R; gr += G; b += B; n++;
          }
          resolve(n ? `rgb(${Math.round(r / n)} ${Math.round(gr / n)} ${Math.round(b / n)})` : null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    tints.set(url, p);
  }
  return p;
}

export function useTint(of: string): string | null {
  const id = useIdentity(of);
  const [tint, setTint] = useState<string | null>(id?.color ?? null);
  useEffect(() => {
    if (id?.color) return setTint(id.color);
    if (!id?.iconUrl) return setTint(null);
    let alive = true;
    sampleTint(id.iconUrl).then((t) => alive && setTint(t));
    return () => {
      alive = false;
    };
  }, [id?.color, id?.iconUrl]);
  return tint;
}
