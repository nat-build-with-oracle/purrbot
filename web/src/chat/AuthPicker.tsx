// The credentials picker of the composer (server env, folder .envrc, maw tokens, providers).
import { KeyRound } from "lucide-react";
import { type AuthOptions } from "../api";
import { Picker } from "../ui";

// Which credentials the Claude Code process gets: the server's own env, the folder's .envrc (direnv),
// or one of the `maw token` names kept in pass under claude/. Values never reach the browser.
// where a turn really goes, said in words: a gateway host ("api.z.ai") or Claude itself (null = its own login)
const dest = (gateway: string | null | undefined) => (gateway ? (gateway.includes("z.ai") ? "Z.ai (GLM)" : gateway) : "Claude");

export function AuthPicker({ value, options, onChange, buttonClass, labelClass }: { value: string; options: AuthOptions; onChange: (a: string) => void; buttonClass?: string; labelClass?: string }) {
  const f = options.folder;
  const folderLabel =
    f.status === "allowed"
      ? `Folder .envrc${f.token ? ` (${f.token})` : f.hasClaudeAuth ? "" : " (no token)"}`
      : f.status === "blocked"
        ? "Folder .envrc (blocked)"
        : null;
  const serverTo = dest(options.server.gateway);
  const folderTo = dest(f.gateway);
  const label =
    value === "server"
      ? `Server env → ${serverTo}`
      : value === "folder"
        ? `${folderLabel ?? "Folder .envrc"} → ${folderTo}`
        : value.startsWith("provider:")
          ? (options.providers ?? []).find((p) => `provider:${p.id}` === value)?.name ?? value.slice(9)
          : `Claude · ${value.slice(6)}`;
  return (
    <Picker
      className="shrink"
      ariaLabel="Credentials"
      title={buttonClass ? `Credentials: ${label}` : (f.message ?? "Credentials for this folder, and where its turns go")}
      icon={<KeyRound size={buttonClass ? 15 : 13} strokeWidth={buttonClass ? 1.8 : 2} />}
      width={330}
      value={value}
      onChange={onChange}
      buttonClass={buttonClass}
      chevron={buttonClass ? false : 12}
      label={buttonClass ? "" : label}
      labelClass={labelClass}
      options={[
        { value: "server", label: `Server env → ${serverTo}`, hint: options.server.gateway ?? undefined, note: "The environment purrbot itself started with" },
        ...(folderLabel
          ? [{ value: "folder", label: `${folderLabel} → ${folderTo}`, disabled: f.status === "blocked", note: f.status === "blocked" ? "Run direnv allow in the folder first" : f.hasClaudeAuth && !f.gateway ? "This folder's own Claude login; the server's gateway is dropped" : "This folder's .envrc, through direnv" }]
          : []),
        ...options.tokens.map((t) => ({ value: `token:${t}`, label: `Claude · ${t}`, group: "maw tokens", note: "A Claude subscription token from pass; the server's gateway is dropped" })),
        ...(options.providers ?? []).map((p) => ({ value: `provider:${p.id}`, label: p.name, hint: p.host, group: "Providers", note: "Settings → Providers: its own door, key from pass, its own models" })),
      ]}
    />
  );
}
