// Turn SDK blocks (history or live) into the items the chat view draws.
import type { Block, HistoryMessage } from "./api";

export type Item =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string; live?: boolean }
  | { kind: "thinking"; id: string; text: string; live?: boolean }
  | { kind: "tool"; id: string; name: string; input: unknown; result?: string; isError?: boolean; images?: string[] }
  | { kind: "image"; id: string; src: string | null; note?: string; mine: boolean }
  | { kind: "meta"; id: string; text: string; tone?: "error" }
  | { kind: "recall"; id: string; ms: number; hits: { where: string; score: number; text: string }[] }
  | { kind: "approval"; id: string; tool: string; input: unknown; state: "waiting" | "allowed" | "denied"; forAdmin?: boolean };

let seq = 0;
const nid = () => `i${++seq}`;

// Claude Code wraps some user-side content (command echoes, reminders) in tags; keep the human text.
function cleanUser(text: string) {
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .replace(/<command-(name|message|args)>([\s\S]*?)<\/command-\1>/g, (_m, k, v) => (k === "name" ? v : ""))
    .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/g, "")
    .trim();
}

export function addBlocks(items: Item[], role: string, blocks: Block[]): Item[] {
  const out = items.slice();
  for (const b of blocks) {
    if (b.type === "text" && "text" in b && b.text) {
      if (role === "user") {
        const text = cleanUser(b.text);
        if (text) out.push({ kind: "user", id: nid(), text });
      } else {
        const last = out[out.length - 1];
        if (last?.kind === "assistant" && !last.live) out[out.length - 1] = { ...last, text: `${last.text}\n\n${b.text}` };
        else out.push({ kind: "assistant", id: nid(), text: b.text });
      }
    } else if (b.type === "thinking" && "text" in b && b.text) {
      out.push({ kind: "thinking", id: nid(), text: b.text });
    } else if (b.type === "tool_use" && "name" in b) {
      out.push({ kind: "tool", id: ("id" in b && b.id) || nid(), name: b.name ?? "tool", input: "input" in b ? b.input : undefined });
    } else if (b.type === "image" && "src" in b) {
      out.push({ kind: "image", id: nid(), src: b.src ?? null, note: "note" in b ? b.note : undefined, mine: role === "user" });
    } else if (b.type === "tool_result" && "toolUseId" in b) {
      const i = out.findIndex((x) => x.kind === "tool" && x.id === b.toolUseId);
      const images = ("images" in b ? (b.images ?? []) : []).map((x) => x.src).filter((x): x is string => Boolean(x));
      if (i >= 0) out[i] = { ...(out[i] as Extract<Item, { kind: "tool" }>), result: b.text ?? "", isError: b.isError, images };
    }
  }
  return out;
}

export function fromHistory(messages: HistoryMessage[]): Item[] {
  let items: Item[] = [];
  for (const m of messages) {
    // a saved recall (server: brain.ts loadRecall) goes back where it was shown live
    const r = (m as { recall?: { ms: number; hits: { where: string; score: number; text: string }[] } }).recall;
    if ((m.role as string) === "recall" && r) items = [...items, { kind: "recall", id: nid(), ms: r.ms, hits: r.hits }];
    else items = addBlocks(items, m.role, m.blocks);
  }
  return items;
}

export function lastModel(messages: HistoryMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].model) return messages[i].model;
  return undefined;
}

// The one-line summary of a tool call: the argument a reader looks for first.
export function toolSummary(name: string, input: unknown): string {
  const o = (input ?? {}) as Record<string, unknown>;
  const pick = o.command ?? o.file_path ?? o.path ?? o.pattern ?? o.url ?? o.query ?? o.description ?? o.prompt;
  if (typeof pick === "string") return pick.split("\n")[0].slice(0, 160);
  const s = JSON.stringify(input ?? "");
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}
