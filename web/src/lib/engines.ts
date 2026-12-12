// The engines a turn can run on (GET /api/engines): the four built in, then engine plugins (thClaws ...). Fetched once a
// page load and shared by the composer, Settings and the model picker; Settings → Plugins asks again after a switch.
// Until it answers (or for a person who may not ask: it is for admins) the pickers show the built-ins only.
import { useEffect, useState } from "react";
import { type EngineView, getEngines } from "./api";

let known: EngineView[] | null = null;
let asking: Promise<EngineView[]> | null = null;
const seen = new Set<(v: EngineView[]) => void>();

export function loadEngines(again = false): Promise<EngineView[]> {
  if (known && !again) return Promise.resolve(known);
  if (asking && !again) return asking;
  asking = getEngines()
    .then((v) => {
      known = v;
      for (const f of seen) f(v);
      return v;
    })
    .catch(() => known ?? [])
    .finally(() => {
      asking = null;
    });
  return asking;
}

export function useEngines(): EngineView[] {
  const [v, setV] = useState<EngineView[]>(known ?? []);
  useEffect(() => {
    seen.add(setV);
    void loadEngines();
    return () => {
      seen.delete(setV);
    };
  }, []);
  return v;
}

export const enginePlugins = (v: EngineView[]) => v.filter((e) => e.kind === "plugin");
/** an engine that picks its own model and lists its own (omp, thClaws): its model choice is kept apart from Claude's */
export const ownModel = (v: EngineView[], id: string) => id === "omp" || Boolean(v.find((e) => e.id === id && e.kind === "plugin")?.ownModel);
export const engineLabel = (v: EngineView[], id: string) => v.find((e) => e.id === id)?.label ?? id;
