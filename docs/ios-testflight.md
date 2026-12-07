# purrbot iOS on TestFlight

`apps/ios/testflight.sh` archives the app (Release, iOS), signs it for the App Store and uploads it to App Store
Connect. Then it puts the build in the internal TestFlight group "purrbot", which has Nat as a tester. Nobody has to
sign in to Xcode: the script uses the App Store Connect API key from `pass apple/asc-api-nsm`, the same key the NSM
apps use.

```
apps/ios/testflight.sh               # archive + upload, build number from the Bangkok clock
ARCHIVE_ONLY=1 apps/ios/testflight.sh
bun apps/ios/asc.ts status           # builds and their processing state, TestFlight groups
```

## What is set up (2026-12-07)

- **Bundle ID** `co.laris.purrbot`, registered with the API (`UNIVERSAL`, like the IDs Xcode registers).
- **App Store profile** "purrbot m5 AppStore co.laris.purrbot" (`IOS_APP_STORE`, expires 2027-12-02), made with the
  API. It is installed on m5 in `~/Library/Developer/Xcode/UserData/Provisioning Profiles/` and
  `~/Library/MobileDevice/Provisioning Profiles/`.
- **Certificate**: the profile uses the local "Apple Distribution: Nat Weerawan" certificate (`NRC99253ZD`). That is
  the NSM certificate; it and its key are also in `pass apple/nsm-dist-cert`.
- **Info.plist**: `ITSAppUsesNonExemptEncryption = false`. The app only uses HTTPS, so TestFlight does not ask the
  export-compliance question.
- **Privacy manifest**: `Resources/PrivacyInfo.xcprivacy` gives the reasons for the APIs Apple checks.
  - UserDefaults (CA92.1): purrbot's server list.
  - File timestamps (C617.1): `fstat`/`fstatat` in libghostty.
  - System boot time (35F9.1): `systemUptime` in GhosttyTerminal.

## The one step a person has to do: create the app record

The API cannot create apps (`The resource 'apps' does not allow 'CREATE'`), and an upload without the record fails
with `App record with bundle identifier "co.laris.purrbot" not found on App Store Connect`.

1. Open https://appstoreconnect.apple.com/apps and sign in as the Account Holder of team `6K28WEXX78`.
2. Click **+** next to "Apps", then **New App**.
3. Fill in the form:
   - Platforms: **iOS**
   - Name: **purrbot** (if the name is taken, **purrbot oracle**)
   - Primary Language: **English (U.S.)**
   - Bundle ID: **Purrbot - co.laris.purrbot**
   - SKU: **purrbot-ios**
   - User Access: **Full Access**
4. Click **Create**, then run `apps/ios/testflight.sh`.

## Notes

- **Signing**: the archive is signed for development, with a profile Xcode makes itself through the API key. The
  export signs again by hand, with the distribution certificate and the profile above.
  - Why not automatic at export: the key has the App Manager role, which may not use Apple's cloud-managed
    certificates ("Cloud signing permission error").
- **Build number**: `YY DOY HHMM` on the Bangkok clock, e.g. `263410249` = 2026, day 341, 02:49, the same scheme as
  the NSM apps. It only ever goes up and stays below 2^31. `CURRENT_PROJECT_VERSION` in `project.yml` records the
  last upload; the script passes its own number.
- **rsync**: Homebrew's `rsync` breaks the export with `exportArchive Copy failed`. The script puts `/usr/bin` first
  in `PATH`.
- **Another Mac** needs three things:
  - The distribution certificate imported into the login keychain (from `pass apple/nsm-dist-cert`).
  - The profile, from `GET /v1/profiles?filter[name]=purrbot m5 AppStore co.laris.purrbot` (`profileContent`,
    base64), saved as `<uuid>.mobileprovision` in the folders above.
  - The `.p8` in `~/.appstoreconnect/private_keys/`, ending with a newline.
- **Testers**: internal testers need no Beta App Review; they get a build as soon as Apple has processed it. External
  groups and the App Store would need Apple's review first; nothing here submits to either.
