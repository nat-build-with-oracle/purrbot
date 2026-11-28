import { ChevronRight, Star } from "lucide-react";
import { type HerdrAgent } from "./api";

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-soft hover:bg-side hover:text-ink"
    >
      {children}
    </button>
  );
}

export function NavItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-[14.5px] font-medium hover:bg-raise"
    >
      <span className="text-soft">{icon}</span>
      {label}
    </button>
  );
}

export function PinButton({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={on ? `Unpin ${label}` : `Pin ${label}`}
      title={on ? "Unpin" : "Pin"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={`grid size-6 shrink-0 place-items-center rounded-md hover:bg-raise ${on ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
    >
      <Star size={13} className={on ? "fill-ginger-fill text-ginger-fill" : "text-faint"} />
    </button>
  );
}

export function Crumb({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-soft hover:bg-side hover:text-ink"
      title={`Back to ${label}`}
    >
      <ChevronRight size={14} className="rotate-180" />
      <span className="max-w-[140px] truncate @max-3xl:hidden">{label}</span>
    </a>
  );
}

export function HerdrBadge({ agent }: { agent: HerdrAgent }) {
  const tone =
    agent.status === "working"
      ? "bg-[#e8f3ea] text-[#24683a] dark:bg-[#1f3424] dark:text-[#9ad7a8]"
      : agent.status === "blocked"
        ? "bg-ginger-wash text-ginger"
        : "bg-side text-soft";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular ${tone}`}
      title={`Live in herdr pane ${agent.pane}${agent.name ? ` (${agent.name})` : ""}`}
    >
      herdr {agent.pane} · {agent.status}
    </span>
  );
}

export function Section({ title, note, wide = false, children }: { title: string; note?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <div className="flex items-baseline gap-3">
        <h3 className="text-[13px] font-semibold text-soft">{title}</h3>
        {note && <span className="text-[12.5px] text-faint">{note}</span>}
      </div>
      <div className={`mt-4 grid ${wide ? "grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4" : "grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3"}`}>{children}</div>
    </section>
  );
}

// One segmented control for every either/or switch: sidebar grouping, Chat | Terminal, Events | Calls.
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
}: {
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  const pad = size === "sm" ? "h-6 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]";
  return (
    <div role="tablist" aria-label={label} className={`flex shrink-0 rounded-[10px] bg-raise ${size === "sm" ? "p-0.5" : "p-1"}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={`flex items-center gap-1.5 rounded-lg font-medium transition-colors duration-150 ${pad} ${
            value === o.value ? "bg-bg text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]" : "text-soft hover:text-ink"
          } disabled:opacity-40`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
