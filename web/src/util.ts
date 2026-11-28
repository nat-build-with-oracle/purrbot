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

export function markdown(text: string) {
  return DOMPurify.sanitize(marked.parse(text, { async: false }) as string);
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
