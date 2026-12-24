# Publishing to the App Store and Google Play

What only the publisher can do. The texts to paste are in [store-listing.md](store-listing.md), the
privacy answers in [store-privacy.md](store-privacy.md).

## 1. Before anything else

1. **Say who publishes Synesis** in `site/src/lib/publisher.ts`: legal name, status, address,
   country, email, phone, and the person responsible for publication. While one is missing, Vercel's
   production build of the site stops with "The legal pages are not finished"; the site already
   online stays as it was, and previews and CI still build.
2. **Have the legal pages read**, above all the points under [To be checked](#to-be-checked). The
   words are in `site/src/i18n/legal.ts`; update `LEGAL_UPDATED` there with them.
3. **Check on the deployed site** that `/privacy/`, `/terms/`, `/legal/`, `/support/` and their
   `/fr/` versions open.

## 2. App Store

1. Enrol in the [Apple Developer Program](https://developer.apple.com/programs/) and sign the
   agreements in App Store Connect. An individual account shows your legal name as the seller.
2. Create the app record: bundle ID `tech.grimfeld.synesis`, primary language, name. The iCloud
   container `iCloud.tech.grimfeld.synesis` must be assigned to the App ID (ADR 0022).
3. Declare your **trader status** under the EU Digital Services Act. A trader's address, phone and
   email are shown on the App Store in the EU; without an answer the app is not offered there.
4. Fill in the listing, the App Privacy answers, the privacy policy and support addresses, the age
   rating and the price (free).
5. Make screenshots on an iPhone and an iPad, in both languages, with a sample Vault.
6. Answer the **encryption** questions (below) for the first build. The app deliberately does not
   set `ITSAppUsesNonExemptEncryption`, so App Store Connect asks at each upload.
7. In the review notes, say there is no account, how to try Pairing with two devices, and that the
   app contains no Bible text.
8. Put the public address in `APP_STORE_OR_TESTFLIGHT_URL` in `site/src/lib/stores.ts`. A public
   TestFlight link works too. Until then the site shows iPhone and iPad as not available yet.

### Encryption

Synesis uses, besides what iOS provides, standard published algorithms: QUIC with TLS 1.3 between
paired Devices (iroh) and HTTPS, through rustls and ring. That is AES-GCM, ChaCha20-Poly1305,
X25519, Ed25519 and SHA-2, plus BLAKE3. Nothing is proprietary. Notes are not encrypted at rest.

- **Recommended answer** to "What type of encryption algorithms does your app implement?":
  *Standard encryption algorithms instead of, or in addition to, using or accessing the encryption
  within Apple's operating system*.
- It follows that `ITSAppUsesNonExemptEncryption` would be `YES`, not `NO`. This is your legal
  declaration; nothing in the repository makes it for you.
- **France.** For that answer Apple asks for a French encryption declaration if the app is sold in
  France. It is filed with [ANSSI](https://cyber.gouv.fr) (decree 2007-663); allow about a month
  **(unsure)**. Until you have it, you can leave France out of the countries and add it later.
  Whether one of the decree's exemptions covers Synesis is **(unsure)**: ask ANSSI.
- **United States.** Published open-source code with standard cryptography appears to be outside the
  export rules without a notification (15 CFR 742.15(b)) **(unsure)**.
- Google Play asks you to accept US export law in general; it has no such form.

Sources:
[Apple, export compliance overview](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance),
[Apple, complying with encryption export regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations),
[decree 2007-663](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000646995).

## 3. Google Play

1. Create a [Play Console](https://play.google.com/console) account and verify your identity. A
   personal account made since November 2023 must first run a **closed test with 12 testers for 14
   days in a row** before it can publish. Start this early.
2. Create the app. In **Play App Signing**, choose to give Google your **existing key**, the one in
   the `ANDROID_KEYSTORE` secret, instead of letting Google make one. Otherwise the APK from GitHub
   and the app from Play are signed differently, and nobody can move from one to the other without
   uninstalling. This cannot be undone. Keep a copy of the key offline.
3. Get the bundle: open the release's run in GitHub Actions and download the artifact
   **google-play-app-bundle** (kept for a limited time, only for people signed in to GitHub). It is
   signed with the same key. Upload it to the closed test, then to production.
4. Fill in App content: privacy policy, Data safety, all files access, ads, audience, rating.
5. Fill in the listing, with a 512 × 512 icon, a 1024 × 500 feature graphic and phone screenshots.
6. Put the listing's address in `GOOGLE_PLAY_URL` in `site/src/lib/stores.ts`. The APK stays offered.

The release workflow uploads nothing to Google Play.

## To be checked

By a person who knows the law, or on the page named. Each is also marked `UNSURE` in
`site/src/i18n/legal.ts` or **(unsure)** in these files.

1. The legal bases in the privacy policy, and that the app's own connections (relays, map tiles,
   GitHub) are not processing you answer for.
2. That n0, OpenStreetMap and GitHub act on their own account, not as your processors.
3. That Vercel is still certified under the EU-US Data Privacy Framework
   (<https://www.dataprivacyframework.gov/list>), and that your Vercel plan includes its data
   processing agreement.
4. That Vercel Web Analytics needs no consent banner where you and your visitors are.
5. The legal notice. French law wants the host's phone number too; no official one was found for
   Vercel. A private person who does not publish as a business may keep their identity off the site
   if the host has it, but the stores and the GDPR still ask for a name and a contact.
6. The "no warranty" section against consumer law. The terms name no governing law or court, since
   that depends on your country.
7. The App Store's standard licence beside the AGPL. `CONTRIBUTING.md` lets the author publish
   contributions under a store's terms; check that every outside contribution came under it.
8. The dates and addresses of the hosts: Vercel's and GitHub's.
9. **Android backup.** The Android app does not turn off Google's system backup, so the Pairing key
   may be in it. The privacy policy says so. Decide whether to exclude it.
