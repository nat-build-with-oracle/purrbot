// Saving prefs, the sidebar's one-click archive, and pins.
import { useCallback, useEffect } from "react";
import { type Prefs, putPrefs } from "../lib/api";
import { type AppState } from "./useAppState";

export function usePrefsActions({ prefs, setPrefs }: { prefs: Prefs; setPrefs: AppState["setPrefs"] }) {
  const savePrefs = useCallback((next: Prefs) => {
    setPrefs(next);
    putPrefs(next).catch(() => {});
  }, []);
  // one-click archive from a sidebar row (ui.tsx ArchiveButton)
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id || !prefs) return;
      const arch = new Set(prefs.archivedSessions ?? []);
      if (!arch.has(id)) savePrefs({ ...prefs, archivedSessions: [...arch, id] });
    };
    window.addEventListener("purrbot:archive", on);
    return () => window.removeEventListener("purrbot:archive", on);
  }, [prefs, savePrefs]);
  const togglePin = useCallback(
    (kind: "pinnedSessions" | "pinnedFolders", value: string) => {
      const list = prefs[kind];
      savePrefs({ ...prefs, [kind]: list.includes(value) ? list.filter((x) => x !== value) : [value, ...list] });
    },
    [prefs, savePrefs],
  );
  return { savePrefs, togglePin };
}
