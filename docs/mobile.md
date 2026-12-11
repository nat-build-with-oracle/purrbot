# purrbot on a phone and a tablet

Nat, 2026-12-07: "design our app in mobile … ipad mini, iphone duo, iphone and ipad pro … make server scan to pair".
Designed first in Paper (file "purrbot — Chat skin", page "m · Mobile — phone + tablet": M1 Today, M2 Chat,
M3 Live board sheet, T1 iPad mini split view, P1 Scan to pair), then built into the web app, so it works in Safari,
in the home-screen web app and inside the iOS app (`apps/ios`, whose home tab is this web app).

## Sizes

| width | layout | devices (checked in the iOS 27.2 simulator) |
|---|---|---|
| < 640 px | **phone**: one column, a floating tab bar (Today · Chats · Live · Tasks · More), the sidebar as a drawer behind More | iPhone 18 Pro, iPhone Duo (open, it reports a phone width) |
| 640–1023 px | **split view**: the sidebar stays beside the page | iPad mini (744 px) |
| ≥ 1024 px | desktop, unchanged | iPad Pro 13" |

`web/src/mobile/useSize.ts` holds the breakpoints; the old drawer breakpoint (767 px) moved to 639 px so an iPad mini
keeps its sidebar.

## Phone screens (`web/src/mobile/`)

- **Today** (`MobileToday.tsx`, the phone's home): "Right now": the sessions that ask you (amber, with Reply), how many
  are working, the tasks still open (`GET /api/tasks`, links to Tasks) and **Open live board**; then **Your bots** as a
  row of cats with a state dot.
- **Chats** (`MobileChats.tsx`, route `#/chats`, also on tablet and desktop): every session, the ones that ask you
  first, filtered by All / Needs you / Working.
- **Live board sheet** (`LiveSheet.tsx` on `Sheet.tsx`): what is live on this machine, without leaving Today; the full
  board stays on the Live tab. `#/?live=1` opens it from a link; moving to any other page (a row, a tab, Back) closes it,
  and Close drops `?live=1` so a reload does not open it again.
- Colours (`tone.ts`): amber = asks you, the look's accent = working, green = idle. Every other colour comes from
  the look's tokens, so all four looks and dark mode work.

Settings (Classic look) puts each label above its control when the card is narrower than 560 px (a container query),
which covers a phone and the iPad mini's split view.

A chat (`#/s/…`) keeps the whole screen: no tab bar, the composer at the bottom. Its header is cut down on a phone: a
back arrow to Chats, the title, the pin and the live badge; the session id and the ask / summon / peek commands stay on
wider screens, and the "is writing this session" pill scrolls sideways instead of running off the screen.

## Scan to pair

A phone reaches purrbot over the tailnet (`tailscale serve`, HTTPS) and must be paired once (`server/http/pair.ts`).

- On the computer: sidebar → the phone icon, or Settings → Phone → **Pair a phone** (`#/pair`). The page shows a QR
  code of the pairing link (`GET /api/pair`: link + SVG, made at run time; only this computer or a device already
  paired gets it). **New code** (unpairs every device) works only on the computer itself.
- On the phone: point the camera (or the purrbot app's Pair a computer) at the code and tap the link.
  The page puts the QR code beside the steps only when its card is wide enough (a container query), so an iPad mini
  in portrait gets the code above the steps.
- In a terminal: `purrbot pair` prints the same link and QR code (`qrencode` if installed, otherwise `uqr`).
- `PURRBOT_PAIR_BASE=https://name:port` overrides the address when something else than `tailscale serve` is in front
  of purrbot (also used for test servers, so screenshots show no real address).

## Checking it

Simulators named `purrbot iPhone-18-Pro`, `purrbot iPhone-Duo`, `purrbot iPad-mini-A17-Pro`,
`purrbot iPad-Pro-13-inch-M5-12GB` (Safari on `http://127.0.0.1:5747`, the dev server). They are also reachable in a
browser through tapflow (`tapflow start`, dashboard on port 4000 of this computer).
