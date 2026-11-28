import DOMPurify from "dompurify";
import { marked } from "marked";

export const home = () => "";

export function shortPath(p = "") {
  return p.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}

export function baseName(p = "") {
  const parts = p.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || p || "~";
}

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
