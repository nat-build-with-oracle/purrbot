// Calm notifications (Nat 2026-12-11: "notification sickness", then "noti should only ask permission?"). Only a
// permission ask (a session waiting for the human's OK) toasts and chimes, and not for the chat already on screen;
// several tabs share one chime per session. A finished turn still lands in the bell's list, already read: no toast,
// no badge.
export const onScreen = (sid: string) => document.visibilityState === "visible" && location.hash === `#/s/${sid}`;
// true for the first tab that asks within 15 s for this session: the others stay quiet
export function firstChime(sid: string) {
  try {
    const k = `purrbot.chimed.${sid}`;
    const at = Number(localStorage.getItem(k) ?? 0);
    if (Date.now() - at < 15_000) return false;
    localStorage.setItem(k, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}
