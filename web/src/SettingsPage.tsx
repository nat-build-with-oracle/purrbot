// Settings: how purrbot runs Claude Code, its defaults, and where everything is kept.
// Classic keeps its one long page. The newer looks follow their Paper designs (Nat 2026-12-06): Purple two columns of
// cards under the Settings | Your data | Proof tabs; the Claude look (Build with Oracle too) a list of sections on the
// left, one section at a time, and the save bar along the bottom.
import { LOOK, NEW_FRAME } from "./look";
import { useSettings } from "./settings/useSettings";
import { ClassicSettings } from "./settings/ClassicSettings";
import { PurpleSettings } from "./settings/PurpleSettings";
import { ClaudeSettings } from "./settings/ClaudeSettings";

// Your data and Proof draw the same tabs and select box
export { SelectBox, SettingsTabs } from "./settings/parts";

export function SettingsPage({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const s = useSettings(dark, setDark);
  if (!NEW_FRAME) return <ClassicSettings s={s} />;
  if (LOOK === "purple") return <PurpleSettings s={s} />;
  return <ClaudeSettings s={s} />;
}
