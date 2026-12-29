# Store privacy answers (draft)

Draft answers for Apple's App Privacy, Google's Data safety and the all-files access declaration,
derived from the code in December 2026. The publisher signs them, so read them first. When the app
starts reaching something new, change this file, `site/src/i18n/legal.ts` and README → Privacy
together. **(unsure)** marks what nobody qualified has confirmed.

## What leaves the device

| Feature | Goes to | What it sees | Where in the code |
|---|---|---|---|
| Pairing | the user's own Devices | the Vault, Device name and platform; end-to-end encrypted | `src-tauri/src/pairing.rs` |
| Pairing, relay | n0's public relays, or the one set in Settings | both Devices' public keys and IP addresses, which talks to which, times, volume | iroh, N0 preset |
| Pairing, directory | `dns.iroh.link`, even with another relay | the Device's public key, its relay's address, the IP address of the request | iroh, N0 preset |
| Pairing, DNS | the system's DNS, else Cloudflare, Google or Quad9 | the relay and directory names looked up | iroh's resolver (inferred from its source, not observed) |
| Pairing code scanner, Android only | Google (ML Kit, through Play services) | **(unsure)** device model and system, the app's name and version, a device identifier, performance and usage figures; the picture is read on the device | `tauri-plugin-barcode-scanner`, `src/lib/pairing.ts` |
| iCloud or another synced folder, if the user keeps a Vault there | the user's own account with that service | the whole Vault, with its sync history (`.bible-study`) | `src-tauri/src/icloud.rs`, the Vault's folder |
| Link details | the page the user names, its picture if asked | an ordinary visit | `src-tauri/src/remote.rs` |
| Map close-ups | OpenStreetMap tile servers | the area looked at | the Map view, from zoom 8 |
| Skin gallery | raw.githubusercontent.com | the Skins looked at | the gallery |
| Updates | GitHub, desktop only | a request at start-up | `src/lib/updater.ts` |

We put no analytics, crash reporting, advertising or account in the app, and have no server. The one
library that reports on itself is Google's ML Kit, on Android only; iPhone and iPad scan with Apple's
own camera framework.

## Apple: App Privacy

**Recommended answer: "No, we do not collect data from this app" → label "Data Not Collected".**

Apple counts data as collected when it is sent off the device in a way that lets the developer or
its partners keep it longer than it takes to answer the request. We receive nothing. The services
above answer a request the user made. A Vault in iCloud sits in the user's own account, which we
cannot open.

- **(unsure)** The iroh directory keeps a Device's public key and relay for a while, so that other
  Devices can find it. The key is random and tied to no account, and n0 is a service the feature
  needs, not an analytics or advertising partner. If you prefer to be cautious, declare
  *Identifiers → Device ID*, purpose *App Functionality*, **not** linked to the user, **not** used
  for tracking.
- Tracking: **No**. No App Tracking Transparency prompt is needed.
- `src-tauri/ios/PrivacyInfo.xcprivacy` says the same. If you change the answer, change
  `NSPrivacyCollectedDataTypes` there too.

### Required-reason APIs in the manifest

Found with `nm` on the published 0.0.29 app: `stat`, `fstat`, `fstatat`, `lstat` (file timestamps)
and `statfs`, `fstatfs` (disk space). `mach_absolute_time` and `UserDefaults` are not used by the
app's binary.

| Category | Reason | Why |
|---|---|---|
| File timestamp | C617.1 | reads the dates and sizes of files in its own, iCloud's and app-group containers |
| Disk space | E174.1 | SQLite asks the file system about itself when it opens the index. **(unsure)** The closest reason Apple lists; SQLite does not check free space as such |

App Store Connect emails a warning (ITMS-91053) when a category is missing. Read the mail after the
first TestFlight upload that has this manifest.

## Google Play: Data safety

- **Does your app collect or share any of the required user data types? Yes**, because of ML Kit, the
  library that scans pairing codes. Google counts what a library in the app collects as the app's own
  ([its rule](https://developer.android.com/guide/topics/data/collect-share)). Declare, **(unsure)**
  until you have compared it with
  [Google's own list for ML Kit](https://developers.google.com/ml-kit/android-data-disclosure), which
  could not be opened when this was written:
  - *Device or other IDs*: collected, not shared, purpose *Analytics*;
  - *App info and performance → Diagnostics* and *Other app performance data*: collected, not shared,
    purpose *Analytics*;
  - optional, since a pairing code can be pasted instead. **(unsure)** Check that ML Kit sends nothing
    before the first scan.
- Nothing else is declared. Google leaves out data processed only on the device, and data sent
  end-to-end encrypted that nobody but the sender and recipient can read, which covers the Vault. **(unsure)** The IP
  addresses, public key and map area that third parties see are not declared types unless used to
  identify or locate the user; confirm against the form's help text.
- If you prefer to be cautious about Pairing too, add the purpose *App functionality* to *Device or
  other IDs*.
- Is all data encrypted in transit? **(unsure)** ML Kit's is, over HTTPS; check on the same page. The
  app's own connections use TLS or QUIC. A link the user typed
  with `http://` is fetched without encryption, so do not claim more than the form asks.
- Can users ask for deletion? **No**: there is no account, we hold nothing, and what ML Kit sends goes
  to Google; the
  [privacy policy](https://synesis-app.vercel.app/privacy/#retention) says how to delete.
- Independent security review: No.

Related answers: ads **No**; target audience **18 and over** or **13 and over**, not children
(your choice; an audience with children brings the Families policy); content rating questionnaire:
no violence, no user-to-user communication, no location sharing; government, financial or health
app **No**; app access: **all functions available without a login**.

## Google Play: all files access

`MANAGE_EXTERNAL_STORAGE` needs a declaration in Play Console → App content. The reasoning is
[ADR 0015](../adr/0015-the-app-decides-where-a-vault-lives-on-mobile.md). The form's exact fields were not seen; adapt these.

**Permitted use:** document management.

**Why the core function needs it** (English, for the reviewer):

> Synesis is a document manager and editor for a folder of markdown files, the user's Vault. The
> Vault lives in the shared Documents folder (Documents/Synesis) so that the user can see it in the
> Files app, back it up, open it in other editors such as Obsidian, and sync it with tools such as
> Syncthing. The app continuously reads, indexes, watches and writes hundreds or thousands of
> files there, including files that other apps create or change. This is the app's core function:
> without the folder there is nothing to show or edit.

**Why other APIs are not enough:**

> MediaStore covers only media, and does not let the app see documents that other apps wrote. The
> Storage Access Framework gives content URIs rather than paths. The app's file engine and its
> SQLite index and change watcher, shared with the desktop versions, work on real paths, and
> walking thousands of documents through the framework is slow and has no reliable change
> notification. App-specific storage is hidden from the user and from other apps since Android 11,
> which defeats the purpose.

**How it is asked:** on the screen that shows where the Vault will go, with the reason. Refusing it
blocks nothing: the Vault then lives in the app's own folder.

**Video:** Google may ask for a short one. Show: first launch, the storage screen, the system
setting, making a Vault, writing a Note, then the same file in the Files app.

**Risk to know.** Because the app also works without the permission, a reviewer could say that it
is not essential. The answer is that a Vault nobody else can open is a fallback, not the function.
If Google still refuses, the choices are an update for Play without the permission, or keeping
Android on the GitHub APK.
