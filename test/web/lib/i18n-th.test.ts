// The Thai catalog (web/src/lib/i18n.th.ts) stays in step with the pages (#54): every key the source passes to t()
// has a Thai entry, every entry still has its key in the source, and each translation keeps the same @placeholders.
// Keys are read from the source as text: the first argument of t("…") / t('…'), the singular and plural words passed
// to the count(n, "@n x", "@n xs") helpers, and the herdr agent states shown through t(agent.status). Read only.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { TH } from "../../../web/src/lib/i18n.th";
import { translate } from "../../../web/src/lib/i18n";

const root = join(import.meta.dir, "..", "..", "..", "web", "src");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !f.startsWith("i18n") ? [p] : [];
  });

const DQ = String.raw`"((?:[^"\\\n]|\\.)*)"`;
const SQ = String.raw`'((?:[^'\\\n]|\\.)*)'`;
const unq = (dq?: string, sq?: string) => (dq !== undefined ? JSON.parse(`"${dq}"`) : sq!.replace(/\\(.)/g, "$1"));

const keys = new Set<string>(["working", "blocked", "idle", "done"]); // t(agent.status) in components/ui.tsx
for (const f of files(root)) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])t\(\s*(?:${DQ}|${SQ})`, "g"))) keys.add(unq(m[1], m[2]));
  for (const m of src.matchAll(new RegExp(String.raw`(?<![\w.$])count\([^,()]+(?:\([^()]*\))?[^,()]*,\s*${DQ},\s*${DQ}`, "g"))) (keys.add(unq(m[1])), keys.add(unq(m[2])));
}
const ph = (s: string) => [...s.matchAll(/@[A-Za-z_]\w*/g)].map((m) => m[0]).sort().join(" ");

describe("Thai catalog", () => {
  test("the source has the keys it is checked against", () => {
    expect(keys.size).toBeGreaterThan(1000);
    expect(keys.has("New chat")).toBe(true);
    expect(keys.has("@n more live cards")).toBe(true);
  });
  test("every key in the source has a Thai entry", () => {
    expect([...keys].filter((k) => !(k in TH))).toEqual([]);
  });
  test("every Thai entry still has its key in the source", () => {
    expect(Object.keys(TH).filter((k) => !keys.has(k))).toEqual([]);
  });
  test("each translation keeps the same @placeholders", () => {
    expect(Object.entries(TH).filter(([k, v]) => ph(k) !== ph(v)).map(([k]) => k)).toEqual([]);
  });
  test("no entry is empty", () => {
    expect(Object.entries(TH).filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });
  test("translate() reads the catalog", () => {
    expect(translate("th", "New chat")).toBe(TH["New chat"]);
    expect(translate("en", "New chat")).toBe("New chat");
  });
});
