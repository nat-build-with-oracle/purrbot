# Google sign-in plugin

A **Sign in with Google** button on purrbot's sign-in page. Google proves who the person is; purrbot decides what they
may do. An e-mail on the sign-in admin list comes in as an admin; anyone else waits until an admin approves them in
Settings → People (or `purrbot users approve <e-mail>`).

```bash
pass insert google/purrbot-client-secret                 # the OAuth client's secret, once
purrbot plugins set signin-google clientId=1234-abc.apps.googleusercontent.com clientSecret=google/purrbot-client-secret
purrbot plugins on signin-google
purrbot signin admins add you@example.com                # who comes in as an admin
purrbot signin                                           # the redirect URIs to register at Google
purrbot signin mode nopassword                           # optional: Google, passkeys and tailnet logins, no passwords
```

## The Google side

Google Cloud console → APIs & Services → Credentials → Create credentials → **OAuth client ID** → **Web application**.

- **Authorised redirect URIs:** every address `purrbot signin` prints (Settings → People → Sign-in shows the same):
  - `https://<purrbot's tailnet name>/api/auth/signin/signin-google/callback`;
  - the Cloudflare tunnel's name, when people come in through your own tunnel;
  - `http://localhost:4747/...` on this computer.
- A quick tunnel's address changes at every start, so Google sign-in cannot work through one: use your own tunnel.
- The OAuth consent screen needs the scopes `openid`, `email` and `profile`; nothing else is asked.

## What happens

1. The sign-in page links to `/api/auth/signin/signin-google`.
   - purrbot makes a state, a nonce and a PKCE verifier and keeps them for 10 minutes.
   - The state also goes in a cookie of this browser.
   - This plugin builds Google's address (`signin/start`), and the browser goes there.
2. Google sends the browser back to `/callback` with a code.
   - purrbot checks the state against the cookie, once.
   - This plugin exchanges the code at Google's token address with the client secret and the PKCE verifier (`signin/finish`).
   - It checks the id_token: issuer, audience, expiry, nonce, and a verified e-mail.
3. purrbot finds the person, by the Google account id first and then by the e-mail as sign-in name.
   - A new person: an admin when the e-mail is on the admin list, else waiting for approval.
   - An approved person gets a purrbot sign-in cookie.
   - A blocked one is refused.

The plugin never decides anyone's role, and the secret never leaves it: purrbot gets the account id, the e-mail and the
name.

## Notes

- Off, or without a Client ID and a client secret, the button is not shown.
- The sign-in mode decides whether the button counts: owner only turns every sign-in plugin off.
- `bun test plugins/signin-google` checks Google's address and every id_token check, without Google.
