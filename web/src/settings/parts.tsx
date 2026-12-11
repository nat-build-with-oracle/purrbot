// The Settings page's small pieces: the fields, the rows, the select box and the list of sections. Every look uses this
// one Settings page (Nat 2026-12-08).
import { ChevronDown } from "lucide-react";
import { type Config } from "../lib/api";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

export type { Info } from "../../../server/models/system";

export const input = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]";

// A native select drawn like the designs' fields: no browser arrow, the designs' chevron instead. The caller gives the
// box (border, fill, left padding); `wrap` sizes the whole control (empty: as wide as its longest choice).
export function SelectBox({ wrap = "w-full", className = "", children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { wrap?: string }) {
  const P = LOOK === "purple";
  return (
    <span className={`relative inline-flex min-w-0 ${wrap}`}>
      <select {...rest} className={`w-full min-w-0 appearance-none truncate ${P ? "pr-8" : "pr-9"} ${className}`}>
        {children}
      </select>
      <ChevronDown size={P ? 12 : 14} strokeWidth={P ? 2.4 : 1.5} className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${P ? "right-[11px] text-soft" : "right-3 text-mute"}`} />
    </span>
  );
}

// Claude look: the fields (#202020 with a quiet border; a changed one gets a lighter border and a dot by its label)
export const cBox = (on: boolean, mono = false) =>
  `h-[38px] min-w-0 rounded-[10px] border bg-field outline-none placeholder:text-hint ${mono ? "font-mono text-[13px] leading-4" : "text-[14px] leading-[18px]"} ${on ? "border-hint" : "border-select focus:border-hint"}`;
// Claude look: one setting, its label and note on the left (270 px), the control on the right; stacked when narrow
export function CRow({ label, note, dot = false, wide = false, children }: { label: string; note?: string; dot?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex flex-col gap-x-6 gap-y-2.5 border-b border-line py-3.5 last:border-b-0 ${wide ? "" : "@min-[540px]:flex-row @min-[540px]:items-start"}`}>
      <div className="flex shrink-0 flex-col sp-gap-3 @min-[540px]:w-[270px]">
        <p className="flex items-center sp-gap-7 text-[14px] leading-[18px] font-medium">
          {label}
          {dot && <span title={t("Changed, not saved yet")} className="size-1.5 shrink-0 rounded-full bg-[#f0b35a]" />}
        </p>
        {note && <p className="text-[12.5px] leading-[17px] text-faint">{note}</p>}
      </div>
      <div className="flex min-w-0 grow flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}
export const CCard = ({ children }: { children: React.ReactNode }) => <div className="@container flex flex-col rounded-[14px] border border-raise px-5">{children}</div>;

// the Claude look's sections, in the list on the left
export type Sec = "claude" | "providers" | "plugins" | "people" | "account" | "import" | "browser" | "kept" | "hidden";
export const SECTIONS: { id: Sec; label: string; note: string }[] = [
  { id: "claude", label: t("Claude Code"), note: t("Used by every chat and terminal on this computer.") },
  { id: "providers", label: t("Providers"), note: t("Model services Claude Code can talk to instead of Claude.") },
  { id: "plugins", label: t("Plugins"), note: t("Extra pieces purrbot runs beside itself, each on its own, on and off at once.") },
  { id: "people", label: t("People"), note: t("Who may use this purrbot: admins see and change everything, users talk with the team's bots in their own chats.") },
  { id: "account", label: t("Account"), note: t("Your password, API tokens and passkeys.") },
  { id: "import", label: t("Import defaults"), note: t("Where Import a team and Import from a team charter look first.") },
  { id: "browser", label: t("This browser"), note: t("Kept in this browser and used at once: nothing to save.") },
  { id: "kept", label: t("Where things are kept"), note: t("Plain files on this computer.") },
  { id: "hidden", label: t("Hidden sessions"), note: t("Sessions you hid from purrbot. They stay in Claude Code.") },
];
// which settings each section holds (its row in the list gets a dot while one of them is not saved)
export const KEYS: Partial<Record<Sec, (keyof Config)[]>> = {
  claude: ["claudePath", "engine", "defaultModel", "defaultAuth", "defaultArgs", "orphanSeconds"],
  providers: ["providers"],
  import: ["teamFilePath", "charterPath"],
};
