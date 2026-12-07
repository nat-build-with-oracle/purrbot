import DOMPurify from "dompurify";
import { marked } from "marked";

export const home = () => "";

export function shortPath(p = "") {
  return p.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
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

// "1 agent", "3 agents": counts read as words, never "1 agents"
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

marked.setOptions({ gfm: true, breaks: true });

// links open in a new tab and never get the opener (the app stays where it is)
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});
// breaks: a single newline is a line break (what people type in the composer, and pasted reports)
export function markdown(text: string, opts: { breaks?: boolean } = {}) {
  return DOMPurify.sanitize(marked.parse(text, { async: false, gfm: true, breaks: Boolean(opts.breaks) }) as string);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function resumeCommand(cwd: string | undefined, sessionId: string) {
  const dir = cwd ? `cd '${cwd.replace(/'/g, "'\\''")}' && ` : "";
  return `${dir}claude --resume ${sessionId}`;
}
