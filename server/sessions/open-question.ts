// Does a session wait for a person's answer? Claude Code writes the model's question (AskUserQuestion) into the
// transcript a moment before it draws it, and the answer when it is given: a question at the end that has none is open.
import { statSync } from "node:fs";
import { lastLine } from "./last-line";

/** the last message and what follows it: far less than this, but a tool's result can be long */
const LOOK_BACK = 8 * 1024 * 1024;
const WINDOW = 64 * 1024;

type Block = { type?: string; id?: string; name?: string; tool_use_id?: string };
type Line = { type?: string; isSidechain?: boolean; isMeta?: boolean; message?: { id?: string; content?: string | Block[] } };

/** the answer of the last look at a file, good until the file changes */
const looked = new Map<string, { version: string; open: boolean }>();

/** is the last thing in this transcript a question of the model's that nobody has answered? */
export function questionOpen(file: string): boolean {
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st) return false;
  const version = `${st.size}-${st.mtimeMs}`;
  const known = looked.get(file);
  if (known?.version === version) return known.open;
  const open = openIn(file);
  looked.delete(file);
  looked.set(file, { version, open });
  if (looked.size > 500) looked.delete(looked.keys().next().value!);
  return open;
}

function openIn(file: string): boolean {
  const answered = new Set<string>();
  let message: string | undefined; // the model's last one: its blocks stand in lines of their own
  return (
    lastLine(file, (raw) => {
      if (!raw.includes('"message"')) return null; // Claude Code's own notes: mode, last-prompt, ...
      let l: Line;
      try {
        l = JSON.parse(raw);
      } catch {
        return null;
      }
      if (l.isSidechain || l.isMeta || (l.type !== "user" && l.type !== "assistant")) return null;
      const blocks = Array.isArray(l.message?.content) ? l.message.content : [];
      if (l.type === "user") {
        // the results of other tools of the same message may come first; words of a person end the question
        const results = blocks.filter((b) => b.type === "tool_result");
        if (!results.length) return false;
        for (const b of results) if (b.tool_use_id) answered.add(b.tool_use_id);
        return null;
      }
      if (message !== undefined && l.message?.id !== message) return false;
      message = l.message?.id;
      const asks = blocks.find((b) => b.type === "tool_use" && b.name === "AskUserQuestion");
      return asks ? !answered.has(asks.id ?? "") : null;
    }, LOOK_BACK, WINDOW) ?? false
  );
}
