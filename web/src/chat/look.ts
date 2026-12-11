// The look flags the chat parts share (from look.ts), worked out once.
import { LOOK, NEW_FRAME } from "../lib/look";

// the newer looks: Purple (Paper page b) and the Claude look (page c), which Build with Oracle follows
export const PURPLE = LOOK === "purple";
export const CLAUDE = NEW_FRAME && !PURPLE;
