// Phone, tablet or desktop, from the window width (Nat 2026-12-07: "design our app in mobile", Paper page
// "m · Mobile — phone + tablet"). Phone: one column with the tab bar. Tablet (iPad mini, iPhone Duo open): the
// sidebar stays beside the page, a split view. Desktop: unchanged.
import { useEffect, useState } from "react";

export type Size = "phone" | "tablet" | "desktop";
export const PHONE_Q = "(max-width: 639px)";
const TABLET_Q = "(min-width: 640px) and (max-width: 1023px)";

const read = (): Size =>
  typeof window === "undefined" ? "desktop" : matchMedia(PHONE_Q).matches ? "phone" : matchMedia(TABLET_Q).matches ? "tablet" : "desktop";

export function useSize(): Size {
  const [size, setSize] = useState<Size>(read);
  useEffect(() => {
    const qs = [matchMedia(PHONE_Q), matchMedia(TABLET_Q)];
    const on = () => setSize(read());
    qs.forEach((q) => q.addEventListener("change", on));
    return () => qs.forEach((q) => q.removeEventListener("change", on));
  }, []);
  return size;
}
