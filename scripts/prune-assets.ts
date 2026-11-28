// Remove built chunks that the current index.html does not name and that are older than a week.
// Old chunks are kept that long so a tab opened before a rebuild can still load its lazy views.
import { readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const dist = join(import.meta.dir, "..", "dist");
const assets = join(dist, "assets");
const html = readFileSync(join(dist, "index.html"), "utf8");
const live = new Set([...html.matchAll(/assets\/([^"']+)/g)].map((m) => m[1]));
const WEEK = 7 * 24 * 3600 * 1000;
let removed = 0;
for (const f of readdirSync(assets)) {
  if (live.has(f)) continue;
  if (Date.now() - statSync(join(assets, f)).mtimeMs < WEEK) continue;
  unlinkSync(join(assets, f));
  removed++;
}
console.log(`prune-assets: kept ${readdirSync(assets).length}, removed ${removed}`);
