// App's keyboard shortcuts (⌘J send bar, ⌘K palette, ⇧⌘O new chat, ⌘, settings) and the overlays they open.
import { useEffect, useState } from "react";

export function useShortcuts() {
  // ⌘J (Ctrl+J): send one line to a bot's main / all / one worktree (SendBar)
  const [sendBar, setSendBar] = useState(false);
  // ⌘K (Ctrl+K): the command palette (CommandPalette)
  const [palette, setPalette] = useState(false);
  const [paletteNote, setPaletteNote] = useState<string | null>(null);
  const [herdrPick, setHerdrPick] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setSendBar((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      }
      // ⇧⌘O (Ctrl+Shift+O): New chat, as on claude.ai
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        location.hash = "#/new";
      }
      // ⌘, (Ctrl+,): Settings, as in every Mac app
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        location.hash = "#/settings";
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return { sendBar, setSendBar, palette, setPalette, paletteNote, setPaletteNote, herdrPick, setHerdrPick };
}
