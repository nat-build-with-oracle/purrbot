// The Composer's props, and what its two looks receive from it (props plus its state and handlers).
import type { Dispatch, RefObject, SetStateAction } from "react";
import { type Attachment, type AuthOptions, type ModelOption, type Permission } from "../lib/api";

export type ComposerProps = {
head?: React.ReactNode; // the newer looks: the bot picker (New chat) or chip shown in place of the folder
headNote?: string; // Purple: the note at the right of the top row ("live in herdr")
aside?: React.ReactNode; // the Claude look: a quiet action at the right end of the line under the box
machine?: string | null; // the Claude look: "Runs in <folder> on <machine>"
terminal?: boolean; // the Terminal view's draft box (the Claude look: one row and "Send to terminal")
status?: React.ReactNode;
folder: string;
folderEditable: boolean;
onFolder: (f: string) => void;
onChangeFolder?: () => void; // Classic New chat: the folder row opens the picker above (chat/NewChatPick.tsx) instead of a path box
model?: string;
busy: boolean;
disabledReason?: string;
placeholder: string;
onSend: (text: string, attachments?: { path: string; mediaType: string }[]) => void;
onStop: () => void;
auth?: string;
authOptions?: AuthOptions | null;
onAuth?: (a: string) => void;
models?: ModelOption[] | null;
modelChoice?: string;
onModel?: (m: string) => void;
args?: string;
onArgs?: (a: string) => void;
attach?: "blocks" | "path"; // chat: images as content blocks; terminal: the staged path typed into the draft (Heeler)
queued?: string[]; // messages waiting for the running turn to end
onUnqueue?: (i: number) => void;
permission?: Permission;
onPermission?: (p: Permission) => void;
footer?: React.ReactNode; // a line of session actions under the composer (herdr)
engine?: string; // "" = Settings' engine; pool | oneshot | cli | omp, or an engine plugin's id
onEngine?: (e: string) => void; // absent: fixed (an omp or engine-plugin session stays on its engine)
};

export type ComposerFile = Attachment & { preview?: string };
export type ComposerView = Omit<ComposerProps, "attach" | "queued" | "terminal"> & {
  attach: "blocks" | "path";
  queued: string[];
  terminal: boolean;
  showArgs: boolean;
  setShowArgs: Dispatch<SetStateAction<boolean>>;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  files: ComposerFile[];
  setFiles: Dispatch<SetStateAction<ComposerFile[]>>;
  uploading: number;
  uploadError: string | null;
  picker: RefObject<HTMLInputElement | null>;
  ta: RefObject<HTMLTextAreaElement | null>;
  addFiles: (list: File[]) => Promise<void>;
  send: () => void;
};
