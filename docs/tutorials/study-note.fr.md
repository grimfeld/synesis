# Note d’étude

Une note d’étude est la seule note que vous écrivez à côté d’une Source entière, comme l’article que vous préparez pour la réunion. Au lieu de nombreuses petites notes, tout ce que vous voulez dire sur l’article va au même endroit, partagé en sections par vos propres titres, une par paragraphe que vous commenterez. C’est une note ordinaire qui cite la Source sans repère, accessible depuis la page de la Source.

1. Ouvrez un article que vous étudiez avec [Rechercher](command:nav.search), puis lancez [Note d’étude](command:source.studyNote), aussi le bouton en forme de carnet dans l’en-tête de la page. Sa note d’étude s’ouvre à côté de l’article (dans le même volet sur un téléphone). S’il n’en a pas encore, elle est commencée, intitulée « Notes — » suivi du titre de la Source, et cite déjà la Source.
2. Écrivez une section par paragraphe que vous voulez commenter. Sur une nouvelle ligne, tapez le paragraphe, par exemple `par. 18`, et lancez deux fois [Changer le niveau de titre](command:editor.heading) : la ligne devient le titre `## par. 18`. Un titre `###` en dessous contient un point de ce paragraphe. Passages, liens et tags fonctionnent comme dans toute note, et les titres sont du markdown ordinaire, qu’Obsidian affiche de la même façon.
3. Passez d’une section à l’autre avec le **Plan** du panneau latéral : il liste les titres de la note, chaque point `###` en retrait sous son paragraphe. Cliquez sur `par. 12` et sa section vient en haut de la note, surlignée dans le Plan ; quand vous faites défiler, le surlignage suit la section où vous êtes.
4. Cliquez sur la page de l’article et lancez de nouveau [Note d’étude](command:source.studyNote). La même note s’ouvre au lieu d’une deuxième : l’article garde une seule note d’étude, quel que soit le nombre de fois où vous y revenez.
5. Essayez une fois : ouvrez une Source que vous lisez avec [Rechercher](command:nav.search), ou ajoutez-en une avec [Nouvelle Source](command:create.source), lancez [Note d’étude](command:source.studyNote) et écrivez votre première section sous un titre de votre choix. Pour retirer la note, utilisez le bouton **Supprimer** dans son en-tête.

## À savoir

- La note ouverte est la plus récemment modifiée qui cite toute cette Source sans repère. Une note avec un repère (`par. 12`) porte sur un seul endroit de la Source et ne compte jamais, pas plus qu’une note qui cite seulement une de ses parties.
- Une note créée avec [Nouvelle note](command:create.note) peut citer sa Source depuis le champ Source de la fenêtre. Chaque Source de la liste montre son genre et les Sources où elle se trouve, ce qui distingue deux chapitres « Introduction » ; taper le titre d’un livre liste aussi ses chapitres, après les Sources dont le titre correspond. « Créer » sur un nom absent de la liste ouvre un petit panneau pour choisir son genre (un chapitre ou un numéro peut être placé dans un livre ou un périodique) ; rien n’est écrit avant son bouton Créer, ou celui de la fenêtre.
- Renommez la note d’étude comme vous voulez : elle est retrouvée par sa propriété `source`, pas par son titre.
- Un titre qui ressemble à un repère (`par. 12`) n’est qu’un titre : les sections restent là où vous les avez écrites.
- Sur un téléphone, le **Plan** est dans le volet coulissant du panneau latéral, qui se ferme quand vous choisissez un titre.
- En [mode lecture](command:editor.reading), le bouton ouvre une note d’étude existante mais n’en commence jamais une. S’il n’y en a pas, il est grisé et dit pourquoi.
