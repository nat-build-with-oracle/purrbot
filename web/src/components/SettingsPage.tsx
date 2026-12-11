// Settings: how purrbot runs Claude Code, its defaults, and where everything is kept.
// One Settings page in every look (Nat 2026-12-08: "make ux menu consistency of each theme"): the list of sections on the
// left, one section at a time, and the save bar along the bottom. It was three pages before (Classic one long page,
// Purple two columns of cards under tabs, the Claude look this one), so a setting sat in a different place per look.
import { useSettings } from "../settings/useSettings";
import { ClaudeSettings } from "../settings/ClaudeSettings";

// Proof draws the same select box
export { SelectBox } from "../settings/parts";

export function SettingsPage({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const s = useSettings(dark, setDark);
  return <ClaudeSettings s={s} />;
}
