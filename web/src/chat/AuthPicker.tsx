// The credentials picker of the composer (server env, folder .envrc, maw tokens, providers).
import { KeyRound } from "lucide-react";
import { type AuthOptions } from "../lib/api";
import { t } from "../lib/i18n";
import { Picker } from "../components/ui";

// Which credentials the Claude Code process gets: the server's own env, the folder's .envrc (direnv),
// or one of the `maw token` names kept in pass under claude/. Values never reach the browser.
// where a turn really goes, said in words: a gateway host ("api.z.ai") or Claude itself (null = its own login)
const dest = (gateway: string | null | undefined) => (gateway ? (gateway.includes("z.ai") ? t("Z.ai (GLM)") : gateway) : t("Claude"));

export function AuthPicker({ value, options, onChange, buttonClass, labelClass }: { value: string; options: AuthOptions; onChange: (a: string) => void; buttonClass?: string; labelClass?: string }) {
  const f = options.folder;
  const folderLabel =
    f.status === "allowed"
      ? f.token
        ? t("Folder .envrc (@token)", { "@token": f.token })
        : f.hasClaudeAuth
          ? t("Folder .envrc")
          : t("Folder .envrc (no token)")
      : f.status === "blocked"
        ? t("Folder .envrc (blocked)")
        : null;
  const serverTo = dest(options.server.gateway);
  const folderTo = dest(f.gateway);
  const serverLabel = t("Server env → @dest", { "@dest": serverTo });
  const label =
    value === "server"
      ? serverLabel
      : value === "folder"
        ? t("@folder → @dest", { "@folder": folderLabel ?? t("Folder .envrc"), "@dest": folderTo })
        : value.startsWith("provider:")
          ? (options.providers ?? []).find((p) => `provider:${p.id}` === value)?.name ?? value.slice(9)
          : t("Claude · @name", { "@name": value.slice(6) });
  return (
    <Picker
      className="shrink"
      ariaLabel={t("Credentials")}
      title={buttonClass ? t("Credentials: @label", { "@label": label }) : (f.message ?? t("Credentials for this folder, and where its turns go"))}
      icon={<KeyRound size={buttonClass ? 15 : 13} strokeWidth={buttonClass ? 1.8 : 2} />}
      width={330}
      value={value}
      onChange={onChange}
      buttonClass={buttonClass}
      chevron={buttonClass ? false : 12}
      label={buttonClass ? "" : label}
      labelClass={labelClass}
      options={[
        { value: "server", label: serverLabel, hint: options.server.gateway ?? undefined, note: t("The environment purrbot itself started with") },
        ...(folderLabel
          ? [{ value: "folder", label: t("@folder → @dest", { "@folder": folderLabel, "@dest": folderTo }), disabled: f.status === "blocked", note: f.status === "blocked" ? t("Run direnv allow in the folder first") : f.hasClaudeAuth && !f.gateway ? t("This folder's own Claude login; the server's gateway is dropped") : t("This folder's .envrc, through direnv") }]
          : []),
        ...options.tokens.map((name) => ({ value: `token:${name}`, label: t("Claude · @name", { "@name": name }), group: t("maw tokens"), note: t("A Claude subscription token from pass; the server's gateway is dropped") })),
        ...(options.providers ?? []).map((p) => ({ value: `provider:${p.id}`, label: p.name, hint: p.host, group: t("Providers"), note: t("Settings → Providers: its own door, key from pass, its own models") })),
      ]}
    />
  );
}
