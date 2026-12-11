import DOMPurify from "dompurify";
import { remoteSrc } from "./remote";
export { remoteSrc };
import { marked } from "marked";
import { t } from "./i18n";

export const home = () => "";

export { baseName, pathTail, shortPath } from "./paths";

// "1 agent", "3 agents": counts read as words, never "1 agents"
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return t("now");
  // unit letters as their own keys: a placeholder name would swallow a letter written right after it ("@nm")
  if (s < 3600) return `${Math.floor(s / 60)}${t("m")}`;
  if (s < 86400) return `${Math.floor(s / 3600)}${t("h")}`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}${t("d")}`;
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
// a remote image in an answer loads when someone reads it: a beacon to whoever wrote it there (review 4 #3, a bot
// answer in a user's chat that an admin opens). So images load only from this server, data: and blob:; any other
// becomes a plain link, and nothing else in an answer fetches on its own (no style, srcset, poster, media tags).
DOMPurify.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName !== "img") return;
  const el = node as Element;
  const src = el.getAttribute("src") ?? "";
  if (!src || !remoteSrc(src)) return;
  const a = el.ownerDocument.createElement("a");
  a.setAttribute("href", src);
  a.textContent = `[${el.getAttribute("alt") || "image"}: ${src}]`;
  el.replaceWith(a);
});
// breaks: a single newline is a line break (what people type in the composer, and pasted reports)
export function markdown(text: string, opts: { breaks?: boolean } = {}) {
  return DOMPurify.sanitize(marked.parse(text, { async: false, gfm: true, breaks: Boolean(opts.breaks) }) as string, {
    FORBID_ATTR: ["style", "srcset", "poster", "background"],
    FORBID_TAGS: ["video", "audio", "source", "track", "picture", "object", "embed", "iframe", "link", "meta"],
  });
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function resumeCommand(cwd: string | null | undefined, sessionId: string) {
  const dir = cwd ? `cd '${cwd.replace(/'/g, "'\\''")}' && ` : "";
  return `${dir}claude --resume ${sessionId}`;
}
