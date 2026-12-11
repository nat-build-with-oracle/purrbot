// The Providers editor: model services Claude Code can talk to instead of Claude, with Z.ai as a preset.
import { Plus, Trash2 } from "lucide-react";
import { type Provider } from "../lib/api";
import { LOOK, NEW_FRAME } from "../lib/look";
import { t } from "../lib/i18n";

// Providers (Nat 2026-11-29: "มันต้องไม่ใช่ .sh แล้วป่ะ"): model services besides Claude, chosen per turn in the composer's
// credentials picker. The key stays in pass: only the entry's NAME is saved. Z.ai is a preset so nobody types a URL.
const ZAI: Provider = { id: "zai", name: "Z.ai (GLM)", baseUrl: "https://api.z.ai/api/anthropic", keyRef: "glm/zai-2", models: { default: "glm-5.4", opus: "glm-5.4", sonnet: "glm-5.4", haiku: "glm-5.3-flash" } };
export function Providers({ list, onChange }: { list: Provider[]; onChange: (l: Provider[]) => void }) {
  const put = (i: number, p: Provider) => onChange(list.map((x, k) => (k === i ? p : x)));
  // the newer looks draw the fields on their field colour
  const cell = !NEW_FRAME
    ? "rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-[12.5px] outline-none"
    : LOOK === "purple"
      ? "min-w-0 rounded-[10px] border border-[#dcddeb] bg-[#fbfbfe] px-2.5 py-1.5 font-mono text-[12px] outline-none focus:border-ginger/50 dark:border-line dark:bg-field"
      : "min-w-0 rounded-[10px] border border-select bg-field px-2.5 py-1.5 font-mono text-[12.5px] outline-none focus:border-hint";
  return (
    <div className="py-4">
      <p className="text-[12.5px] text-faint">
        {t("A provider is a model service Claude Code talks to instead of Claude (an Anthropic-compatible door). Pick it per folder or session in the composer's credentials. The key is read from")}{" "}
        <span className="font-mono">pass</span> {t("when a turn starts; only the entry name is saved here.")}
      </p>
      {list.map((p, i) => (
        <div key={i} className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-line p-3">
          <input className={cell} value={p.name} placeholder={t("Name")} onChange={(e) => put(i, { ...p, name: e.target.value })} />
          <input className={cell} value={p.id} placeholder={t("id (a-z, 0-9, -)")} onChange={(e) => put(i, { ...p, id: e.target.value })} />
          <input className={`${cell} col-span-2`} value={p.baseUrl} placeholder={t("https://… (Anthropic-compatible)")} onChange={(e) => put(i, { ...p, baseUrl: e.target.value })} />
          <input className={cell} value={p.keyRef} placeholder={t("pass entry, e.g. glm/zai-2")} onChange={(e) => put(i, { ...p, keyRef: e.target.value })} />
          <input className={cell} value={p.models?.default ?? ""} placeholder={t("default model")} onChange={(e) => put(i, { ...p, models: { ...p.models, default: e.target.value } })} />
          {(["opus", "sonnet", "haiku"] as const).map((k) => (
            <input key={k} className={cell} value={p.models?.[k] ?? ""} placeholder={`${k} →`} onChange={(e) => put(i, { ...p, models: { ...p.models, [k]: e.target.value } })} />
          ))}
          <button type="button" onClick={() => onChange(list.filter((_, k) => k !== i))} className="flex items-center justify-center gap-1.5 rounded-lg border border-line text-[12.5px] text-soft hover:text-ink">
            <Trash2 size={13} /> {t("Remove")}
          </button>
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        {!list.some((p) => p.id === "zai") && (
          <button type="button" onClick={() => onChange([...list, ZAI])} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink">
            <Plus size={13} /> {t("Add @name", { "@name": "Z.ai (GLM)" })}
          </button>
        )}
        <button type="button" onClick={() => onChange([...list, { id: "", name: "", baseUrl: "https://", keyRef: "", models: {} }])} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink">
          <Plus size={13} /> {t("Add another")}
        </button>
      </div>
    </div>
  );
}
