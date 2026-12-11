// Settings > This browser > Density, drawn like Gmail's (Nat 2026-12-09): a radio per density, its name, and a small
// picture of list rows at that spacing. A pick applies at once, with no reload: only CSS variables change (styles.css).
import { useState } from "react";
import { DENSITIES, getDensity, setDensity, type Density } from "../lib/look";
import { t } from "../lib/i18n";

export function DensityPicker() {
  const [on, setOn] = useState<Density>(getDensity);
  const pick = (d: Density) => {
    setDensity(d);
    setOn(d);
  };
  return (
    <div role="radiogroup" aria-label={t("Density")} className="flex w-full max-w-[420px] flex-col gap-1">
      {DENSITIES.map((d) => (
        <label key={d.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${on === d.id ? "bg-raise" : "hover:bg-raise/50"}`}>
          <input type="radio" name="density" checked={on === d.id} onChange={() => pick(d.id)} className="peer sr-only" />
          {/* drawn, not the native radio: some looks paint native inputs solid */}
          <span aria-hidden className={`grid size-[18px] shrink-0 place-items-center rounded-full border-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ginger-fill ${on === d.id ? "border-ginger-fill" : "border-faint"}`}>
            {on === d.id && <span className="size-2 rounded-full bg-ginger-fill" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] leading-[18px]">{d.name}</span>
            <span className="block text-[12px] leading-4 text-faint">{d.note}</span>
          </span>
          <Rows lines={d.lines} />
        </label>
      ))}
    </div>
  );
}

// The picture: a small card holding the rows, more of them the denser it is
function Rows({ lines }: { lines: number }) {
  return (
    <span aria-hidden className="flex h-10 w-[72px] shrink-0 flex-col justify-evenly rounded-md border border-line bg-bg px-1.5">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="flex items-center gap-1">
          <span className="size-1 shrink-0 rounded-[1px] border border-faint" />
          <span className="h-[2px] flex-1 rounded-full bg-line" />
        </span>
      ))}
    </span>
  );
}
