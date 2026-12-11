// Folder paths as the page shows them. Kept apart from util.ts (which loads DOMPurify and marked for the browser) so
// bots.ts and the New chat picker can be tested with bun test.
export function shortPath(p: string | null = "") {
  return (p ?? "").replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}

// The end of a folder, the part that tells folders apart: "laris-co/viral-oracle" for a clone in a ghq tree, else
// the last two names. Cards showed the start ("/opt/Code/github.com/laris-co…"), the same on every card, cut off
// right before the part that differs (2026-12-07). The full path goes in the title.
export function pathTail(p = "") {
  const forge = p.match(/\/(?:github\.com|gitlab\.com|codeberg\.org)\/(.+)$/);
  if (forge) return forge[1];
  const short = shortPath(p);
  const parts = short.split("/").filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : short;
}

export function baseName(p = "") {
  const parts = p.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || p || "~";
}
