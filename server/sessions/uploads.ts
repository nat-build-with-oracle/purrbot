// Attachments (Heeler's "Add": stage the file, then hand the agent a path or the image itself).
// Files land in ~/.cache/purrbot/uploads; the chat sends images and PDFs as content blocks,
// the terminal gets the path typed into the draft.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export const UPLOADS = process.env.PURRBOT_UPLOADS || join(homedir(), ".cache", "purrbot", "uploads");
const MAX = 20 * 1024 * 1024;
const IMAGE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export type Attachment = { path: string; mediaType: string; name: string; size: number };

// q: the route's query (?name=&type=)
export async function saveUpload(req: Request, q: { name?: string; type?: string }): Promise<Attachment> {
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length) throw new Error("empty upload");
  if (buf.length > MAX) throw new Error("file over 20 MB");
  const name = (q.name || "file").replace(/[^\w.-]+/g, "_").slice(-80);
  const mediaType = (q.type || "application/octet-stream").slice(0, 100);
  if (!existsSync(UPLOADS)) mkdirSync(UPLOADS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const path = join(UPLOADS, `${stamp}-${Math.random().toString(36).slice(2, 7)}-${name}`);
  writeFileSync(path, buf);
  return { path, mediaType, name, size: buf.length };
}

// Only files purrbot staged itself may be read back (no path tricks).
function staged(path: string) {
  return path.startsWith(`${UPLOADS}/`) && !path.includes("..") && existsSync(path);
}

// Content blocks for one user turn: images and PDFs inline, anything else named by path.
export function contentFor(text: string, attachments: { path: string; mediaType: string }[]) {
  const blocks: Record<string, unknown>[] = [];
  const paths: string[] = [];
  for (const a of attachments.slice(0, 10)) {
    if (!staged(a.path)) continue;
    const data = readFileSync(a.path).toString("base64");
    if (IMAGE.has(a.mediaType)) blocks.push({ type: "image", source: { type: "base64", media_type: a.mediaType, data } });
    else if (a.mediaType === "application/pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
    else paths.push(a.path);
  }
  const note = paths.length ? `\n\nAttached files: ${paths.map((p) => `${p} (${basename(p)})`).join(", ")}` : "";
  blocks.push({ type: "text", text: text + note });
  return blocks;
}
