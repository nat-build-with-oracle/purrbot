// Every string a person reads goes through t(), the way Drupal does it (Nat 2026-12-08: "all text please support like
// t function t('...') like drupal"). The English text itself is the key, so the code still reads as English and a missing
// translation falls back to it:
//
//   t("New chat")
//   t("No session matches “@q”.", { "@q": filter })
//
// Placeholders are "@name" words in the source, filled from the second argument. React escapes what it renders, so no
// placeholder needs Drupal's HTML escaping. A language is one map from source text to translated text; the language is
// kept in this browser (localStorage "purrbot-lang", picked in Settings > This browser > Language) and read once at
// load, like the look. Thai lives in lib/i18n.th.ts, one entry per key; test/web/lib/i18n-th.test.ts keeps it in step.

import { TH } from "./i18n.th";

export type Lang = "en" | "th";
export const LANGS: { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "th", name: "ไทย" },
];

// Translations by language. English needs none: the source text is English.
const STRINGS: Record<Exclude<Lang, "en">, Record<string, string>> = {
  th: TH,
};

const stored = typeof localStorage === "undefined" ? null : localStorage.getItem("purrbot-lang");
export const LANG: Lang = LANGS.some((l) => l.id === stored) ? (stored as Lang) : "en";

export function t(source: string, args?: Record<string, string | number>): string {
  const text = LANG === "en" ? source : (STRINGS[LANG][source] ?? source);
  if (!args) return text;
  return text.replace(/@[A-Za-z_][\w]*/g, (m) => (m in args ? String(args[m]) : m));
}

// For tests and a future language picker: the translation of `source` in `lang`, or the source itself
export const translate = (lang: Lang, source: string): string => (lang === "en" ? source : (STRINGS[lang][source] ?? source));
