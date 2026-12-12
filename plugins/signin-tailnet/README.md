# Tailnet sign-in plugin

People on this tailnet come in by their tailnet login. `tailscale serve` names who is asking on every request
(`Tailscale-User-Login`), so there is no password and no button. A login purrbot has not seen waits until an admin
approves it in Settings → People (or `purrbot users approve <login>`).

It ships **on**: tailnet logins were a way in before they became a plugin. Turn it off and a tailnet login is no
longer a way in; people sign in another way (name and password, Google, a passkey).

```bash
purrbot plugins off signin-tailnet          # tailnet logins are no longer a way in
purrbot plugins on signin-tailnet           # back on
purrbot plugins run signin-tailnet check    # is purrbot served on the tailnet, and who owns this node
```

## Who gets in

| Who | Plugin on | Plugin off |
|---|---|---|
| the tailnet owner (and `PURRBOT_TAILNET_USERS`) | admin, in every sign-in mode | admin, in every sign-in mode |
| a known login, approved | that person, with their role | signs in another way |
| a known login, waiting or blocked | the waiting page, or refused | signs in another way |
| a new login | waits for approval (at most 50 wait at once) | signs in another way |

The sign-in mode still decides on top: **owner only** closes tailnet logins even with the plugin on
(`purrbot signin mode`).

## Why purrbot reads the request, not this plugin

A sign-in plugin is one of two kinds (`plugin.json` `"signin": {"kind": ...}`):

- `redirect` (Google): the browser goes to the provider and comes back. purrbot asks the plugin (`signin/start`,
  `signin/finish`).
- `proxy` (this one): a front proxy names the person on every request. Asking a process every time would be slow and
  would shut people out while it restarts, so purrbot reads the request itself
  ([`server/http/signin-proxy.ts`](../../server/http/signin-proxy.ts)). This process only reports and answers Check.

Which header to trust, and only from which proxy, is purrbot's own code. `tailscale serve` strips any
`Tailscale-User-Login` a client sends and a Cloudflare tunnel does not, so the header counts only through tailscale
serve. A `plugin.json` can switch a proxy provider on; it cannot invent one.
