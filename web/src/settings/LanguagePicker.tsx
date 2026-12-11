// Settings > This browser > Language (#54): a radio per language, drawn like DensityPicker. The language is read once
// at load (lib/i18n.ts, like the look), so a pick saves it in this browser and reloads the page.
import { LANG, LANGS, type Lang, t } from "../lib/i18n";

export function LanguagePicker() {
  const pick = (l: Lang) => {
    if (l === LANG) return;
    localStorage.setItem("purrbot-lang", l);
    location.reload();
  };
  return (
    <div role="radiogroup" aria-label={t("Language")} className="flex w-full max-w-[420px] flex-col gap-1">
      {LANGS.map((l) => (
        <label key={l.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${LANG === l.id ? "bg-raise" : "hover:bg-raise/50"}`}>
          <input type="radio" name="language" checked={LANG === l.id} onChange={() => pick(l.id)} className="peer sr-only" />
          {/* drawn, not the native radio: some looks paint native inputs solid */}
          <span aria-hidden className={`grid size-[18px] shrink-0 place-items-center rounded-full border-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ginger-fill ${LANG === l.id ? "border-ginger-fill" : "border-faint"}`}>
            {LANG === l.id && <span className="size-2 rounded-full bg-ginger-fill" />}
          </span>
          {/* each language in its own name, so a person can find theirs whatever the page is in */}
          <span lang={l.id} className="min-w-0 flex-1 text-[14px] leading-[18px]">{l.name}</span>
        </label>
      ))}
    </div>
  );
}
