// Settings > People (admins) and Settings > Account (anyone who is a person in users.json).
//   People: who waits for approval (approve as user / admin, or block), everyone else (role, block, a new password
//   link), an invite link with its QR code, the permission mode every user's turn runs in, and how people get in
//   (Signin.tsx: the sign-in mode, admins by e-mail, Google sign-in).
//   Account: my password, my API tokens (for the CLI, the SDK and MCP) and my passkeys.
// What a person may do is the server's decision (server/http/roles.ts); these only call it.
import { useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { t } from "../lib/i18n";
import {
  addPasskey,
  changePassword,
  getMe,
  invitePerson,
  listPeople,
  makeToken,
  passkeysWork,
  removePasskey,
  removePerson,
  revokeToken,
  setUserPermission,
  signinSettings,
  signOut,
  updatePerson,
  userSettings,
  type Me,
  type Person,
  type Signin,
} from "../lib/people";
import { cBox, CCard, CRow, SelectBox } from "./parts";
import { SigninCard } from "./Signin";

const btn = "h-[34px] shrink-0 rounded-[9px] border border-line px-3 text-[13.5px] leading-[18px] hover:bg-raise disabled:opacity-50";
const primary = "h-[34px] shrink-0 rounded-[9px] bg-ginger-fill px-3.5 text-[13.5px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-50";
const ago = (ms?: number) => (ms ? new Date(ms).toLocaleString() : t("never"));
const Err = ({ e }: { e: string | null }) => (e ? <p className="text-[13px] leading-4 text-danger">{e}</p> : null);
const Svg = ({ svg }: { svg: string }) => <div className="size-[180px] rounded-lg bg-white p-1 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />;

export function PeopleSettings() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [perm, setPerm] = useState<Awaited<ReturnType<typeof userSettings>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [login, setLogin] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [link, setLink] = useState<{ link: string; qr: string; who: string } | null>(null);
  const [signin, setSigninSt] = useState<Signin | null>(null);
  const load = () => {
    listPeople().then(setPeople).catch((e) => setErr(e.message));
    userSettings().then(setPerm).catch(() => {});
    signinSettings().then(setSigninSt).catch(() => {});
  };
  const invites = signin ? signin.ways.includes("invite") : true;
  useEffect(load, []);
  const act = (p: Promise<unknown>) => p.then(load).catch((e: Error) => setErr(e.message));
  const invite = (who: string, r?: "user" | "admin") =>
    invitePerson({ login: who, ...(r ? { role: r } : {}) })
      .then((x) => (setLink({ link: x.link, qr: x.qr, who: x.user.login }), setLogin(""), load()))
      .catch((e: Error) => setErr(e.message));
  const pending = (people ?? []).filter((p) => p.status === "pending");
  const others = (people ?? []).filter((p) => p.status !== "pending");
  return (
    <div className="flex flex-col gap-4">
      <Err e={err} />
      {perm && !perm.sandbox && (
        <p role="alert" className="rounded-[10px] border border-[#f0b35a]/50 bg-[#f0b35a]/10 px-3 py-2 text-[13px] leading-[18px]">
          {t("No sandbox on this machine: users' turns ask every time, and an admin answers every command, edit and fetch.")}
        </p>
      )}
      {pending.length > 0 && (
        <CCard>
          {pending.map((p) => (
            <CRow key={p.id} label={p.login} note={t("Waiting for approval since @when", { "@when": ago(p.createdAt) })}>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => act(updatePerson(p.id, { status: "approved", role: "user" }))}>
                  {t("Approve as user")}
                </button>
                <button type="button" className={btn} onClick={() => act(updatePerson(p.id, { status: "approved", role: "admin" }))}>
                  {t("Approve as admin")}
                </button>
                <button type="button" className={btn} onClick={() => act(updatePerson(p.id, { status: "blocked" }))}>
                  {t("Block")}
                </button>
              </div>
            </CRow>
          ))}
        </CCard>
      )}
      <CCard>
        {people === null ? (
          <CRow label="…">{null}</CRow>
        ) : others.length === 0 ? (
          <CRow label={t("Nobody yet")} note={t("Invite someone below, or let a tailnet login ask.")}>{null}</CRow>
        ) : (
          others.map((p) => (
            <CRow
              key={p.id}
              label={`${p.name} · ${p.login}`}
              note={[
                p.via === "tailnet" ? t("tailnet login") : p.via === "signin" ? null : p.hasPassword ? t("password") : p.inviteOpen ? t("invite link not used yet") : t("no password"),
                p.links.length ? t("signs in with @what", { "@what": p.links.map((l) => l.provider).join(", ") }) : null,
                p.tokens.length === 1 ? t("@n token", { "@n": 1 }) : t("@n tokens", { "@n": p.tokens.length }), p.passkeys.length === 1 ? t("@n passkey", { "@n": 1 }) : t("@n passkeys", { "@n": p.passkeys.length }),
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <SelectBox aria-label={t("Role")} wrap="w-[130px]" className={`${cBox(false)} pl-3`} value={p.role} onChange={(e) => act(updatePerson(p.id, { role: e.target.value as "user" | "admin" }))}>
                  <option value="user">{t("user")}</option>
                  <option value="admin">{t("admin")}</option>
                </SelectBox>
                {p.status === "blocked" ? (
                  <button type="button" className={btn} onClick={() => act(updatePerson(p.id, { status: "approved" }))}>
                    {t("Unblock")}
                  </button>
                ) : (
                  <button type="button" className={btn} onClick={() => act(updatePerson(p.id, { status: "blocked" }))}>
                    {t("Block")}
                  </button>
                )}
                {p.via === "invite" && invites && (
                  <button type="button" className={btn} onClick={() => invite(p.login)}>
                    {t("New password link")}
                  </button>
                )}
                <button type="button" aria-label={t("Remove")} title={t("Remove")} className={btn} onClick={() => confirm(t("Remove @who? Their chats stay, for admins only.", { "@who": p.login })) && act(removePerson(p.id))}>
                  <Trash2 size={14} />
                </button>
                {p.status === "blocked" && <span className="text-[12.5px] text-danger">{t("blocked")}</span>}
              </div>
            </CRow>
          ))
        )}
      </CCard>
      <CCard>
        <CRow label={t("Invite someone")} note={invites ? t("They get a link that sets their password, once, within 7 days.") : t("Invite links are off in this sign-in mode.")}>
          {invites && <form className="flex w-full flex-wrap gap-2" onSubmit={(e) => (e.preventDefault(), login.trim() && invite(login.trim(), role))}>
            <input aria-label={t("Sign-in name")} placeholder={t("Sign-in name")} autoCapitalize="none" className={`${cBox(false)} min-w-[160px] flex-1 px-3`} value={login} onChange={(e) => setLogin(e.target.value)} />
            <SelectBox aria-label={t("Role")} wrap="w-[120px]" className={`${cBox(false)} pl-3`} value={role} onChange={(e) => setRole(e.target.value as "user" | "admin")}>
              <option value="user">{t("user")}</option>
              <option value="admin">{t("admin")}</option>
            </SelectBox>
            <button type="submit" className={primary} disabled={!login.trim()}>
              {t("Make link")}
            </button>
          </form>}
          {link && (
            <div className="flex w-full flex-col gap-2 pt-2">
              <p className="text-[13px] leading-[18px]">{t("Send this to @who only: it is their key.", { "@who": link.who })}</p>
              <input readOnly aria-label={t("Invite link")} className={`${cBox(false, true)} w-full px-3`} value={link.link} onFocus={(e) => e.target.select()} />
              <Svg svg={link.qr} />
            </div>
          )}
        </CRow>
        <CRow label={t("Users' permission")} note={t("Every turn a user runs uses this, whatever their composer says. Each user's chats work in their own folder inside the bot's; commands outside the sandbox, edits and reads elsewhere are always an admin's to allow.")}>
          <SelectBox
            aria-label={t("Users' permission")}
            className={`${cBox(false)} pl-3`}
            value={perm?.userPermission ?? "default"}
            onChange={(e) => setUserPermission(e.target.value as "default" | "acceptEdits").then(setPerm).catch((x: Error) => setErr(x.message))}
          >
            <option value="default">{t("Ask every time")}</option>
            <option value="acceptEdits">{t("Accept edits in their own folder, ask for the rest")}</option>
          </SelectBox>
          <p className="text-[12.5px] leading-4 text-faint">{perm?.sandbox ? t("Users' turns run in Claude Code's sandbox: no network, no secrets, reads only the bot's folder, writes only their own.") : t("No sandbox here: users' turns always ask.")}</p>
        </CRow>
      </CCard>
      {signin && <SigninCard st={signin} onSaved={setSigninSt} onError={setErr} />}
    </div>
  );
}

export function AccountSettings() {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [tokenName, setTokenName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const load = () => getMe().then(setMe).catch((e) => setErr(e.message));
  useEffect(() => void load(), []);
  const act = (p: Promise<unknown>, done?: string) => p.then(() => (setErr(null), done && setNote(done), load())).catch((e: Error) => setErr(e.message));
  if (!me) return <Err e={err} />;
  const mcp = fresh ? `claude mcp add --transport http purrbot ${location.origin}/mcp --header "Authorization: Bearer ${fresh}"` : "";
  return (
    <div className="flex flex-col gap-4">
      <Err e={err} />
      {note && <p className="text-[13px] leading-4 text-mute">{note}</p>}
      <CCard>
        <CRow label={me.name} note={t("Signed in as @login, role @role", { "@login": me.login, "@role": me.role })}>
          <button type="button" className={btn} onClick={() => void signOut()}>
            {t("Sign out")}
          </button>
        </CRow>
      </CCard>
      {!me.person ? (
        <CCard>
          <CRow label={t("No account")} note={t("This page is this computer, a paired device or the tailnet owner. To get a password, API tokens or passkeys, invite yourself in People as an admin.")}>{null}</CRow>
        </CCard>
      ) : (
        <>
          <CCard>
            <CRow label={t("Password")} note={t("At least 10 characters. Your other sign-ins end.")}>
              <form className="flex w-full flex-col gap-2" onSubmit={(e) => (e.preventDefault(), act(changePassword(pw, cur || undefined).then(() => (setPw(""), setCur(""))), t("Password changed")))}>
                {me.hasPassword && <input type="password" autoComplete="current-password" aria-label={t("Current password")} placeholder={t("Current password")} className={`${cBox(false)} w-full px-3`} value={cur} onChange={(e) => setCur(e.target.value)} />}
                <input type="password" autoComplete="new-password" aria-label={t("New password")} placeholder={t("New password")} className={`${cBox(false)} w-full px-3`} value={pw} onChange={(e) => setPw(e.target.value)} />
                <button type="submit" className={`${primary} self-start`} disabled={pw.length < 10}>
                  {t("Change password")}
                </button>
              </form>
            </CRow>
          </CCard>
          <CCard>
            <CRow label={t("API tokens")} note={t("For the purrbot CLI and SDK (PURRBOT_TOKEN) and for MCP. A token is you, with your role.")}>
              <form className="flex w-full flex-wrap gap-2" onSubmit={(e) => (e.preventDefault(), makeToken(tokenName.trim() || "token").then((r) => (setFresh(r.token), setTokenName(""), load())).catch((x: Error) => setErr(x.message)))}>
                <input aria-label={t("Token name")} placeholder={t("Token name, e.g. laptop")} className={`${cBox(false)} min-w-[160px] flex-1 px-3`} value={tokenName} onChange={(e) => setTokenName(e.target.value)} />
                <button type="submit" className={primary}>
                  {t("Make token")}
                </button>
              </form>
              {fresh && (
                <div className="flex w-full flex-col gap-1.5 pt-1">
                  <p className="text-[13px] leading-4">{t("Shown once: copy it now.")}</p>
                  <input readOnly aria-label={t("New token")} className={`${cBox(false, true)} w-full px-3`} value={fresh} onFocus={(e) => e.target.select()} />
                  <p className="text-[12.5px] leading-4 text-faint">{t("Add purrbot to Claude Code as MCP:")}</p>
                  <input readOnly aria-label={t("MCP command")} className={`${cBox(false, true)} w-full px-3`} value={mcp} onFocus={(e) => e.target.select()} />
                </div>
              )}
              {me.tokens.map((tk) => (
                <div key={tk.id} className="flex w-full items-center justify-between gap-2 text-[13px]">
                  <span>
                    {tk.name} <span className="text-faint">· {t("last used @when", { "@when": ago(tk.lastUsed) })}</span>
                  </span>
                  <button type="button" className={btn} onClick={() => act(revokeToken(tk.id))}>
                    {t("Revoke")}
                  </button>
                </div>
              ))}
            </CRow>
          </CCard>
          <CCard>
            <CRow label={t("Passkeys")} note={passkeysWork() ? t("Sign in with your phone, Touch ID or a security key instead of the password, on this address.") : t("Passkeys need the https address (the tailnet one) or localhost.")}>
              <button type="button" className={btn} disabled={!passkeysWork()} onClick={() => act(addPasskey(navigator.platform || "passkey"), t("Passkey added"))}>
                <span className="flex items-center gap-1.5">
                  <KeyRound size={14} /> {t("Add a passkey")}
                </span>
              </button>
              {me.passkeys.map((p) => (
                <div key={p.id} className="flex w-full items-center justify-between gap-2 text-[13px]">
                  <span>
                    {p.name} <span className="text-faint">· {t("added @when", { "@when": ago(p.createdAt) })}</span>
                  </span>
                  <button type="button" className={btn} onClick={() => act(removePasskey(p.id))}>
                    {t("Remove")}
                  </button>
                </div>
              ))}
            </CRow>
          </CCard>
        </>
      )}
    </div>
  );
}
