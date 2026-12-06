// The message box under a conversation: its state, uploads and send; the look decides which markup draws it.
import { upload } from "../api";
import { useEffect, useRef, useState } from "react";
import { CLAUDE, PURPLE } from "./look";
import { type ComposerFile, type ComposerProps } from "./composerTypes";
import { ComposerNewLook } from "./ComposerNewLook";
import { ComposerClassic } from "./ComposerClassic";

export function Composer(props: ComposerProps) {
  const { onSend, disabledReason, args, attach = "blocks", queued = [], terminal = false } = props;
  const [showArgs, setShowArgs] = useState(Boolean(args));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ComposerFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const addFiles = async (list: File[]) => {
    for (const f of list) {
      setUploading((n) => n + 1);
      setUploadError(null);
      try {
        const a = await upload(f);
        if (attach === "path") setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${a.path} `);
        else setFiles((xs) => [...xs, { ...a, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }]);
      } catch (e) {
        setUploadError(`${f.name}: ${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const send = () => {
    const t = text.trim();
    if ((!t && !files.length) || disabledReason || uploading) return;
    onSend(t || "(see attachment)", files.map((f) => ({ path: f.path, mediaType: f.mediaType })));
    setText("");
    setFiles([]);
  };

  const view = { ...props, attach, queued, terminal, showArgs, setShowArgs, text, setText, files, setFiles, uploading, uploadError, picker, ta, addFiles, send };
  // ---- the newer looks (Paper designs b · 02/03 and c · 03/05); Classic keeps the markup in ComposerClassic ----
  if (PURPLE || CLAUDE) return <ComposerNewLook {...view} />;
  return <ComposerClassic {...view} />;
}
