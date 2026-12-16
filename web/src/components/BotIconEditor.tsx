// "Change icon" on a bot page: pick an image, then keep it in the repo (.purrbot/, travels with git)
// or on this computer only. Remove clears it from where it is kept.
import { ImagePlus, Trash2, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useIdentities } from "./identity";
import { useDismiss } from "./ui";
import { LOOK, NEW_FRAME } from "../lib/look";
import { siteBtn } from "./workspace";
import { t } from "../lib/i18n";

export function BotIconEditor({ botKey, folder }: { botKey: string; folder: string }) {
  const { ids, refresh } = useIdentities();
  const id = ids[botKey];
  const [open, setOpen] = useState(false);
  const [toLeft, setToLeft] = useState(false);
  const [scope, setScope] = useState<"repo" | "local">("repo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(box, open, close);
  const q = (sc: string) => `key=${encodeURIComponent(botKey)}&folder=${encodeURIComponent(folder)}&scope=${sc}`;

  const save = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/bots/icon?${q(scope)}`, { method: "PUT", headers: { "content-type": file.type }, body: file });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      refresh();
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!id?.source) return;
    await fetch(`/api/bots/icon?${q(id.source)}`, { method: "DELETE" });
    refresh();
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={(e) => {
          // open toward the side with room: the box is 300 px wide and must not run off the page or under the sidebar
          const r = e.currentTarget.getBoundingClientRect();
          setToLeft(r.left + 300 > window.innerWidth - 16);
          setOpen(!open);
        }}
        aria-expanded={open}
        className={NEW_FRAME ? siteBtn(open) : "flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-medium hover:bg-side"}
      >
        <ImagePlus size={15} strokeWidth={LOOK === "purple" ? 2 : NEW_FRAME ? 1.7 : 2} className={NEW_FRAME ? "" : "text-soft"} /> {t("Icon")}
      </button>
      {open && (
        // opens to the right of the button unless that would leave the page (measured on open)
        <div
          className={`absolute z-20 mt-2 w-[300px] rounded-xl border border-line bg-bg p-4 text-[13px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)] ${toLeft ? "right-0" : "left-0"}`}
        >
          <div className="flex items-center">
            <p className="font-semibold">{t("Bot icon")}</p>
            <button type="button" onClick={close} aria-label={t("Close")} className="ml-auto -mr-1.5 grid size-7 place-items-center rounded-md text-faint hover:bg-side hover:text-ink">
              <X size={15} />
            </button>
          </div>
          <p className="mt-0.5 text-faint">
            {id?.iconUrl ? t("Now from @where.", { "@where": id.source === "repo" ? t("the repo (.purrbot/)") : t("this computer") }) : t("Now the automatic cat.")}
          </p>
          <fieldset className="mt-3 space-y-1.5">
            <legend className="sr-only">{t("Where to keep it")}</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="scope" checked={scope === "repo"} onChange={() => setScope("repo")} className={`mt-1 ${NEW_FRAME ? "accent-ginger" : "accent-[#e8892b]"}`} />
              <span>
                {t("In the repo")} <span className="font-mono text-[12px] text-faint">.purrbot/</span>
                <span className="block text-[12px] text-faint">{t("every computer sees it after a commit; an agent can set it too")}</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="scope" checked={scope === "local"} onChange={() => setScope("local")} className={`mt-1 ${NEW_FRAME ? "accent-ginger" : "accent-[#e8892b]"}`} />
              <span>
                {t("Only this computer")}
                <span className="block text-[12px] text-faint">{t("kept in ~/.config/purrbot, nothing to commit")}</span>
              </span>
            </label>
          </fieldset>
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) save(f);
              e.target.value = "";
            }}
          />
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              disabled={busy || (scope === "repo" && !folder)}
              onClick={() => picker.current?.click()}
              className={`bg-ginger-fill px-4 py-1.5 text-ginger-ink hover:bg-ginger-hover disabled:opacity-50 ${NEW_FRAME && LOOK !== "purple" ? "rounded-[9px] font-medium" : "rounded-full font-semibold"}`}
            >
              {busy ? t("Saving…") : t("Choose image")}
            </button>
            {id?.iconUrl && (
              <button type="button" onClick={remove} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-soft hover:bg-side hover:text-ink">
                <Trash2 size={13} /> {t("Remove")}
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}
