// Settings > People > Sign-in (admins): how people get in (server/http/signin.ts), the e-mails a sign-in plugin makes
// admin, and each sign-in plugin: a redirect one (Google) with the addresses to register at its provider, a proxy one
// (tailnet logins, server/http/signin-proxy.ts) with nothing to register. The server refuses a mode that would lock
// out the person who asks (409), and says why; this card shows that answer.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { t } from "../lib/i18n";
import { setSignin, type Signin, type SigninMode, type SigninPluginRow } from "../lib/people";
import { Tick } from "../workspace/WorkspaceControls";
import { cBox, CCard, CRow } from "./parts";

const btn = "h-[34px] shrink-0 rounded-[9px] border border-line px-3 text-[13.5px] leading-[18px] hover:bg-raise disabled:opacity-50";
const faint = "text-[12.5px] leading-4 text-faint";

// the note beside a sign-in plugin's name; the one proxy provider purrbot checks is the tailnet (signin-proxy.ts)
const pluginNote = (p: SigninPluginRow) =>
  p.kind === "proxy"
    ? p.on
      ? t("On: people on this tailnet come in by their tailnet login.")
      : t("Off: a tailnet login gets the sign-in page. Turn it on in Plugins.")
    : p.ready
      ? t("Its button is on the sign-in page.")
      : p.on
        ? t("On, but not set up: fill in its settings in Plugins.")
        : t("Off: turn it on in Plugins.");

export function SigninCard({ st, onSaved, onError }: { st: Signin; onSaved: (s: Signin) => void; onError: (e: string | null) => void }) {
  const [email, setEmail] = useState("");
  const save = (b: { mode?: SigninMode; admins?: string[] }) =>
    setSignin(b)
      .then((s) => (onError(null), onSaved(s)))
      .catch((e: Error) => onError(e.message));
  const MODES: { id: SigninMode; name: string; short: string }[] = [
    { id: "owner", name: t("Owner only"), short: t("No sign-in page: only the owner's ways in, as before roles.") },
    { id: "nopassword", name: t("No password"), short: t("Google, passkeys, tailnet logins and API tokens. No passwords, no invite links.") },
    { id: "everything", name: t("Everything"), short: t("Also name and password, and invite links. The default.") },
  ];
  const fixed = st.from === "env";
  return (
    <CCard>
      <CRow label={t("How people get in")} note={t("This computer, a paired device and the tailnet owner get in in every mode.")}>
        <div role="radiogroup" aria-label={t("How people get in")} className="flex flex-col gap-2.5">
          {MODES.map((m) => (
            <label key={m.id} className={`flex items-start gap-2.5 ${fixed ? "opacity-60" : "cursor-pointer"}`}>
              <input type="radio" name="signin-mode" disabled={fixed} checked={st.mode === m.id} onChange={() => save({ mode: m.id })} className="peer sr-only" />
              <Tick kind="radio" on={st.mode === m.id} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[14px] leading-4 font-medium">{m.name}</span>
                <span className="text-[12.5px] leading-4 text-faint">{m.short}</span>
              </span>
            </label>
          ))}
          {fixed && <p className="text-[12.5px] leading-4 text-faint">{t("Set by PURRBOT_SIGNIN where purrbot starts: change it there.")}</p>}
        </div>
      </CRow>
      <CRow label={t("Admins by e-mail")} note={t("These come in as admins the first time they sign in with Google. Anyone else waits for approval above.")}>
        <form className="flex w-full flex-wrap gap-2" onSubmit={(e) => (e.preventDefault(), email.trim() && save({ admins: [...st.admins, email.trim()] }).then(() => setEmail("")))}>
          <input type="email" aria-label={t("E-mail")} placeholder="name@example.com" autoCapitalize="none" className={`${cBox(false)} min-w-[200px] flex-1 px-3`} value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className={btn} disabled={!email.trim()}>
            {t("Add")}
          </button>
        </form>
        {st.admins.map((a) => (
          <div key={a} className="flex w-full items-center justify-between gap-2 text-[13px]">
            <span>{a}</span>
            <button type="button" aria-label={t("Remove")} title={t("Remove")} className={btn} onClick={() => save({ admins: st.admins.filter((x) => x !== a) })}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </CRow>
      {st.plugins.map((p) => (
        <CRow key={p.id} label={p.name} note={pluginNote(p)}>
          {p.kind === "proxy" ? (
            <p className={faint}>
              {t("No button and nothing to register: Tailscale names the person on every request. A new login waits for an admin's approval, except under Owner only. The tailnet owner is admin with it on or off.")}
            </p>
          ) : (
            <>
              <p className={faint}>{t("Redirect URIs to register at the provider:")}</p>
              {p.waysBack.map((w) => (
                <input key={w} readOnly aria-label={t("Redirect URI")} className={`${cBox(false, true)} w-full px-3`} value={w} onFocus={(e) => e.target.select()} />
              ))}
            </>
          )}
          <a href="#/settings?s=plugins" className="text-[13px] leading-4 text-ginger underline-offset-2 hover:underline">
            {t("Open Plugins")}
          </a>
        </CRow>
      ))}
    </CCard>
  );
}
