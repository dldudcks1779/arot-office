# Note vocale : enregistrer et lire qui a dit quoi

Une note vocale enregistre une réunion, un entretien ou un cours et le transforme en texte, en distinguant les personnes qui parlent. Tout se passe sur votre ordinateur, et le son n'est envoyé nulle part.

![L'écran de départ : le microphone, son niveau et la langue parlée](img/voice-start.png)

## Enregistrer

- Choisissez **Note vocale** sur l'écran d'accueil et dites quelque chose. Si la barre bouge, le microphone fonctionne. Appuyez ensuite sur **Démarrer l’enregistrement**. Prévenez d'abord toutes les personnes présentes.
- Pendant l'enregistrement, écrivez dans le grand champ **Notes**. Entrée commence un nouveau paragraphe, et chaque paragraphe garde l'heure à laquelle vous l'avez commencé. Maj+Entrée va seulement à la ligne. **Ajouter un repère** marque l'instant présent.
- À la fin, appuyez sur **Terminer l’enregistrement**. Avec **Plus tard**, l'enregistrement attend sur l'écran d'accueil, sous **Enregistrements non sauvegardés**, jusqu'à ce que vous l'y supprimiez.
- **Poursuivre l’enregistrement** ajoute la suite à la fin de la note ouverte.
- **Ouvrir un fichier audio** crée une note à partir d'un enregistrement que vous avez déjà, par exemple sur un téléphone. Les fichiers m4a, mp3, wav, aac, flac, ogg, opus, webm et mp4 s'ouvrent. Le fichier d'origine ne change pas.

## Quand l'enregistrement continue, et quand il s'arrête

| Ce qui arrive                                                                                                        | Ce que fait l'enregistrement                                                                                               |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Vous travaillez dans un autre onglet, ou fermez l'onglet ou la fenêtre en choisissant **Continuer l’enregistrement** | Il continue. Le bouton **Enregistrement en cours** en haut vous y ramène.                                                  |
| L'application plante                                                                                                 | Il continue, et l'application se rouvre.                                                                                   |
| Le microphone est débranché                                                                                          | Il continue avec un autre microphone et vous dit lequel.                                                                   |
| Aucun son ne vient du microphone                                                                                     | Il continue et vous prévient. Dans ce message, vous pouvez essayer un autre microphone.                                    |
| L'ordinateur se met en veille, ou vous fermez le portable                                                            | Il s'arrête. Il reprend seul si l'ordinateur se réveille dans les 10 minutes. Au-delà, la question vous est d'abord posée. |
| L'ordinateur s'éteint                                                                                                | Il se termine. Ce qui a été enregistré jusque-là est conservé.                                                             |
| Le disque est plein                                                                                                  | Il est sauvegardé et se termine. Vous êtes averti avant.                                                                   |

## Obtenir le texte

- La première fois, il vous est proposé de télécharger les modèles de reconnaissance vocale, environ 500 Mo. Ensuite, tout fonctionne sans Internet.
- 14 langues sont comprises, dont l'anglais, le coréen, le japonais et le chinois, et jusqu'à 8 personnes sont distinguées.
- La durée dépend de votre ordinateur. Vous pouvez continuer à travailler et corriger le texte déjà présent.
- Un ordinateur branché sur le secteur et qui a assez de mémoire libre (16 Go ou plus au total) commence pendant l’enregistrement. Même un long enregistrement a donc son texte peu après la fin.
- Le texte n'est pas parfait. Les noms, les nombres et les moments où plusieurs personnes parlent à la fois sont souvent faux. Appuyez sur l'heure à côté d'un paragraphe pour écouter à partir de là.

## Corriger le texte et les intervenants

![Une note : les intervenants et les mémos à gauche, le texte à droite et le lecteur en bas](img/voice-note.png)

- Saisissez un nom dans la liste des intervenants : il change dans tout le texte. Appuyez sur un nom dans le texte pour changer qui a dit ce paragraphe.
- Vos mémos et vos repères apparaissent dans le texte, à leur heure. Désactivez **Mémos dans le texte** pour ne les garder que dans la liste de gauche.
- Si une personne a été prise pour deux, appuyez sur **Fusionner** et choisissez les deux. Si la note signale que deux personnes semblent être la même, écoutez-les avant de décider.
- F8 lance et arrête la lecture, F7 recule de 5 secondes et F9 avance. Ctrl+F recherche et remplace des mots.
- **Transcrire à nouveau**, dans le menu de la note, remplace tout le texte, par exemple après le choix d'une autre langue. Annuler rétablit l'ancien texte.

## Créer des documents et envoyer une note

- **Créer un document** crée un document HWP, Word ou Excel, du Markdown, du texte brut, du CSV ou des sous-titres, avec ou sans les noms, les heures et les mémos. Dans Excel et CSV, chaque prise de parole est une ligne, avec le début, la fin, l'intervenant et les paroles dans des colonnes distinctes.
- Pour donner la note à quelqu'un, choisissez **Note vocale** dans la même fenêtre. **Texte seul** laisse le son de côté. Votre propre note ne change pas.
- Un fichier de note contient le son, le texte et vos mémos. Toute personne qui a le fichier peut l'écouter.
- **Supprimer le son, garder le texte** réduit beaucoup la taille du fichier. Cette action est irréversible, et vous ne pourrez plus écouter la note ni la transcrire à nouveau.

## Demander à l'IA

- Le [panneau IA](help://ai-panel) peut rédiger le compte rendu, lister les décisions et corriger les mots mal compris. Un bouton annule tout ce qu'une réponse a changé.
- Vous pouvez aussi demander la transcription en fichier Excel ou Word. L'IA ne réécrit pas le texte : l'application crée le fichier mot pour mot.
- Seul le texte est envoyé, quand vous envoyez un message, à l'IA que vous avez choisie. Le son n'est jamais envoyé.

## Pas encore possible

- Du texte qui apparaît pendant que les gens parlent.
- Enregistrer l'autre côté d'une réunion en ligne. Seul ce que le microphone entend est enregistré.
- La transcription sur les ordinateurs Windows à processeur ARM. L'enregistrement et l'écoute y fonctionnent.
