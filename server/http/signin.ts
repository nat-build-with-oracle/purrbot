// Sign-in modes: which ways in are open on this purrbot (Nat 2026-12-12: "it can use no user pass mode too").
//
//   owner       this computer, a paired device, the tailnet owner (and PURRBOT_TAILNET_USERS): purrbot as it was
//               before roles. No sign-in form; people's sign-in cookies, API tokens and other tailnet logins are refused.
//   nopassword  + sign-in plugins (Google), passkeys, other tailnet logins, API tokens. No password, no invite links.
//   everything  + name and password, invite links. The default: what purrbot did before this setting existed.
//
// The owner's doors (this computer, the pair token, the tailnet owner) are open in every mode, so the machine itself can
// always switch back: `purrbot signin mode everything`. PURRBOT_SIGNIN=<mode> where purrbot starts wins over config.json
// (a box in Docker sets it in its compose file), and then the mode cannot be changed from Settings.
//
// A sign-in plugin only proves who someone is (server/routes/signin.ts); who is an admin is decided here and in
// users.ts identityUser(): an e-mail on the admin list below, never the plugin.
import { readConfig, setSigninConfig } from "../workspaces/config";
import type { Who } from "./users";

export type SigninMode = "owner" | "nopassword" | "everything";
export const MODES: readonly SigninMode[] = ["owner", "nopassword", "everything"];
// a way in a mode may close; the owner's doors are not ways: no mode closes them
export type Way = "password" | "invite" | "passkey" | "signin" | "tailnet" | "token";
const OPEN: Record<SigninMode, readonly Way[]> = {
  owner: [],
  nopassword: ["passkey", "signin", "tailnet", "token"],
  everything: ["password", "invite", "passkey", "signin", "tailnet", "token"],
};
export const MODE_WORDS: Record<SigninMode, string> = {
  owner: "owner only",
  nopassword: "no password",
  everything: "everything",
};
export const WAY_WORDS: Record<Way, string> = {
  password: "name and password",
  invite: "invite links",
  passkey: "passkeys",
  signin: "sign-in plugins (Google)",
  tailnet: "tailnet logins",
  token: "API tokens",
};

const isMode = (v: unknown): v is SigninMode => typeof v === "string" && (MODES as readonly string[]).includes(v);
let warned = "";
// PURRBOT_SIGNIN, when it names a mode; a wrong value is said once and otherwise ignored
export function envMode(): SigninMode | null {
  const v = process.env.PURRBOT_SIGNIN?.trim();
  if (!v) return null;
  if (isMode(v)) return v;
  if (warned !== v) console.error(`PURRBOT_SIGNIN=${v} is not a sign-in mode (${MODES.join(", ")}): ignored`);
  warned = v;
  return null;
}
export function signinMode(): SigninMode {
  const c = readConfig().signin?.mode;
  return envMode() ?? (isMode(c) ? c : "everything");
}
export const open = (way: Way, mode: SigninMode = signinMode()) => OPEN[mode].includes(way);
export const waysOf = (mode: SigninMode = signinMode()): Way[] => [...OPEN[mode]];
export const isSigninMode = isMode;
// the words for a refusal: "name and password is off here: this purrbot is no password"
export const closed = (way: Way, mode: SigninMode = signinMode()) => `${WAY_WORDS[way]}: off on this purrbot (sign-in: ${MODE_WORDS[mode]})`;

export const EMAIL = /^[^\s@<>"]{1,100}@[^\s@<>"]{1,100}\.[^\s@<>".]{1,40}$/;
export const signinAdmins = (): string[] => (readConfig().signin?.admins ?? []).filter((e) => typeof e === "string" && EMAIL.test(e)).map((e) => e.toLowerCase());

// the way a request came in, or null for the owner's doors (open in every mode)
export function wayOf(who: Who): Way | null {
  if (who.how === "local" || who.how === "pair") return null;
  if (who.how === "tailnet") return who.user ? "tailnet" : null; // no user: the tailnet owner or PURRBOT_TAILNET_USERS
  if (who.how === "token") return "token";
  return who.session ?? "password";
}

export class SigninError extends Error {
  constructor(message: string, readonly status: 400 | 409) {
    super(message);
  }
}

export type SigninPatch = { mode?: SigninMode; admins?: string[] };
// Settings or the CLI: change the mode and/or the admin list. Refused when PURRBOT_SIGNIN fixes the mode, or when the new
// mode would close the way the caller came in by (they would lock themselves out of this page).
export function setSignin(patch: SigninPatch, who: Who): { mode: SigninMode; admins: string[] } {
  const next: SigninPatch = {};
  if (patch.mode !== undefined) {
    if (!isMode(patch.mode)) throw new SigninError(`a sign-in mode is ${MODES.join(", ")}`, 400);
    const env = envMode();
    if (env && env !== patch.mode) throw new SigninError(`PURRBOT_SIGNIN=${env} is set where purrbot starts: change it there`, 409);
    const way = wayOf(who);
    if (way && !open(way, patch.mode))
      throw new SigninError(
        `${MODE_WORDS[patch.mode]} closes ${WAY_WORDS[way]}, the way you came in: you would be locked out. Switch it from this computer (purrbot signin mode ${patch.mode}), a paired device or the tailnet owner's login.`,
        409,
      );
    next.mode = patch.mode;
  }
  if (patch.admins !== undefined) {
    if (!Array.isArray(patch.admins) || patch.admins.length > 50) throw new SigninError("admins is a list of at most 50 e-mails", 400);
    const list = [...new Set(patch.admins.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
    const bad = list.find((e) => !EMAIL.test(e));
    if (bad) throw new SigninError(`not an e-mail: ${bad}`, 400);
    next.admins = list;
  }
  setSigninConfig(next);
  return { mode: signinMode(), admins: signinAdmins() };
}
