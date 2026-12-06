// Build one hosted site (a = Classic, b = Purple, c = Claude look) into site-dist/<site>, never dist/ (the running
// server serves that). b and c get the Siamese icons. The bundle is public: the build fails on any IP, tailnet name,
// port or home path in it.
//   bun scripts/build-site.ts b && bunx wrangler deploy -c deploy/wrangler.b.json
import { $ } from "bun";

const site = process.argv[2] ?? "";
if (!/^[abc]$/.test(site)) {
  console.error("usage: bun scripts/build-site.ts <a|b|c>");
  process.exit(2);
}
const out = `site-dist/${site}`;
await $`bunx vite build --outDir ../${out} --emptyOutDir`.env({ ...process.env, VITE_SITE: site });
if (site !== "a") await $`cp web/site-icons/siamese/purrbot.png web/site-icons/siamese/favicon.png web/site-icons/siamese/apple-touch-icon.png ${out}/`;
const leak = "100\\.[0-9]+\\.[0-9]+\\.[0-9]+|192\\.168\\.[0-9.]+|ts\\.net|:4747|:4748|/opt/|/Users/";
const hits = (await $`rg -o --no-filename ${leak} ${out}`.nothrow().text()).trim();
if (hits) {
  console.error(`private-looking strings in ${out}, not deploying:\n${hits.split("\n").slice(0, 10).join("\n")}`);
  process.exit(1);
}
console.log(`${out} ready (privacy check: clean)`);
