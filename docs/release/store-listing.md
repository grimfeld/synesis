# Store listing texts (draft)

Ready to paste into App Store Connect and Google Play Console. Each heading gives the store's
limit; `src/lib/storeListing.test.ts` fails when a text is over it. Limits were checked in December
2026; the consoles count as you type, so trust them if they disagree.

- Apple counts **keywords in bytes** (an accented letter is two), the rest in characters.
- The App Store texts do not name Android or Google Play: guideline 2.3.10 refuses that.
- The Google Play title does not say "free": its metadata policy refuses price words there. The short
  description leaves it out too, to be safe.
- No other company's name is in the keywords (guideline 2.3.7). "Obsidian" appears once in the
  descriptions, to state a fact; delete that sentence if a reviewer objects.

| Field | English | French |
|---|---|---|
| Privacy policy | https://synesis-app.vercel.app/privacy/ | https://synesis-app.vercel.app/fr/privacy/ |
| Support | https://synesis-app.vercel.app/support/ | https://synesis-app.vercel.app/fr/support/ |
| Marketing (optional) | https://synesis-app.vercel.app/ | https://synesis-app.vercel.app/fr/ |

Category, both stores: suggested Reference (Apple) and Books & Reference (Google).

## App Store, English

### Name (max 30 characters)

```text
Synesis: Bible Study Notes
```

### Subtitle (max 30 characters)

```text
Verses that link themselves
```

### Promotional text (max 170 characters)

```text
Type a scripture and it becomes a link. Every verse, person and place gathers what you have written about it. Your notes stay on your devices.
```

### Keywords (max 100 bytes)

```text
scripture,verse,notebook,talk,sermon,outline,markdown,journal,timeline,map,quotes,offline,reference
```

### Description (max 4000 characters)

```text
Synesis is a notebook for personal Bible study, meeting preparation and talks.

WRITE THE REFERENCE, GET THE LINK
Type "Rom 12:2" or "1 Co 13:4-7" the way you always do. Synesis recognises the reference as you type, in English and French, and links it to that verse.

A PAGE FOR EVERYTHING
Every Bible book, chapter and verse, and every place, character and concept you write about, has a page that gathers the notes that mention it.

FROM RESEARCH TO THE PLATFORM
Keep quotations as Clippings, each with its Source. Start a Composition and Synesis offers the material that shares its Tags and Passages. Arrange your outline on a Board, then give the talk from a clean view with a timer.

THE BIG PICTURE
Place people and events on a Timeline of Bible history, follow a journey across a Map of the Bible world, and see your notes connect in the Graph.

YOUR NOTES STAY YOURS
- Plain markdown files, which Obsidian and any text editor can open.
- No account, no advertising, no tracking.
- Works offline.
- Pair your own devices by scanning a code: your notes travel between them end-to-end encrypted. Or keep them in your iCloud.

Synesis includes no Bible text: read alongside it in the translation you prefer.

Synesis is free, open-source software (GNU AGPL-3.0). No subscription and no in-app purchases.
```

## App Store, French

### Name (max 30 characters)

```text
Synesis : étude biblique
```

### Subtitle (max 30 characters)

```text
Des notes qui se relient
```

### Promotional text (max 170 characters)

```text
Tapez une référence biblique, elle devient un lien. Chaque verset, personnage et lieu rassemble ce que vous en avez écrit. Vos notes restent sur vos appareils.
```

### Keywords (max 100 bytes)

```text
bible,verset,carnet,discours,plan,citation,markdown,journal,chronologie,carte,hors ligne,lecture
```

### Description (max 4000 characters)

```text
Synesis est un carnet pour l’étude personnelle de la Bible, la préparation des réunions et les discours.

ÉCRIVEZ LA RÉFÉRENCE, LE LIEN SE FAIT
Tapez « Rm 12:2 » ou « 1 Co 13:4-7 » comme d’habitude. Synesis reconnaît la référence pendant que vous tapez, en français et en anglais, et la relie à ce verset.

UNE PAGE POUR CHAQUE CHOSE
Chaque livre, chapitre et verset de la Bible, et chaque lieu, personnage et concept dont vous parlez, a une page qui rassemble les notes qui le mentionnent.

DE LA RECHERCHE À L’ESTRADE
Gardez vos citations comme Extraits, chacun avec sa Source. Commencez une Composition et Synesis vous propose la matière qui partage ses étiquettes et ses passages. Organisez votre plan sur un Tableau, puis présentez le discours depuis une vue épurée, avec minuteur.

LA VUE D’ENSEMBLE
Placez personnages et événements sur une Chronologie de l’histoire biblique, suivez un voyage sur une Carte du monde biblique, et regardez vos notes se relier dans le Graphe.

VOS NOTES RESTENT LES VÔTRES
- De simples fichiers markdown, qu’Obsidian et tout éditeur de texte peuvent ouvrir.
- Ni compte, ni publicité, ni pistage.
- Fonctionne hors ligne.
- Appairez vos propres appareils en scannant un code : vos notes voyagent de l’un à l’autre, chiffrées de bout en bout. Ou gardez-les dans votre iCloud.

Synesis ne contient pas le texte de la Bible : lisez à côté, dans la traduction de votre choix.

Synesis est un logiciel libre et gratuit (GNU AGPL-3.0), sans abonnement ni achat intégré.
```

## Google Play, English

### Title (max 30 characters)

```text
Synesis: Bible Study Notes
```

### Short description (max 80 characters)

```text
Bible study notes that link themselves: type a scripture and it becomes a link.
```

### Full description (max 4000 characters)

```text
Synesis is a notebook for personal Bible study, meeting preparation and talks.

WRITE THE REFERENCE, GET THE LINK
Type "Rom 12:2" or "1 Co 13:4-7" the way you always do. Synesis recognises the reference as you type, in English and French, and links it to that verse.

A PAGE FOR EVERYTHING
Every Bible book, chapter and verse, and every place, character and concept you write about, has a page that gathers the notes that mention it.

FROM RESEARCH TO THE PLATFORM
Keep quotations as Clippings, each with its Source. Start a Composition and Synesis offers the material that shares its Tags and Passages. Arrange your outline on a Board, then give the talk from a clean view with a timer.

THE BIG PICTURE
Place people and events on a Timeline of Bible history, follow a journey across a Map of the Bible world, and see your notes connect in the Graph.

YOUR NOTES STAY YOURS
- Plain markdown files in your Documents folder, which Obsidian and any text editor can open.
- No account, no advertising, no tracking.
- Works offline.
- Pair your own phone, tablet and computer by scanning a code: your notes travel between them end-to-end encrypted.

WHY ALL FILES ACCESS
Synesis manages a folder of documents that you own. It asks for access to all files so that this folder can be in your shared Documents, where you, your other apps and your sync tool can open it. You can refuse: Synesis then keeps your notes in its private folder.

Synesis includes no Bible text: read alongside it in the translation you prefer.

Synesis is free, open-source software (GNU AGPL-3.0). No subscription and no in-app purchases.
```

## Google Play, French

### Title (max 30 characters)

```text
Synesis : étude biblique
```

### Short description (max 80 characters)

```text
Des notes d’étude biblique qui se relient : tapez une référence, le lien se fait
```

### Full description (max 4000 characters)

```text
Synesis est un carnet pour l’étude personnelle de la Bible, la préparation des réunions et les discours.

ÉCRIVEZ LA RÉFÉRENCE, LE LIEN SE FAIT
Tapez « Rm 12:2 » ou « 1 Co 13:4-7 » comme d’habitude. Synesis reconnaît la référence pendant que vous tapez, en français et en anglais, et la relie à ce verset.

UNE PAGE POUR CHAQUE CHOSE
Chaque livre, chapitre et verset de la Bible, et chaque lieu, personnage et concept dont vous parlez, a une page qui rassemble les notes qui le mentionnent.

DE LA RECHERCHE À L’ESTRADE
Gardez vos citations comme Extraits, chacun avec sa Source. Commencez une Composition et Synesis vous propose la matière qui partage ses étiquettes et ses passages. Organisez votre plan sur un Tableau, puis présentez le discours depuis une vue épurée, avec minuteur.

LA VUE D’ENSEMBLE
Placez personnages et événements sur une Chronologie de l’histoire biblique, suivez un voyage sur une Carte du monde biblique, et regardez vos notes se relier dans le Graphe.

VOS NOTES RESTENT LES VÔTRES
- De simples fichiers markdown dans votre dossier Documents, qu’Obsidian et tout éditeur de texte peuvent ouvrir.
- Ni compte, ni publicité, ni pistage.
- Fonctionne hors ligne.
- Appairez votre téléphone, votre tablette et votre ordinateur en scannant un code : vos notes voyagent de l’un à l’autre, chiffrées de bout en bout.

POURQUOI L’ACCÈS À TOUS LES FICHIERS
Synesis gère un dossier de documents qui vous appartient. Il demande l’accès à tous les fichiers pour que ce dossier puisse être dans vos Documents partagés, où vous, vos autres applications et votre outil de synchronisation pouvez l’ouvrir. Vous pouvez refuser : Synesis garde alors vos notes dans son dossier privé.

Synesis ne contient pas le texte de la Bible : lisez à côté, dans la traduction de votre choix.

Synesis est un logiciel libre et gratuit (GNU AGPL-3.0), sans abonnement ni achat intégré.
```
