// Click an image in the chat: it opens large over the page (no navigation). Click or Esc closes;
// click the image to switch between fit-to-screen and its real size (then drag-scroll).
import { t } from "../lib/i18n";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

export const zoom = (src: string, caption?: string) => dispatchEvent(new CustomEvent("purrbot:zoom", { detail: { src, caption } }));

export function Lightbox() {
  const [img, setImg] = useState<{ src: string; caption?: string } | null>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const open = (e: Event) => (setFull(false), setImg((e as CustomEvent).detail));
    const key = (e: KeyboardEvent) => e.key === "Escape" && setImg(null);
    addEventListener("purrbot:zoom", open);
    addEventListener("keydown", key);
    return () => (removeEventListener("purrbot:zoom", open), removeEventListener("keydown", key));
  }, []);
  if (!img) return null;
  return (
    <div className="fixed inset-0 z-[150] flex animate-[aw-fade_150ms_ease-out_both] flex-col bg-black/80" onMouseDown={(e) => e.target === e.currentTarget && setImg(null)}>
      <div className="flex shrink-0 items-center gap-3 px-5 py-3 text-[13px] text-white/75">
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{img.caption ?? ""}</span>
        <a href={img.src} target="_blank" rel="noreferrer" className="rounded-full px-3 py-1 hover:bg-white/10 hover:text-white">
          {t("Open in a new tab")}
        </a>
        <button type="button" aria-label={t("Close")} onClick={() => setImg(null)} className="grid size-8 place-items-center rounded-full hover:bg-white/10 hover:text-white">
          <X size={18} />
        </button>
      </div>
      <div className={`min-h-0 flex-1 ${full ? "overflow-auto" : "grid place-items-center overflow-hidden p-6"}`} onMouseDown={(e) => e.target === e.currentTarget && setImg(null)}>
        <img
          src={img.src}
          alt={img.caption ?? ""}
          onClick={() => setFull(!full)}
          className={full ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in rounded-lg object-contain shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)]"}
        />
      </div>
    </div>
  );
}
