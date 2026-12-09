// A checkbox drawn, not the native one: some looks paint native inputs solid, as they did the radios before
// DensityPicker drew its own. The real input still does the work: hidden (sr-only) just before the box, it keeps the
// keyboard, screen readers and the label's click, and its focus ring shows around the box. The box takes its colours
// from the look's tokens (styles.css), so every look draws it its own way, light and dark: a quiet border when off, the
// look's fill with its ink for the check mark when on. The box is as tall as one line of the label (18 px) and
// top-aligned, so it sits on the first line even when the label wraps.
import { Check } from "lucide-react";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "checked" | "className" | "children"> & { checked: boolean; className?: string; children?: React.ReactNode };

export function Checkbox({ checked, className = "", children, ...rest }: Props) {
  return (
    <label className={`flex cursor-pointer items-start gap-2 text-[14px] leading-[18px] ${className}`}>
      <input {...rest} type="checkbox" checked={checked} className="peer sr-only" />
      <span aria-hidden className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ginger-fill ${checked ? "border-ginger-fill bg-ginger-fill text-ginger-ink" : "border-faint"}`}>
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      {children}
    </label>
  );
}
