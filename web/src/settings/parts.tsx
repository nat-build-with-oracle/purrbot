// The Settings page's small pieces: Classic's rows, the newer looks' fields, cards, rows, switches and checkboxes,
// the Settings | Your data | Proof tabs, and the Claude look's list of sections.
import { Check, ChevronDown } from "lucide-react";
import { type Config } from "../api";
import { LOOK } from "../look";

export type Info = { claude: string; claudeVersion: string | null; gateway: string | null; host: string; port: number; configFile?: string; sites?: string[]; machine?: string };

export function Row({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    // in a narrow card (a phone, the iPad mini's split view) the label sits above its control: side by side, the 220 px
    // label column left the control 45-60 px wide. The card (Group) is the container; max-sm covers a Row outside one.
    <div className="grid grid-cols-[220px_1fr] items-start gap-6 border-b border-line py-4 last:border-0 max-sm:grid-cols-1 max-sm:gap-2.5 @max-[560px]:grid-cols-1 @max-[560px]:gap-2.5">
      <div>
        <p className="text-[14px] font-medium">{label}</p>
        {note && <p className="mt-0.5 text-[12.5px] text-faint">{note}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h3 className="text-[13px] font-semibold text-soft">{title}</h3>
      <div className="@container mt-2 rounded-xl border border-line px-5">{children}</div>
    </section>
  );
}

export const input = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-[color-mix(in_oklab,var(--ginger-fill)_55%,var(--line))]";

// ── the newer looks' pieces (also used by Your data and Proof) ──

// Purple: Settings, Your data and Proof are one place with three tabs (its Paper designs)
export function SettingsTabs({ at }: { at: "settings" | "data" | "proof" }) {
  const tabs = [
    ["settings", "Settings"],
    ["data", "Your data"],
    ["proof", "Proof"],
  ] as const;
  return (
    <nav aria-label="Settings pages" className="flex flex-wrap items-center gap-1.5">
      {tabs.map(([id, label]) => (
        <a
          key={id}
          href={`#/${id}`}
          aria-current={at === id ? "page" : undefined}
          className={`rounded-[22px] text-[13px] leading-4 font-bold ${at === id ? "bg-ink px-[15px] py-[7px] text-bg" : "border border-[#dcddeb] bg-card px-3.5 py-1.5 hover:border-ginger/40 dark:border-line"}`}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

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
// Purple: the fields; a changed one gets the 2 px purple border (and "changed" inside, for text)
export const pBox = (on: boolean, mono = false) =>
  `min-w-0 rounded-[10px] outline-none placeholder:text-hint ${mono ? "font-mono text-[12px] leading-4" : "text-[13px] leading-4"} ${on ? "border-2 border-ginger bg-card py-[7px] dark:bg-field" : "border border-[#dcddeb] bg-[#fbfbfe] py-2 focus:border-ginger/50 dark:border-line dark:bg-field"}`;

// Claude look: one setting, its label and note on the left (270 px), the control on the right; stacked when narrow
export function CRow({ label, note, dot = false, wide = false, children }: { label: string; note?: string; dot?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex flex-col gap-x-6 gap-y-2.5 border-b border-line py-3.5 last:border-b-0 ${wide ? "" : "@min-[540px]:flex-row @min-[540px]:items-start"}`}>
      <div className="flex shrink-0 flex-col gap-[3px] @min-[540px]:w-[270px]">
        <p className="flex items-center gap-[7px] text-[14px] leading-[18px] font-medium">
          {label}
          {dot && <span title="Changed, not saved yet" className="size-1.5 shrink-0 rounded-full bg-[#f0b35a]" />}
        </p>
        {note && <p className="text-[12.5px] leading-[17px] text-faint">{note}</p>}
      </div>
      <div className="flex min-w-0 grow flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}
export const CCard = ({ children }: { children: React.ReactNode }) => <div className="@container flex flex-col rounded-[14px] border border-raise px-5">{children}</div>;

// Purple: a card, its rows, its pill switch, its checkbox and its small outlined button
export function PCard({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col rounded-2xl border border-line bg-card px-[18px] pt-3.5 pb-1.5">
      <div className="flex items-baseline justify-between gap-3 pb-2">
        <h3 className="text-[15px] leading-5 font-bold">{title}</h3>
        {aside && <span className="text-[12px] leading-4 text-faint">{aside}</span>}
      </div>
      {children}
    </section>
  );
}
export function PRow({ label, note, narrow = false, center = false, children }: { label: string; note?: string; narrow?: boolean; center?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex gap-3.5 border-t border-select py-2.5 ${center ? "items-center" : "items-start"}`}>
      <div className={`flex shrink-0 flex-col gap-0.5 ${narrow ? "w-[130px]" : "w-[150px]"}`}>
        <p className="text-[13.5px] leading-[18px] font-semibold">{label}</p>
        {note && <p className="text-[11.5px] leading-[15px] text-faint">{note}</p>}
      </div>
      <div className="flex min-w-0 grow flex-col items-start gap-[5px]">{children}</div>
    </div>
  );
}
export function PMore({ title, note, action }: { title: string; note: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-t border-select py-2.5">
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <p className="text-[13.5px] leading-[18px] font-semibold">{title}</p>
        <p className="text-[11.5px] leading-[15px] text-faint">{note}</p>
      </div>
      {action}
    </div>
  );
}
export const pBtn = "shrink-0 rounded-[22px] border border-[#dcddeb] px-3 py-[5px] text-[12.5px] leading-4 font-bold hover:border-ginger/40 disabled:opacity-40 dark:border-line";
export const pLink = "shrink-0 text-[13px] leading-4 font-bold text-[#5132bb] hover:underline dark:text-ginger";
export function PSeg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-[22px] border border-[#dcddeb] p-[3px] dark:border-line">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-[18px] px-[13px] py-[5px] text-[12.5px] leading-4 font-bold ${value === o.value ? "bg-ink text-bg" : "hover:bg-select"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function PCheck({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[13px] leading-[17px]">
      <span className="relative grid size-[15px] shrink-0 place-items-center">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer size-full appearance-none rounded-[4px] border-[1.5px] border-[#9a9bad] checked:border-ginger checked:bg-ginger" />
        <Check size={11} strokeWidth={3} className="pointer-events-none absolute hidden text-ginger-ink peer-checked:block" />
      </span>
      {children}
    </label>
  );
}

// the Claude look's sections, in the list on the left
export type Sec = "claude" | "providers" | "plugins" | "import" | "browser" | "kept" | "hidden";
export const SECTIONS: { id: Sec; label: string; note: string }[] = [
  { id: "claude", label: "Claude Code", note: "Used by every chat and terminal on this computer." },
  { id: "providers", label: "Providers", note: "Model services Claude Code can talk to instead of Claude." },
  { id: "plugins", label: "Plugins", note: "Extra pieces purrbot runs beside itself, each on its own, on and off at once." },
  { id: "import", label: "Import defaults", note: "Where Import a team and Import from a team charter look first." },
  { id: "browser", label: "This browser", note: "Kept in this browser and used at once: nothing to save." },
  { id: "kept", label: "Where things are kept", note: "Plain files on this computer." },
  { id: "hidden", label: "Hidden sessions", note: "Sessions you hid from purrbot. They stay in Claude Code." },
];
// which settings each section holds (its row in the list gets a dot while one of them is not saved)
export const KEYS: Partial<Record<Sec, (keyof Config)[]>> = {
  claude: ["claudePath", "engine", "defaultModel", "defaultAuth", "defaultArgs", "orphanSeconds"],
  providers: ["providers"],
  import: ["teamFilePath", "charterPath"],
};
