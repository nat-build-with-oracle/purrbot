// A message body from Claude Code (assistant text, thinking, tool calls, tool results, images) cut into the small
// blocks a page or the CLI draws: the "blocks" of the assistant / user TurnEvents. Used by the full server's turn
// (app.ts) and by purrbot-lite's direct turn (server/lite/turn.ts), so both streams carry the same shape.

/** one content block as Claude Code writes it (only the fields read here) */
export type RawBlock = { type: string; text?: string; name?: string; input?: unknown; content?: unknown; thinking?: string; id?: string; tool_use_id?: string; is_error?: boolean };
/** an image as Claude Code writes it */
export type RawImage = { source?: { type?: string; media_type?: string; data?: string } };

// Turn an Anthropic message body into small blocks the page can draw.
export function blocks(message: unknown): RawBlock[] {
  const content = (message as { content?: unknown })?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.map((b: RawBlock) => {
    if (b.type === "text") return { type: "text", text: b.text };
    if (b.type === "thinking") return { type: "thinking", text: b.thinking };
    if (b.type === "tool_use") return { type: "tool_use", id: b.id, name: b.name, input: b.input };
    if (b.type === "image") return imageBlock(b as unknown as RawImage);
    if (b.type === "tool_result") {
      const c = b.content;
      const images = Array.isArray(c) ? c.filter((x: RawBlock) => x.type === "image").map((x) => imageBlock(x as never)).filter((x) => x.src) : [];
      const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: RawBlock) => x.text ?? "").join("\n") : "";
      return { type: "tool_result", toolUseId: b.tool_use_id, isError: Boolean(b.is_error), text: text.slice(0, 4000), images };
    }
    return { type: b.type };
  });
}

// An image block for the page: a data URL when small enough to inline (4 MB of base64), else a note.
export function imageBlock(b: RawImage) {
  const src = b.source;
  if (src?.type === "base64" && src.data && src.data.length < 4 * 1024 * 1024)
    return { type: "image", src: `data:${src.media_type ?? "image/png"};base64,${src.data}` };
  return { type: "image", src: null, note: src?.type === "base64" ? "image too large to show" : "image" };
}
