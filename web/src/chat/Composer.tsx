// The message box under a conversation: its state, uploads and send. One markup in every look (Nat 2026-12-08: one UX
// in every look); the newer looks had their own (ComposerNewLook) until then.
import { upload } from "../lib/api";
import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { type ComposerFile, type ComposerProps } from "./composerTypes";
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
        if (attach === "path") setText((cur) => `${cur}${cur && !cur.endsWith(" ") ? " " : ""}${a.path} `);
        else setFiles((xs) => [...xs, { ...a, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }]);
      } catch (e) {
        setUploadError(t("@file: @error", { "@file": f.name, "@error": (e as Error).message }));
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
    const draft = text.trim();
    if ((!draft && !files.length) || disabledReason || uploading) return;
    onSend(draft || "(see attachment)", files.map((f) => ({ path: f.path, mediaType: f.mediaType })));
    setText("");
    setFiles([]);
  };

  const view = { ...props, attach, queued, terminal, showArgs, setShowArgs, text, setText, files, setFiles, uploading, uploadError, picker, ta, addFiles, send };
  return <ComposerClassic {...view} />;
}
