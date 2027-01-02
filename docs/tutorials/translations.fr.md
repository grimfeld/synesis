# Traductions

Une Traduction est un texte de la Bible dans une langue, suivi comme une étape de son histoire : la Septante, la Vulgate, le Nouveau Testament de Tyndale. Les textes dans les langues originales, comme le Texte massorétique, sont aussi des Traductions, marquées comme textes en langue originale. Chacune a sa page, avec sa langue et ses dates, et se place sur la chronologie dans sa propre section.

1. Créez-en une avec [Nouvelle Traduction](command:create.translation) : donnez un **Titre**, comme « Vulgate », et appuyez sur **Créer**. Sa page s'ouvre et affiche **Traduction** au-dessus du titre. Une nouvelle Traduction n'a ni langue, ni dates, ni marque.
2. Sous **Langue**, sur sa page, écrivez la langue avec vos propres mots, comme « latin » ou « hébreu et araméen », et appuyez sur Entrée. Sous **Dates**, donnez-lui un **Début** et une **Fin** avec leur ère, comme « 382 de n. è. » et « vers 405 de n. è. ». Chacune peut être une fourchette ou un siècle, comme « 250–150 av. n. è. » ou « IIIe siècle av. n. è. ». Les dates et la langue s'affichent alors sous le titre ; une langue vide n'y affiche rien.
3. Pour un texte dans les langues où la Bible a été écrite, comme le Texte massorétique, cochez **Texte en langue originale**. La page affiche alors **Texte en langue originale** au lieu de **Traduction**. Décochez-la pour revenir à **Traduction**.
4. Retrouvez vos Traductions : la barre latérale a un groupe **Traductions**, et [Aller à Chronologie](command:nav.timeline) montre chacune de celles qui sont datées dans une section **Traductions**, sous toutes les autres sauf les **Artefacts**. Cliquez sur le titre de la section pour la replier sur une ligne, comme « Traductions · 3 » ; **Types** la masque. Sur [Aller à Graphe](command:nav.graph), les Traductions ont leur propre couleur.
5. Essayez une fois : créez la page d'une Traduction que vous étudiez, avec sa langue et un début, puis ouvrez [Aller à Chronologie](command:nav.timeline) et retrouvez-la dans la section **Traductions**. La chronologie s'ouvre sur les années jusque vers 100 de n. è. : appuyez sur **Tout afficher** pour en voir une plus tardive, comme la Vulgate.

## À savoir

- Une Traduction est une page comme tout Sujet : elle a des Tags, un À propos, des liens entrants et des alias, se trouve avec [Rechercher](command:nav.search) (`type:traduction`) et peut être liée depuis n'importe quelle page. La renommer garde les liens vers elle.
- Une Bible imprimée que vous citez reste une Source, avec ses repères. Si vous l'étudiez aussi comme une étape de l'histoire, donnez-lui en plus une page Traduction, et liez les deux pages entre elles.
- La langue est du texte libre, car un même texte peut mêler plusieurs langues. Pour regrouper des Traductions par langue, donnez-leur un Tag.
- Une date sans ère, comme « 382 », n'est pas lue, et la Traduction reste alors hors de la chronologie. Une Traduction sans dates est tout de même dans la barre latérale, dans la recherche et sur le graphe.
- Dans Obsidian, une Traduction est une page markdown ordinaire dans le dossier `Translations`, avec sa langue, ses dates et sa marque dans ses métadonnées (`language`, `start`, `end`, `original_text`).
