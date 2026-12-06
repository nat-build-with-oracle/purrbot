// Small helpers App uses: a title as plain text, and a stable callback.
import { useCallback, useRef } from "react";

// a title as plain text: no markdown marks, one line (the bell and its cards are not a markdown view)
export const plain = (t: string) => t.replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#>\-*\s]+/gm, "").replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, "$1").replace(/\s+/g, " ").trim();

// a stable no-dependency callback (keeps TerminalView's inject effect from re-firing)
export function useCallbackStable(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback(() => ref.current(), []);
}
