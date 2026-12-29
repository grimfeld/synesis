# Synesis

A local-first, Obsidian-compatible note-taking app for Bible study. Notes, Clippings, Sources, and Compositions link to each other and to every Verse, Chapter, and Book they mention. Scripture references are detected as you type. Your vault is a plain folder of markdown files that you own and that opens in Obsidian.

- **Design:** [docs/PLAN.md](docs/PLAN.md)
- **Vocabulary:** [CONTEXT.md](CONTEXT.md)
- **Decisions:** [docs/adr](docs/adr)

## Stack

Tauri 2 (macOS, Windows, iOS, Android). Rust engine (`crates/engine`) for parsing, indexing, and sync. React + TypeScript + Tailwind UI (`src`). CodeMirror 6 editor.

## Development

One command sets up a fresh machine (Rust via rustup, Node 22+, Tauri system libraries, npm and cargo dependencies), verifies the build, and starts the dev app. It works on macOS, Linux, and Windows; on Windows it needs Git for Windows (installed automatically through winget if missing) and runs from cmd, PowerShell, Git Bash, or a double-click on `scripts\dev.cmd`:

```sh
scripts/dev              # or: npm run dev:all   (Windows: scripts\dev)
scripts/dev --no-start   # setup only (or: npm run setup)
scripts/dev --skip-tests # start without running engine tests
```

It is safe to re-run. Once set up, the individual pieces are:

```sh
npm run tauri dev     # desktop app: Vite on :1420, Tauri window, dev bridge on :4321
cargo test -p engine  # engine tests
```

## Sync

Pair devices with a QR code / pairing code (Settings → Sync): paired devices sync directly over [Iroh](https://iroh.computer) whenever both are online, no account, no server storing data (ADR 0008). Alternatively put the vault in a folder you already sync (iCloud Drive, Syncthing, OneDrive / Google Drive / Dropbox); the wizard's tutorials live in `docs/tutorials/sync-*`. Both can be combined.

## Releasing

[.github/workflows/release.yml](.github/workflows/release.yml) is started by `npm run release` (or the Actions tab) on the branch you are on, normally `main`, with a version: it tags the commit `vX.Y.Z`, creates the GitHub Release, builds macOS (Apple Silicon and Intel), Windows, Linux and Android (arm64), and attaches the installers. It is not triggered by a tag push because a run on a new tag cannot see the caches of earlier runs, which made every release a cold 15-minute build per platform; from `main` the previous release's `target/` is reused. The Windows installers are signed through SignPath once it is set up ([docs/release/signpath.md](docs/release/signpath.md)) and ship unsigned, with a warning in the run, until then; the Android job fails rather than publish an unsigned file. The iOS job runs only when the App Store Connect key is set. The Android job also builds a signed App Bundle for Google Play, kept as the run's `google-play-app-bundle` artifact and never attached to the release, and fails if a 64-bit library in the APK is not aligned for 16 KB pages (`scripts/check-page-size.mjs`). A problem with the App Bundle alone only leaves a warning in the run: it never holds the release back. What to do in the stores themselves is in [docs/release/stores.md](docs/release/stores.md).

```sh
npm run release -- 0.2.0   # sets the version in package.json, package-lock.json, tauri.conf.json, Cargo.toml; commits; pushes; starts the workflow
```

`npm run release` refuses a dirty working tree, a branch other than `main` (a `X.Y.Z-pre` version may come from any branch), a `main` that differs from `origin/main`, and a version not greater than the current one. The workflow then waits for [ci.yml](.github/workflows/ci.yml) to pass on the commit before it tags anything, builds into a **draft** release, and publishes it only when every desktop platform and Android are attached and `latest.json` names all four desktop platforms; until then installed apps and the landing page do not see it. If a platform fails, the release stays a draft: re-run the failed jobs and the `publish` job follows. iOS does not hold a release back.

Every third-party action in the workflows is pinned to a commit SHA, with its version in a comment; [Dependabot](.github/dependabot.yml) proposes the bumps for actions, cargo and npm.

### Auto-updater

The desktop apps update themselves with [tauri-plugin-updater](https://v2.tauri.app/plugin/updater/): at start-up (unless Settings → Updates says otherwise) they read `https://github.com/grimfeld/synesis/releases/latest/download/latest.json`, and offer **Install & restart** when it names a newer version. GitHub serves `releases/latest` from the newest release that is neither a draft nor a prerelease, so a `X.Y.Z-pre` version never reaches installed apps. Phones update through their stores; the web build has no updater.

Each desktop job signs its updater bundle with the updater key, and tauri-action merges its platform into the release's `latest.json`; Windows, signed outside tauri-action, is added by the `updater-windows` job. The installed apps accept only bundles signed by the key whose public half is `plugins.updater.pubkey` in [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json). Release secrets:

| Secret | Needed for |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | **Required.** Signs the updater bundles; without the key the run stops before tagging. Made with `npm run tauri signer generate`; the public key goes in `tauri.conf.json`. Losing the private key means installed apps can never be updated again, so keep a copy offline. |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Signing and notarising the macOS builds (optional). |
| `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8` (+ `APPLE_TEAM_ID`) | The iOS job; skipped without them. |
| `SIGNPATH_API_TOKEN` (secret), `SIGNPATH_ORGANIZATION_ID` (variable) | Signing the Windows installers; without them they ship unsigned ([docs/release/signpath.md](docs/release/signpath.md)). |
| `MACOS_PROVISION_PROFILE` | A Developer ID provisioning profile for `tech.grimfeld.synesis` carrying iCloud, base64-encoded (optional). With it the Mac app can create the iCloud container itself; without it the Mac uses the container once an iPhone has made it. |
| `IOS_CERTIFICATE`, `IOS_CERTIFICATE_PASSWORD`, `IOS_MOBILE_PROVISION` | Signing iOS with your own Apple Distribution certificate instead of Xcode cloud signing (optional). |
| `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Signing the APK and the App Bundle; the job fails without them. |
| `VERCEL_SITE_DEPLOY_HOOK` | Rebuilding the landing page after a release (optional). |

A local `npm run tauri build` needs `TAURI_SIGNING_PRIVATE_KEY` set too, since `bundle.createUpdaterArtifacts` is on.

The workflow refuses a version that differs from those files, or one whose tag already exists on another commit. Every push and pull request also runs [ci.yml](.github/workflows/ci.yml) (typecheck, unit tests, a check that the Cypress support files load, UI build, `cargo fmt --check`, the engine and desktop-shell tests, clippy, licences, and the web test build opening the demo Vault). The dependency audit, [audit.yml](.github/workflows/audit.yml) (`cargo audit`, with accepted advisories in [.cargo/audit.toml](.cargo/audit.toml), and `npm audit --omit=dev --audit-level=high` for the app and the landing page), runs on pull requests that change a lockfile and weekly on `main`, where a failure opens or updates one issue listing the advisories, so a new advisory never fails an unrelated pull request or holds up a release. A Husky pre-commit hook runs `npm run typecheck` and `cargo check --workspace` so a commit that does not compile is refused.

## Licence

Synesis is free software under the [GNU AGPL-3.0](LICENSE): use it, change it and share it, and share the source of what you change with everyone you give it to. It is free, and will stay free: there is no paid tier ([ADR 0021](docs/adr/0021-open-source-under-the-agpl-with-the-name-kept.md)).

The name and icon are not part of the licence: a changed version needs its own ([TRADEMARKS.md](TRADEMARKS.md)). Issues are welcome; code is by invitation ([CONTRIBUTING.md](CONTRIBUTING.md)).

Every copy offers its source: Settings → About in the app and the web build (with the Commands **About Synesis** and **Synesis source code**) links to this repository and the licence text, and the web demo's banner links the source too, as the AGPL's §13 asks of a hosted copy. The installers carry the licence (`bundle.license`, `licenseFile`, `copyright`, `publisher` in `tauri.conf.json`).

The licences of every npm package and crate the app ships are in [public/third-party-licenses.txt](public/third-party-licenses.txt), shown under Settings → About → Third-party licences; `npm run licenses` regenerates it after a dependency change, and CI fails while it is out of date.

Bundled data keeps its own terms, credited in Settings → About: OpenBible.info places with their other names and verses (CC BY 4.0, `crates/engine/data/GAZETTEER-NOTICE.txt`), their French names from ACAI by Mission Mutual (CC BY-SA 4.0, `crates/engine/data/GAZETTEER-FR-NOTICE.txt`, corrected by `gazetteer-fr-corrections.tsv`), both rebuilt by `node scripts/gazetteer.mjs`, Natural Earth (public domain) and Mapzen Terrain Tiles (`public/atlas/NOTICE.txt`).

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

The Windows installers are built from this repository by GitHub Actions ([release.yml](.github/workflows/release.yml)) and signed only after a person approves each release ([docs/release/signpath.md](docs/release/signpath.md)). macOS builds are signed and notarised with the maintainer's Apple Developer ID, and Android builds with the maintainer's own key.

- Authors and reviewers: [grimfeld](https://github.com/grimfeld), the owner of this repository. Changes from anyone else are reviewed before they are merged ([CONTRIBUTING.md](CONTRIBUTING.md)).
- Approver of each signed release: [grimfeld](https://github.com/grimfeld).

To uninstall on Windows, use Settings → Apps → Installed apps → Synesis → Uninstall. Your vaults are folders you chose and are never removed. The app's own data, which includes the text of your notes, stays unless you tick the option to delete it. The `.msi` has no such option: delete the folders `tech.grimfeld.synesis` in `%APPDATA%` and `%LOCALAPPDATA%` yourself.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. The one connection it makes by default is the desktop update check, which you can turn off. There is no account and no telemetry or analytics of ours in the app, and nothing it sends goes to its author; on Android, Google's code scanner may report to Google (below). The full text is the [privacy policy](https://synesis-app.vercel.app/privacy/) ([site/src/i18n/legal.ts](site/src/i18n/legal.ts)). What the app reaches, and when:

- **Pairing** connects your own Devices directly over [Iroh](https://iroh.computer), or through n0's public relays or a relay you set in Settings → Sync. The connection is encrypted from one Device to the other; a relay sees both Devices' public keys and IP addresses, which one talks to which, times and volume. Your Device's public key and its relay's address are published in n0's directory, also when you set your own relay. This starts when you show or enter a pairing code, and from then on each time you open that Vault, even if no other Device was paired, until you use Leave on it; on a computer it goes on in the tray after you close the window, unless you turn that off in Settings → Sync. Iroh may ask your router to open a port, and uses a public DNS service (Cloudflare, Google, Quad9) if yours does not answer.
- **Scanning a pairing code, on Android** uses Google's ML Kit, which reads the picture on the device but may send Google technical data about the device, the app and the scanner ([Google's list](https://developers.google.com/ml-kit/android-data-disclosure)). Pasting the code avoids it.
- **Link details**: when you press the button on a Clipping or Source, the app fetches that page to read its title, date, site and description, and its picture if you ask for it.
- **Map close-ups**: zooming the Map in past the bundled atlas loads [OpenStreetMap](https://www.openstreetmap.org) tiles.
- **Skin gallery**: opening it downloads the list of Skins from this repository on GitHub, and trying or installing a Skin downloads that Skin.
- **Updates** (desktop only): at start-up the app asks GitHub for the latest release; turn this off in Settings.

A Vault you keep in iCloud or another synced folder is handled by that service. Its hidden `.bible-study` folder holds the sync history, which includes the past text of deleted Notes. The app asks for the camera (phones, to scan a pairing code), all files access (Android, to keep the Vault in shared Documents; refusable) and the local network (Apple, for Pairing).

The landing page (synesis-app.vercel.app) counts visits with Vercel Web Analytics, without cookies. The browser demo keeps nothing you write, and loads OpenStreetMap tiles.

## Testing

```sh
cargo test -p engine                       # parser, index, vault, two-device sync
cargo run -p engine --example inspect -- <vault>   # print what the engine sees in a vault
npm run test:e2e                           # Cypress: UI end-to-end + TS unit specs (dev app must be running)
node scripts/ui-smoke.mjs '<steps>'        # headless UI run against the dev app (see CLAUDE.md)
```

`examples/sample-vault` is a small vault to open on first launch: two Notes, a Clipping, a Composition with an embedded Clipping, a nested Source, a Character, two Places with coordinates and a Concept. Opening it materialises the Scripture pages it mentions.
