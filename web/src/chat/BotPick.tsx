// New chat's bot picker in the newer looks (or a folder box).
import { Folder, X } from "lucide-react";
import { useState } from "react";
import { shortPath } from "../util";
import { Picker } from "../ui";
import { BotAvatar } from "../identity";
import { PURPLE } from "./look";

// New chat in the newer looks: which bot the session starts in (b · 02: the composer's top row; c · 03: a chip).
// "Another folder…" turns it into a path box, as the older folder field was.
export type PickBot = { id?: string; name: string; cwd: string; live?: boolean };
export function BotPick({ bots, folder, onPick, onFolder }: { bots: PickBot[]; folder: string; onPick: (b: PickBot) => void; onFolder: (f: string) => void }) {
  const cur = bots.find((b) => b.cwd === folder);
  const [typing, setTyping] = useState(() => !bots.length || (Boolean(folder) && !cur));
  if (typing || !bots.length)
    return (
      <div className={PURPLE ? "flex min-w-0 flex-1 items-center gap-2.5" : "flex h-8 min-w-0 max-w-[300px] flex-1 items-center gap-2 rounded-[9px] border border-select pr-1 pl-2"}>
        <Folder size={PURPLE ? 18 : 15} strokeWidth={1.8} className="shrink-0 text-soft" />
        <input
          value={folder}
          onChange={(e) => onFolder(e.target.value)}
          placeholder="~/path/to/project"
          aria-label="Project folder for the new session"
          className={`min-w-0 flex-1 bg-transparent font-mono text-ink outline-none placeholder:text-faint ${PURPLE ? "text-[13px] leading-4" : "text-[12.5px]"}`}
        />
        {bots.length > 0 && (
          <button type="button" onClick={() => setTyping(false)} aria-label="Pick a bot instead" title="Pick a bot instead" className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:text-ink">
            <X size={13} />
          </button>
        )}
      </div>
    );
  const OTHER = "\u0000folder";
  return (
    <Picker
      ariaLabel="Bot"
      title="Which bot the new session runs in (its folder)"
      align="left"
      width={300}
      value={cur?.cwd ?? ""}
      onChange={(v) => (v === OTHER ? setTyping(true) : onPick(bots.find((b) => b.cwd === v)!))}
      icon={cur ? <BotAvatar of={cur.cwd} size={18} /> : <Folder size={16} strokeWidth={1.8} className="text-soft" />}
      label={cur?.name ?? "Pick a bot"}
      buttonClass={
        PURPLE
          ? "flex min-w-0 items-center gap-2.5 rounded-md text-[15px] leading-[18px] font-medium text-ink"
          : "flex h-8 min-w-0 items-center gap-2 rounded-[9px] border border-select pr-2.5 pl-2 text-[13.5px] leading-4 font-medium text-ink hover:bg-select"
      }
      chevron={PURPLE ? 13 : 11}
      options={[
        ...bots.map((b) => ({ value: b.cwd, label: b.name, hint: b.live ? "live" : undefined, note: shortPath(b.cwd) })),
        { value: OTHER, label: "Another folder…", note: "Type a path on this computer" },
      ]}
    />
  );
}
