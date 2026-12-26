# Publishing to the App Store and Google Play

What only the publisher can do. The texts to paste are in [store-listing.md](store-listing.md), the
privacy answers in [store-privacy.md](store-privacy.md).

## 1. Before anything else

1. **Say who publishes Synesis** in `site/src/lib/publisher.ts`: legal name, country and
   contact email. The status is set to a private individual, and you are also the person responsible
   for publication. Address and phone are optional and left empty: see
   [Keeping your address off the site](#keeping-your-address-off-the-site). While a required fact is
   missing, Vercel's production build of the site stops with "The legal pages are not finished"; the site already
   online stays as it was, and previews and CI still build.
2. **Have the legal pages read**, above all the points under [To be checked](#to-be-checked). The
   words are in `site/src/i18n/legal.ts`; update `LEGAL_UPDATED` there with them.
3. **Check on the deployed site** that `/privacy/`, `/terms/`, `/legal/`, `/support/` and their
   `/fr/` versions open.

### Keeping your address off the site

French law (LCEN, article 1-1) lets a person who does not publish as a business keep their details
off the site, provided the host holds them. So the site shows your name, country and email, and
says that the host holds your address. **That is only true if your Vercel account holds your real
name and postal address**: check them there before publishing. The stores ask for your details
themselves and have their own rules about showing them. To show an address or phone after all, fill
it in in `publisher.ts` and its line comes back.

## 2. App Store

1. Enrol in the [Apple Developer Program](https://developer.apple.com/programs/) and sign the
   agreements in App Store Connect. An individual account shows your legal name as the seller.
2. Create the app record: bundle ID `tech.grimfeld.synesis`, primary language, name. The iCloud
   container `iCloud.tech.grimfeld.synesis` must be assigned to the App ID (ADR 0022).
3. Declare your **trader status** under the EU Digital Services Act. It is your own declaration:
   Apple says a hobbyist who made the app "with no intention of commercializing it" may not be a
   trader
   ([Apple](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/)).
   A non-trader gives no contact details; a trader's address, phone and email are shown on the App
   Store in the EU.
4. Fill in the listing, the App Privacy answers, the privacy policy and support addresses, the age
   rating and the price (free).
5. Make screenshots on an iPhone and an iPad, in both languages, with a sample Vault.
6. **Encryption: done** by the publisher, who has given Apple the paperwork (as reported in December
   2026). The app sets no encryption key in its `Info.plist`, so App Store Connect still asks at each
   upload; see below to stop that.
7. In the review notes, say there is no account, how to try Pairing with two devices, and that the
   app contains no Bible text.
8. Put the public address in `APP_STORE_OR_TESTFLIGHT_URL` in `site/src/lib/stores.ts`. A public
   TestFlight link works too. Until then the site shows iPhone and iPad as not available yet.

### Encryption

If Apple sent you an **export compliance code** after reviewing the paperwork, it can go in
`src-tauri/Info.plist` as `ITSEncryptionExportComplianceCode`, together with
`ITSAppUsesNonExemptEncryption` set to `YES`, so that App Store Connect stops asking
([Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/itsencryptionexportcompliancecode)).
Without a code, leave both out. The rest of this section is for checking the paperwork against what
the code uses.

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
2. Create the app. In **Play App Signing**, give Google your **existing key** (decided) instead of
   letting Google make one. You need the **original keystore file** and its passwords: Google's PEPK
   tool, offered on that page, reads the key from the file. GitHub never shows a secret again, so
   the copy in `ANDROID_KEYSTORE` cannot be read back. With any other key, the APK from GitHub
   and the app from Play are signed differently, and nobody can move from one to the other without
   uninstalling. This cannot be undone. Keep a copy of the key offline.
3. Get the bundle: open the release's run in GitHub Actions and download the artifact
   **google-play-app-bundle** (kept for a limited time, and only for people signed in to GitHub). It is
   signed with the same key. Upload it to the closed test, then to production. **Never upload the
   bundle of a `-pre` version**, to any track: 0.1.0-pre and 0.1.0 have the same version code, and
   Google Play refuses a code it has already seen, so the real 0.1.0 could no longer be uploaded. If
   the artifact is missing, the run has a warning saying so; the release itself is not affected.
4. Fill in App content: privacy policy, Data safety (first compare the answers in
   [store-privacy.md](store-privacy.md) with
   [Google's list for ML Kit](https://developers.google.com/ml-kit/android-data-disclosure)), all files access, ads, audience, rating.
5. Fill in the listing, with a 512 × 512 icon, a 1024 × 500 feature graphic and phone screenshots.
6. Put the listing's address in `GOOGLE_PLAY_URL` in `site/src/lib/stores.ts`. The APK stays offered.

The release workflow uploads nothing to Google Play.

## To be checked

By a person who knows the law, or on the page named. Each is also marked `UNSURE` in
`site/src/i18n/legal.ts` or **(unsure)** in these files.

1. The legal bases in the privacy policy, and that the app's own connections (relays, map tiles,
   GitHub) are not processing you answer for.
2. That n0, OpenStreetMap, GitHub and Google act on their own account, not as your processors.
3. That Vercel is still certified under the EU-US Data Privacy Framework
   (<https://www.dataprivacyframework.gov/list>), and that your Vercel plan includes its data
   processing agreement.
4. That Vercel Web Analytics needs no consent banner where you and your visitors are.
5. The legal notice. French law wants the host's phone number too; no official one was found for
   Vercel. That you count as a non-professional publisher, and the exact words and number of the
   article, which were read only in secondary sources. Also that a name, country and email are
   enough for the "identity and contact details" the GDPR asks for.
6. The "no warranty" section against consumer law. The terms name no governing law or court, since
   that depends on your country.
7. The App Store's standard licence beside the AGPL. `CONTRIBUTING.md` lets the author publish
   contributions under a store's terms; check that every outside contribution came under it.
8. The dates and addresses of the hosts: Vercel's and GitHub's.
9. **Android backup.** The pairing keys, the Device's identity and the app's own copy of the sync
   history are left out of Google's backup and of the copy to a new phone (`src-tauri/android/`). A
   Vault in the app's private folder (all files access refused, or allowed only after the Vault was
   made) may still be backed up, with the
   sync history in its `.bible-study` folder; it holds no pairing key. Not tried on a phone yet:
   restore one and check that Synesis starts there as a new Device and pairs again.
10. **ML Kit.** What Google's code scanner sends on Android, against
    [Google's own page](https://developers.google.com/ml-kit/android-data-disclosure). The privacy
    policy and the Data safety answers were written from a search summary of it.
