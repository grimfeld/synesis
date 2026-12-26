// The privacy policy, the terms of use, the legal notice and the support
// page, in each language. Every statement here is derived from the code; when
// the app starts reaching something new, asks for a new permission or stores
// something new, change this file, README → Privacy and
// docs/release/store-privacy.md together.
//
// Who publishes Synesis is not written here: it comes from
// src/lib/publisher.ts, whose gaps stop the production build.
//
// UNSURE marks a legal statement nobody qualified has checked. They are
// gathered in docs/release/stores.md. These comments never reach the page.
//
// A line may use **bold** and [label](address): see `html` in publisher.ts.
import { emailLink, publisher, type Publisher } from "../lib/publisher.ts";

export const LEGAL_PAGES = ["privacy", "terms", "legal", "support"] as const;
export type LegalPageId = (typeof LEGAL_PAGES)[number];

/** The date shown on the pages. Change it with the text. */
export const LEGAL_UPDATED = "2026-12-24";

/** A paragraph, or a list of points. */
export type Block = string | string[];
export interface Section {
  id: string;
  title: string;
  body: Block[];
}
export interface LegalPage {
  /** In the page, its footer link and the app. */
  title: string;
  description: string;
  intro: string;
  sections: Section[];
}
interface LegalText {
  updated: string;
  draft: string;
  home: string;
  contents: string;
  pages: Record<LegalPageId, LegalPage>;
}

const REPO = "https://github.com/grimfeld/synesis";
const ISSUES = `${REPO}/issues`;
const VERCEL = "Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723";

/** "12 Some Street, France", or the country alone when the address is kept off the site. */
const where = (publisher: Publisher, lang: "en" | "fr") => [publisher.address, publisher.country[lang]].filter(Boolean).join(", ");

const english = (publisher: Publisher, mail = emailLink(publisher.email)): LegalText => ({
  updated: "Last updated",
  draft: "Draft. The highlighted details are still to be filled in by the publisher. This page is not in force.",
  home: "Back to Synesis",
  contents: "On this page",
  pages: {
    privacy: {
      title: "Privacy policy",
      description: "What Synesis keeps, when it goes online, who sees what, and your rights.",
      intro:
        "This policy covers the Synesis app on every platform, this website, and the browser demo. In short: your notes stay on your devices. There is no account, no advertising and no tracking in the app, and we never receive your notes.",
      sections: [
        {
          id: "who",
          title: "Who is responsible",
          body: [
            `Synesis is published by ${publisher.name} (${publisher.status.en}), ${where(publisher, "en")}. For any question about your data, or to use your rights, write to ${mail}.`,
          ],
        },
        {
          id: "device",
          title: "What the app keeps on your device",
          body: [
            "We have no access to any of this.",
            [
              "**Your Vault**: your Notes, Clippings, Compositions, Sources, Boards and pictures, as plain files in a folder. They are not encrypted by Synesis; your device’s own lock and encryption protect them. What you write can show your religious beliefs, so choose carefully who can open that folder.",
              "**Your Device’s name and platform**, written in the Vault so that your other Devices can recognise it.",
              "**Settings and a search index**, in the app’s own storage.",
              "**Sync history**: the past wording of your documents, deleted Notes included. It is kept in the app’s own storage and in a hidden folder of the Vault (.bible-study), so it goes wherever the Vault goes.",
              "**Pairing keys and the list of your paired Devices**, in the app’s own storage.",
            ],
            "If you keep your Vault in a folder synced by iCloud, OneDrive, Google Drive, Dropbox, Syncthing or a similar service, that service handles your files under its own terms. On iPhone, iPad and Mac, a Vault you choose to keep in iCloud is stored in your own iCloud account. Your device’s own backups (iCloud or Google, for example) may also include the app’s data. On Android, your pairing keys are left out of them, so a new or restored phone has to be paired again.",
          ],
        },
        {
          id: "online",
          title: "When the app goes online",
          body: [
            "Synesis works offline. It connects only for the features below. As with any connection, the service at the other end sees your IP address and the time. None of these connections goes to us.",
            [
              "**Pairing your Devices.** Your Devices exchange your Vault directly, or through a relay when they cannot reach each other. The exchange is encrypted from one Device to the other. The relays and the directory that help Devices find each other are run by [n0, the makers of iroh](https://iroh.computer); you can set another relay in Settings. The relay sees your Devices’ public keys and IP addresses, which Device talks to which, the times and the amount of data, never your notes. The directory receives your Device’s public key and the address of its relay, even if you set your own relay. This starts when you show or enter a pairing code. From then on it starts each time you open that Vault, even if no other Device was paired in the end, until you use Leave on it. On a computer it goes on in the background after you close the window, until you quit Synesis; you can turn that off in Settings. To find a way through, the app may ask your router to open a port, and may use a public DNS service (Cloudflare, Google or Quad9) if your own does not answer.",
              // UNSURE: what ML Kit sends was seen only in a search summary of Google's disclosure page (docs/release/stores.md).
              "**Scanning a pairing code, on Android only.** The scanner is [Google’s ML Kit](https://developers.google.com/ml-kit/android-data-disclosure). It reads the picture on your device, but may send Google technical data to diagnose and measure it: your device’s model and system, the app’s name and version, a device identifier and how well the scanner performed. You can paste the pairing code instead of scanning it.",
              "**Link details.** When you press the button to fetch the details of a link, the app opens that page to read its title, date, site name, description and picture address. The picture is downloaded only if you ask for it. That website sees the visit.",
              "**Map close-ups.** Zooming in loads map tiles from [OpenStreetMap](https://osmfoundation.org/wiki/Privacy_Policy), which sees the area you look at.",
              "**Skin gallery.** Opening it, and trying or installing a Skin, downloads files from [GitHub](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).",
              "**Updates, on computers only.** The app asks GitHub for the latest version when it starts. You can turn this off in Settings. On phones and tablets the app never does this.",
            ],
            "Links you open leave the app and open in your browser.",
          ],
        },
        {
          id: "permissions",
          title: "Permissions",
          body: [
            [
              "**Camera** (phones and tablets): only to scan the pairing code of another Device. The picture is read on your device and not kept.",
              "**All files access** (Android): to keep your Vault in your shared Documents folder, where you and other apps can open it, and to find Vaults you already have there or in a Sync folder. You can refuse; your Vault then stays in the app’s private folder, which Android deletes when you uninstall the app.",
              "**Local network** (iPhone, iPad, Mac): to reach your paired Devices directly on the same network.",
              "**iCloud** (Apple devices): only if you choose to keep a Vault there.",
            ],
            "You can withdraw a permission at any time in your device’s settings.",
          ],
        },
        {
          id: "website",
          title: "This website and the browser demo",
          body: [
            "This website is hosted by Vercel. Like any host, Vercel receives your IP address and browser details to serve the pages and keep them secure. We also count visits with [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy): the page, the referring site, the country or region, and the kind of browser, system and device. It uses no cookies, and it does not keep your IP address with the visit; visitors are told apart by a code that is discarded after 24 hours. We use it to see whether the site is useful.",
            "Downloads come from GitHub, which sees the request.",
            "The browser demo also runs on Vercel, without visit counting. What you write in it stays in the page and is gone when you close it. Its Map loads OpenStreetMap tiles.",
          ],
        },
        {
          id: "messages",
          title: "When you write to us",
          body: [
            "If you email us, we use your address and message to answer you, and delete them when they are no longer needed for that. Issues opened on GitHub are public: do not put private notes in them.",
            "The app stores and TestFlight may give us crash reports and statistics if you agreed to share them with developers in your device’s settings. Synesis itself sends us none. On Android, Google’s code scanner may send some to Google: see [when the app goes online](/privacy/#online).",
          ],
        },
        {
          id: "basis",
          title: "Legal basis, recipients and transfers",
          body: [
            // UNSURE: the legal bases, and whether the app's direct connections are processing the publisher answers for at all.
            "For the website (hosting, security and visit counting) and for answering messages, we rely on our legitimate interest in running the site, seeing whether it is useful, and helping people who write to us. The app’s connections happen to provide the feature you use.",
            // UNSURE: that n0, OSMF, GitHub and Google act on their own account rather than as processors.
            "We never sell data and share none for advertising. Vercel handles website data on our behalf. n0, the OpenStreetMap Foundation, GitHub, Google and the websites you ask the app to read receive what is described above directly from your device, and handle it under their own policies.",
            // UNSURE: DPF certification seen in search results only; check the list at dataprivacyframework.gov before publishing.
            "Some of these services are in the United States or use servers there. Vercel states that it is certified under the EU-US Data Privacy Framework.",
          ],
        },
        {
          id: "retention",
          title: "How long, and how to delete",
          body: [
            [
              "**On your device**, everything stays until you delete it. To delete a Vault, use Leave on it in Settings and choose to delete the documents: this also removes its history and search index from that Device. The Devices you paired keep their own copy until you delete it there. **If the Vault is in iCloud or another synced folder, its documents are deleted there too, and so on every device that uses that folder**; to take only one Device out, choose to keep the documents. If you only delete the Vault’s folder, the text of your notes stays in the app’s own storage. If the folder was moved, an older copy of its history can stay there too, even after Leave; uninstalling, below, says how to remove it.",
              "**One Note or one picture.** The past text of a deleted Note stays in the sync history. A deleted picture comes back from any paired Device that still has it. To remove it for good, quit Synesis on all of them, delete the picture’s file from the Vault’s folder on each one, then open Synesis again.",
              "**Uninstalling, on phones and tablets**, removes the app’s own storage and every Vault inside it: on iPhone and iPad, the Vaults kept only on that device; on Android, those in the app’s private folder, where they are if you refused access to all files or made them before you allowed it. Once access is allowed, Settings marks these “Hidden from the Files app” and can move them to Documents; while it is refused, nothing marks them. Move or copy them first.",
              "**Uninstalling, on computers**, leaves your Vaults and may leave the app’s own storage, which holds the text of your notes and your pairing keys. On Windows, tick the option to delete the app’s data in the uninstaller. If it shows none, as with the .msi installer, and on Mac and Linux, delete the folders named tech.grimfeld.synesis yourself: in %APPDATA% and %LOCALAPPDATA% (Windows), ~/Library/Application Support (Mac), or ~/.local/share and ~/.config (Linux).",
              "**To stop syncing**, use Leave on the Vault, or stop syncing with a Device in Settings. Files already received by another Device stay on it.",
              "**Website statistics** cannot be linked back to you, so we cannot find or delete yours.",
              "**Messages**: ask us, and we delete them.",
            ],
          ],
        },
        {
          id: "rights",
          title: "Your rights",
          body: [
            `If the GDPR or a similar law applies to you, you can ask for access to your personal data, its correction or deletion, a limit on its use or a copy of it, and you can object to its use. Write to ${mail}. As we hold neither your notes nor an account, there is usually little or nothing we can look up. You can also complain to your data protection authority; in France, the [CNIL](https://www.cnil.fr).`,
            "We make no automated decisions about you.",
          ],
        },
        {
          id: "children",
          title: "Children",
          body: ["Synesis is not aimed at children, and we do not knowingly collect data about them."],
        },
        {
          id: "changes",
          title: "Changes",
          body: [`If this policy changes, the new version appears here with its date. Earlier versions can be read in the [public source code](${REPO}).`],
        },
      ],
    },
    terms: {
      title: "Terms of use",
      description: "The terms for using Synesis: free software, no warranty, your notes are yours.",
      intro: "These terms are short because Synesis is free software that runs on your own device.",
      sections: [
        {
          id: "who",
          title: "Who publishes Synesis",
          body: [`Synesis is published by ${publisher.name}. See the [legal notice](/legal/) for the details.`],
        },
        {
          id: "licence",
          title: "The software",
          body: [
            `Synesis is free software under the [GNU Affero General Public License, version 3](${REPO}/blob/main/LICENSE). That licence gives you the right to use, study, change and share it. Nothing on this page limits those rights; if the two disagree about the software, the licence wins.`,
            `The name Synesis, its logo and its icon are not covered by that licence. [The rules for using them](${REPO}/blob/main/TRADEMARKS.md) are in the source code. Synesis also includes software and data by others, under their own licences, listed in Settings → About.`,
            // UNSURE: how a store's standard agreement sits beside the AGPL.
            "If you got Synesis from an app store, that store’s own terms also apply to your use of the store.",
          ],
        },
        {
          id: "price",
          title: "Price",
          body: ["Synesis is free of charge. There is no subscription and there are no purchases in the app. Your internet provider may charge you for data."],
        },
        {
          id: "notes",
          title: "Your notes",
          body: [
            "What you write is yours. We claim no rights over it and never receive it. You are responsible for it, and for having the right to keep and share the texts and pictures you copy into it.",
            "**Keep a backup.** Syncing is not a backup: a Note deleted on one Device is deleted on the others.",
          ],
        },
        {
          id: "services",
          title: "Services run by others",
          body: ["Pairing, its code scanner on Android, the Map’s close-ups, the Skin gallery, link details and updates use services run by others, listed in the [privacy policy](/privacy/). They have their own terms and may change or stop, and we do not control them. Your notes stay usable without them."],
        },
        {
          id: "warranty",
          title: "No warranty",
          body: [
            // UNSURE: how far this holds for a consumer in France or the EU, even for free software.
            "Synesis is provided as it is, without warranty, and we are not liable for damage from its use, as far as the law allows. Sections 15 and 16 of its licence say this in full. We do not promise support, new versions, or that the app or this website will always be available.",
            "Nothing here takes away rights that the law gives you and that a contract cannot remove, in particular as a consumer.",
          ],
        },
        {
          id: "changes",
          title: "Changes",
          body: ["If these terms change, the new version appears here with its date."],
        },
      ],
    },
    legal: {
      title: "Legal notice",
      description: "Who publishes and hosts the Synesis website.",
      intro: "The information French law asks a website to give (mentions légales).",
      sections: [
        {
          id: "publisher",
          title: "Publisher",
          body: [
            [
              `**Name**: ${publisher.name}`,
              `**Status**: ${publisher.status.en}`,
              publisher.address ? `**Address**: ${where(publisher, "en")}` : `**Country**: ${publisher.country.en}`,
              `**Email**: ${mail}`,
              ...(publisher.phone ? [`**Phone**: ${publisher.phone}`] : []),
              `**Person responsible for publication**: ${publisher.name}`,
            ],
            // UNSURE: that the publisher counts as non-professional, and that the host does hold these details (docs/release/stores.md).
            ...(publisher.address ? [] : ["The publisher does not publish this site as a business. As French law allows in that case, their address is not shown here; the host named below holds it."]),
          ],
        },
        {
          id: "host",
          title: "Host",
          body: [
            // UNSURE: French law also asks for the host's phone number; no official one was found.
            `This website and the browser demo are hosted by ${VERCEL}, United States ([vercel.com](https://vercel.com), privacy@vercel.com).`,
            "The app’s downloads are hosted by GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, United States ([github.com](https://github.com)).",
          ],
        },
        {
          id: "rights",
          title: "Rights",
          body: [
            `Synesis and this website are free software under the [GNU AGPL-3.0](${REPO}/blob/main/LICENSE). The name, logo and icon belong to their author: see [their rules](${REPO}/blob/main/TRADEMARKS.md).`,
            "Apple, App Store, TestFlight, iPhone, iPad, Mac, iCloud, Android, Google Play, Windows and Obsidian are the trademarks of their owners, who do not sponsor or endorse Synesis.",
          ],
        },
      ],
    },
    support: {
      title: "Support",
      description: "How to get help with Synesis, report a problem or ask about your data.",
      intro: "Synesis is made in the open. We read every message, but cannot promise a time for an answer.",
      sections: [
        {
          id: "contact",
          title: "Get in touch",
          body: [
            [
              `**By email**: ${mail}. Best for anything private.`,
              `**On GitHub**: [open an issue](${ISSUES}) for a bug or an idea. Issues are public, so leave your notes out of them.`,
            ],
            "For a bug, say what you did, what happened, your device, and the version: Settings → About has a button that copies it.",
          ],
        },
        {
          id: "help",
          title: "Help in the app",
          body: ["Each feature has a short Tutorial inside the app, with steps to try in your own Vault."],
        },
        {
          id: "common",
          title: "Common questions",
          body: [
            [
              "**Where are my notes?** In your Vault’s folder. Settings shows where it is, and any text editor can open the files.",
              "**My Devices do not sync.** Pairing needs both Devices on, with Synesis open and a network connection. On iPhone, iPad and Mac, check that Synesis may use the local network in the system’s privacy settings.",
              "**I am changing phone.** Pair the new one with a Device that has your Vault, or copy the Vault’s folder.",
              "**How do I delete everything?** See [how to delete](/privacy/#retention) in the privacy policy.",
            ],
          ],
        },
      ],
    },
  },
});

const french = (publisher: Publisher, mail = emailLink(publisher.email)): LegalText => ({
  updated: "Dernière mise à jour",
  draft: "Brouillon. L’éditeur doit encore compléter les informations surlignées. Cette page n’est pas en vigueur.",
  home: "Retour à Synesis",
  contents: "Sur cette page",
  pages: {
    privacy: {
      title: "Politique de confidentialité",
      description: "Ce que Synesis conserve, quand il se connecte, qui voit quoi, et vos droits.",
      intro:
        "Cette politique couvre l’application Synesis sur toutes les plateformes, ce site et la démo dans le navigateur. En bref : vos notes restent sur vos appareils. L’application n’a ni compte, ni publicité, ni pistage, et nous ne recevons jamais vos notes.",
      sections: [
        {
          id: "who",
          title: "Qui est responsable",
          body: [
            `Synesis est édité par ${publisher.name} (${publisher.status.fr}), ${where(publisher, "fr")}. Pour toute question sur vos données, ou pour exercer vos droits, écrivez à ${mail}.`,
          ],
        },
        {
          id: "device",
          title: "Ce que l’application garde sur votre appareil",
          body: [
            "Nous n’avons accès à rien de tout cela.",
            [
              "**Votre coffre** : vos notes, extraits, compositions, sources, tableaux et images, sous forme de simples fichiers dans un dossier. Synesis ne les chiffre pas ; ce sont le verrouillage et le chiffrement de votre appareil qui les protègent. Ce que vous écrivez peut révéler vos convictions religieuses : choisissez avec soin qui peut ouvrir ce dossier.",
              "**Le nom et la plateforme de votre appareil**, écrits dans le coffre pour que vos autres appareils le reconnaissent.",
              "**Les réglages et un index de recherche**, dans l’espace propre à l’application.",
              "**L’historique de synchronisation** : les versions passées de vos documents, notes supprimées comprises. Il est gardé dans l’espace propre à l’application et dans un dossier caché du coffre (.bible-study) ; il va donc partout où va le coffre.",
              "**Les clés d’appairage et la liste de vos appareils appairés**, dans l’espace propre à l’application.",
            ],
            "Si vous gardez votre coffre dans un dossier synchronisé par iCloud, OneDrive, Google Drive, Dropbox, Syncthing ou un service semblable, ce service traite vos fichiers selon ses propres conditions. Sur iPhone, iPad et Mac, un coffre que vous choisissez de garder dans iCloud est stocké dans votre propre compte iCloud. Les sauvegardes de votre appareil (iCloud ou Google, par exemple) peuvent aussi contenir les données de l’application. Sur Android, vos clés d’appairage n’y sont pas incluses : il faut donc appairer à nouveau un téléphone neuf ou restauré.",
          ],
        },
        {
          id: "online",
          title: "Quand l’application se connecte",
          body: [
            "Synesis fonctionne hors ligne. Il ne se connecte que pour les fonctions ci-dessous. Comme pour toute connexion, le service à l’autre bout voit votre adresse IP et l’heure. Aucune de ces connexions ne passe par nous.",
            [
              "**L’appairage de vos appareils.** Vos appareils échangent votre coffre directement, ou par un relais quand ils ne peuvent pas se joindre. L’échange est chiffré d’un appareil à l’autre. Les relais et l’annuaire qui aident les appareils à se trouver sont gérés par [n0, les créateurs d’iroh](https://iroh.computer) ; vous pouvez indiquer un autre relais dans les réglages. Le relais voit les clés publiques et les adresses IP de vos appareils, lequel échange avec lequel, les heures et la quantité de données, jamais vos notes. L’annuaire reçoit la clé publique de votre appareil et l’adresse de son relais, même si vous indiquez votre propre relais. Cela démarre quand vous affichez ou saisissez un code d’appairage. Ensuite, cela démarre chaque fois que vous ouvrez ce coffre, même si aucun autre appareil n’a finalement été appairé, jusqu’à ce que vous le quittiez avec Quitter. Sur ordinateur, cela continue en arrière-plan après la fermeture de la fenêtre, jusqu’à ce que vous quittiez Synesis ; vous pouvez désactiver cela dans les réglages. Pour trouver un passage, l’application peut demander à votre routeur d’ouvrir un port, et utiliser un service DNS public (Cloudflare, Google ou Quad9) si le vôtre ne répond pas.",
              // UNSURE: as in English.
              "**Le scan d’un code d’appairage, sur Android seulement.** Le lecteur de codes est [ML Kit, de Google](https://developers.google.com/ml-kit/android-data-disclosure). Il lit l’image sur votre appareil, mais peut envoyer à Google des données techniques pour le diagnostiquer et le mesurer : le modèle et le système de votre appareil, le nom et la version de l’application, un identifiant d’appareil et le bon fonctionnement du lecteur. Vous pouvez coller le code d’appairage au lieu de le scanner.",
              "**Les détails d’un lien.** Quand vous appuyez sur le bouton qui récupère les détails d’un lien, l’application ouvre cette page pour lire son titre, sa date, le nom du site, sa description et l’adresse de son image. L’image n’est téléchargée que si vous le demandez. Ce site voit la visite.",
              "**La Carte vue de près.** Zoomer charge des tuiles d’[OpenStreetMap](https://osmfoundation.org/wiki/Privacy_Policy), qui voit la zone que vous regardez.",
              "**La galerie d’habillages.** L’ouvrir, essayer ou installer un habillage télécharge des fichiers depuis [GitHub](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).",
              "**Les mises à jour, sur ordinateur seulement.** L’application demande à GitHub la dernière version à son démarrage. Vous pouvez désactiver cela dans les réglages. Sur téléphone et tablette, l’application ne le fait jamais.",
            ],
            "Les liens que vous ouvrez quittent l’application et s’ouvrent dans votre navigateur.",
          ],
        },
        {
          id: "permissions",
          title: "Autorisations",
          body: [
            [
              "**Appareil photo** (téléphones et tablettes) : uniquement pour scanner le code d’appairage d’un autre appareil. L’image est lue sur votre appareil et n’est pas gardée.",
              "**Accès à tous les fichiers** (Android) : pour garder votre coffre dans le dossier Documents partagé, où vous et d’autres applications pouvez l’ouvrir, et pour trouver les coffres que vous y avez déjà ou dans un dossier Sync. Vous pouvez refuser ; votre coffre reste alors dans le dossier privé de l’application, qu’Android supprime quand vous désinstallez l’application.",
              "**Réseau local** (iPhone, iPad, Mac) : pour joindre directement vos appareils appairés sur le même réseau.",
              "**iCloud** (appareils Apple) : seulement si vous choisissez d’y garder un coffre.",
            ],
            "Vous pouvez retirer une autorisation à tout moment dans les réglages de votre appareil.",
          ],
        },
        {
          id: "website",
          title: "Ce site et la démo dans le navigateur",
          body: [
            "Ce site est hébergé par Vercel. Comme tout hébergeur, Vercel reçoit votre adresse IP et des informations sur votre navigateur pour servir les pages et assurer leur sécurité. Nous comptons aussi les visites avec [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy) : la page, le site d’origine, le pays ou la région, et le type de navigateur, de système et d’appareil. Cet outil n’utilise pas de cookies et ne garde pas votre adresse IP avec la visite ; les visiteurs sont distingués par un code effacé au bout de 24 heures. Nous nous en servons pour savoir si le site est utile.",
            "Les téléchargements viennent de GitHub, qui voit la demande.",
            "La démo dans le navigateur est aussi hébergée par Vercel, sans comptage des visites. Ce que vous y écrivez reste dans la page et disparaît quand vous la fermez. Sa Carte charge des tuiles d’OpenStreetMap.",
          ],
        },
        {
          id: "messages",
          title: "Quand vous nous écrivez",
          body: [
            "Si vous nous envoyez un e-mail, nous utilisons votre adresse et votre message pour vous répondre, puis nous les supprimons quand ils ne servent plus à cela. Les tickets ouverts sur GitHub sont publics : n’y mettez pas de notes privées.",
            "Les boutiques d’applications et TestFlight peuvent nous transmettre des rapports de plantage et des statistiques si vous avez accepté, dans les réglages de votre appareil, de les partager avec les développeurs. Synesis lui-même ne nous en envoie aucun. Sur Android, le lecteur de codes de Google peut en envoyer à Google : voir [quand l’application se connecte](/fr/privacy/#online).",
          ],
        },
        {
          id: "basis",
          title: "Base légale, destinataires et transferts",
          body: [
            // UNSURE: same three points as in English.
            "Pour le site (hébergement, sécurité et comptage des visites) et pour répondre aux messages, nous nous appuyons sur notre intérêt légitime à faire fonctionner le site, à savoir s’il est utile et à aider ceux qui nous écrivent. Les connexions de l’application servent à fournir la fonction que vous utilisez.",
            "Nous ne vendons aucune donnée et n’en partageons aucune pour la publicité. Vercel traite les données du site pour notre compte. n0, la Fondation OpenStreetMap, GitHub, Google et les sites que vous demandez à l’application de lire reçoivent ce qui est décrit plus haut directement de votre appareil, et le traitent selon leurs propres politiques.",
            "Certains de ces services se trouvent aux États-Unis ou y utilisent des serveurs. Vercel déclare être certifié au titre du cadre de protection des données UE-États-Unis (Data Privacy Framework).",
          ],
        },
        {
          id: "retention",
          title: "Durée de conservation et suppression",
          body: [
            [
              "**Sur votre appareil**, tout reste jusqu’à ce que vous le supprimiez. Pour supprimer un coffre, utilisez Quitter sur ce coffre dans les réglages et choisissez de supprimer les documents : cela efface aussi son historique et son index de recherche de cet appareil. Les appareils que vous avez appairés gardent leur propre copie jusqu’à ce que vous l’y supprimiez. **Si le coffre est dans iCloud ou un autre dossier synchronisé, ses documents y sont supprimés aussi, donc sur tous les appareils qui utilisent ce dossier** ; pour retirer un seul appareil, choisissez de garder les documents. Si vous supprimez seulement le dossier du coffre, le texte de vos notes reste dans l’espace propre à l’application. Si le dossier a été déplacé, une copie plus ancienne de son historique peut y rester aussi, même après Quitter ; les points sur la désinstallation, plus bas, disent comment l’effacer.",
              "**Une note ou une image.** Le texte passé d’une note supprimée reste dans l’historique de synchronisation. Une image supprimée revient depuis tout appareil appairé qui l’a encore. Pour l’effacer définitivement, quittez Synesis sur tous, supprimez le fichier de l’image dans le dossier du coffre sur chacun, puis rouvrez Synesis.",
              "**Désinstaller, sur téléphone et tablette**, efface l’espace propre à l’application et tous les coffres qui s’y trouvent : sur iPhone et iPad, les coffres gardés seulement sur cet appareil ; sur Android, ceux du dossier privé de l’application, où ils se trouvent si vous avez refusé l’accès à tous les fichiers ou les avez créés avant de l’autoriser. Une fois l’accès autorisé, les réglages les signalent par « Masqué dans l’app Fichiers » et peuvent les déplacer vers Documents ; tant qu’il est refusé, rien ne les signale. Déplacez-les ou copiez-les avant.",
              "**Désinstaller, sur ordinateur**, laisse vos coffres et peut laisser l’espace propre à l’application, qui contient le texte de vos notes et vos clés d’appairage. Sur Windows, cochez l’option qui supprime les données de l’application dans le programme de désinstallation. S’il n’en propose pas, comme avec l’installateur .msi, et sur Mac et Linux, supprimez vous-même les dossiers nommés tech.grimfeld.synesis : dans %APPDATA% et %LOCALAPPDATA% (Windows), ~/Library/Application Support (Mac), ou ~/.local/share et ~/.config (Linux).",
              "**Pour arrêter la synchronisation**, quittez le coffre, ou arrêtez la synchronisation avec un appareil dans les réglages. Les fichiers déjà reçus par un autre appareil y restent.",
              "**Les statistiques du site** ne peuvent pas être reliées à vous ; nous ne pouvons donc ni retrouver ni supprimer les vôtres.",
              "**Les messages** : demandez-le-nous et nous les supprimons.",
            ],
          ],
        },
        {
          id: "rights",
          title: "Vos droits",
          body: [
            `Si le RGPD ou une loi semblable s’applique à vous, vous pouvez demander l’accès à vos données personnelles, leur rectification, leur effacement, la limitation de leur utilisation ou une copie, et vous pouvez vous opposer à leur utilisation. Écrivez à ${mail}. Comme nous n’avons ni vos notes ni de compte à votre nom, il y a en général peu ou rien que nous puissions retrouver. Vous pouvez aussi adresser une réclamation à votre autorité de protection des données ; en France, la [CNIL](https://www.cnil.fr).`,
            "Nous ne prenons aucune décision automatisée à votre sujet.",
          ],
        },
        {
          id: "children",
          title: "Enfants",
          body: ["Synesis ne s’adresse pas aux enfants, et nous ne recueillons pas sciemment de données les concernant."],
        },
        {
          id: "changes",
          title: "Modifications",
          body: [`Si cette politique change, la nouvelle version paraît ici avec sa date. Les versions précédentes se lisent dans le [code source public](${REPO}).`],
        },
      ],
    },
    terms: {
      title: "Conditions d’utilisation",
      description: "Les conditions d’utilisation de Synesis : un logiciel libre, sans garantie, et vos notes sont à vous.",
      intro: "Ces conditions sont courtes, car Synesis est un logiciel libre qui fonctionne sur votre propre appareil.",
      sections: [
        {
          id: "who",
          title: "Qui édite Synesis",
          body: [`Synesis est édité par ${publisher.name}. Les détails sont dans les [mentions légales](/fr/legal/).`],
        },
        {
          id: "licence",
          title: "Le logiciel",
          body: [
            `Synesis est un logiciel libre sous [licence publique générale GNU Affero, version 3](${REPO}/blob/main/LICENSE) (en anglais). Cette licence vous donne le droit de l’utiliser, de l’étudier, de le modifier et de le partager. Rien sur cette page ne limite ces droits ; en cas de désaccord au sujet du logiciel, c’est la licence qui l’emporte.`,
            `Le nom Synesis, son logo et son icône ne sont pas couverts par cette licence. [Leurs règles d’utilisation](${REPO}/blob/main/TRADEMARKS.md) (en anglais) sont dans le code source. Synesis contient aussi des logiciels et des données d’autres auteurs, sous leurs propres licences, dont la liste est dans Réglages → À propos.`,
            // UNSURE: as in English.
            "Si vous avez obtenu Synesis par une boutique d’applications, les conditions de cette boutique s’appliquent aussi à votre utilisation de cette boutique.",
          ],
        },
        {
          id: "price",
          title: "Prix",
          body: ["Synesis est gratuit. Il n’y a ni abonnement ni achat dans l’application. Votre fournisseur d’accès peut vous facturer les données."],
        },
        {
          id: "notes",
          title: "Vos notes",
          body: [
            "Ce que vous écrivez est à vous. Nous ne revendiquons aucun droit dessus et ne le recevons jamais. Vous en êtes responsable, et vous devez avoir le droit de garder et de partager les textes et les images que vous y copiez.",
            "**Gardez une sauvegarde.** La synchronisation n’en est pas une : une note supprimée sur un appareil l’est aussi sur les autres.",
          ],
        },
        {
          id: "services",
          title: "Services tenus par d’autres",
          body: ["L’appairage, son lecteur de codes sur Android, la Carte vue de près, la galerie d’habillages, les détails des liens et les mises à jour utilisent des services tenus par d’autres, énumérés dans la [politique de confidentialité](/fr/privacy/). Ils ont leurs propres conditions, peuvent changer ou s’arrêter, et nous ne les contrôlons pas. Vos notes restent utilisables sans eux."],
        },
        {
          id: "warranty",
          title: "Absence de garantie",
          body: [
            // UNSURE: as in English.
            "Synesis est fourni tel quel, sans garantie, et nous ne sommes pas responsables des dommages liés à son utilisation, dans la mesure permise par la loi. Les sections 15 et 16 de sa licence le disent en détail. Nous ne promettons ni assistance, ni nouvelles versions, ni que l’application ou ce site soient toujours disponibles.",
            "Rien ici ne vous retire les droits que la loi vous donne et qu’un contrat ne peut écarter, notamment en tant que consommateur.",
          ],
        },
        {
          id: "changes",
          title: "Modifications",
          body: ["Si ces conditions changent, la nouvelle version paraît ici avec sa date."],
        },
      ],
    },
    legal: {
      title: "Mentions légales",
      description: "Qui édite et qui héberge le site de Synesis.",
      intro: "Les informations que la loi française demande à un site de donner.",
      sections: [
        {
          id: "publisher",
          title: "Éditeur",
          body: [
            [
              `**Nom** : ${publisher.name}`,
              `**Statut** : ${publisher.status.fr}`,
              publisher.address ? `**Adresse** : ${where(publisher, "fr")}` : `**Pays** : ${publisher.country.fr}`,
              `**E-mail** : ${mail}`,
              ...(publisher.phone ? [`**Téléphone** : ${publisher.phone}`] : []),
              `**Directeur ou directrice de la publication** : ${publisher.name}`,
            ],
            // UNSURE: as in English.
            ...(publisher.address ? [] : ["Ce site n’est pas publié à titre professionnel. Comme la loi française le permet dans ce cas, l’adresse de l’éditeur n’est pas affichée ici ; l’hébergeur indiqué ci-dessous la détient."]),
          ],
        },
        {
          id: "host",
          title: "Hébergeur",
          body: [
            `Ce site et la démo dans le navigateur sont hébergés par ${VERCEL}, États-Unis ([vercel.com](https://vercel.com), privacy@vercel.com).`,
            "Les téléchargements de l’application sont hébergés par GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis ([github.com](https://github.com)).",
          ],
        },
        {
          id: "rights",
          title: "Droits",
          body: [
            `Synesis et ce site sont des logiciels libres sous [licence GNU AGPL-3.0](${REPO}/blob/main/LICENSE). Le nom, le logo et l’icône appartiennent à leur auteur : voir [leurs règles](${REPO}/blob/main/TRADEMARKS.md) (en anglais).`,
            "Apple, App Store, TestFlight, iPhone, iPad, Mac, iCloud, Android, Google Play, Windows et Obsidian sont les marques de leurs propriétaires, qui ne parrainent ni ne soutiennent Synesis.",
          ],
        },
      ],
    },
    support: {
      title: "Assistance",
      description: "Comment obtenir de l’aide avec Synesis, signaler un problème ou poser une question sur vos données.",
      intro: "Synesis est développé au grand jour. Nous lisons chaque message, sans pouvoir promettre de délai de réponse.",
      sections: [
        {
          id: "contact",
          title: "Nous écrire",
          body: [
            [
              `**Par e-mail** : ${mail}. À préférer pour tout ce qui est privé.`,
              `**Sur GitHub** : [ouvrez un ticket](${ISSUES}) pour un problème ou une idée. Les tickets sont publics : n’y mettez pas vos notes.`,
            ],
            "Pour un problème, dites ce que vous avez fait, ce qui s’est passé, votre appareil et la version : Réglages → À propos a un bouton qui la copie.",
          ],
        },
        {
          id: "help",
          title: "L’aide dans l’application",
          body: ["Chaque fonction a un court tutoriel dans l’application, avec des étapes à essayer dans votre propre coffre."],
        },
        {
          id: "common",
          title: "Questions courantes",
          body: [
            [
              "**Où sont mes notes ?** Dans le dossier de votre coffre. Les réglages montrent où il se trouve, et tout éditeur de texte peut ouvrir les fichiers.",
              "**Mes appareils ne se synchronisent pas.** L’appairage demande que les deux appareils soient allumés, avec Synesis ouvert et une connexion au réseau. Sur iPhone, iPad et Mac, vérifiez que Synesis a le droit d’utiliser le réseau local dans les réglages de confidentialité du système.",
              "**Je change de téléphone.** Appairez le nouveau avec un appareil qui a votre coffre, ou copiez le dossier du coffre.",
              "**Comment tout supprimer ?** Voir [comment supprimer](/fr/privacy/#retention) dans la politique de confidentialité.",
            ],
          ],
        },
      ],
    },
  },
});

/** The pages as `publisher` signs them. */
export const legalFor = (publisher: Publisher) => ({ en: english(publisher), fr: french(publisher) });
export const legal = legalFor(publisher);

/** Where a page is, in a language: `/privacy/`, `/fr/privacy/`. */
export const legalPath = (lang: keyof typeof legal, id: LegalPageId) => `${lang === "en" ? "" : `/${lang}`}/${id}/`;
