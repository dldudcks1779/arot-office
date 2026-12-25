# Compétences

Une compétence est un ensemble d’instructions de travail pour l’IA. Notez une bonne fois ce que vous faites encore et encore — les étapes pour mettre au propre des notes de réunion, le ton d’un rapport, les points à vérifier à chaque fois — et vous pourrez l’appeler dans le panneau IA, ou l’IA s’en servira d’elle-même quand elle s’y prête. Une compétence est un dossier contenant un fichier `SKILL.md` dans un format ouvert : une compétence créée dans GenOffice fonctionne donc telle quelle dans Claude Code ou Codex.

## Activer et désactiver des compétences

**Paramètres ▸ Compétences** liste les compétences présentes sur ce PC, regroupées selon leur provenance. Chaque compétence apparaît sous son nom, comme dans les agents de programmation. Le champ de recherche en haut permet d’en trouver une par nom ou description. Une de vos compétences qui porte un titre affiche ce titre dans cette liste, dans la liste `/` et sur les pastilles, avec le nom en petit à côté. La recherche fonctionne aussi avec le titre. Un nom attribué par l’application (`skill-…`) ne s’affiche pas à côté du titre.

| Provenance                         | Contenu                                                                   | Au départ   |
| ---------------------------------- | ------------------------------------------------------------------------- | ----------- |
| **Intégrées**                      | Les compétences fournies avec GenOffice                                   | Activées    |
| **Mes compétences**                | Les compétences que vous avez ajoutées ou créées (`~/.ieumoffice/skills`) | Activées    |
| **Dossier des compétences Claude** | Les compétences de `~/.claude/skills`                                     | Désactivées |
| **Plugins Claude**                 | Les compétences des plugins Claude installés                              | Désactivées |
| **Dossier des compétences Codex**  | Les compétences de `~/.agents/skills`                                     | Désactivées |

- L’interrupteur active ou désactive une compétence. Le même réglage s’applique au panneau IA de chaque éditeur, à Ask AI dans l’accueil et à la fenêtre de l’agent.
- Pour une compétence activée, choisissez **L’IA décide** ou **Seulement sur appel**. Au départ, c’est L’IA décide. Avec Seulement sur appel, la compétence n’est utilisée que lorsque vous l’appelez vous-même. Pour une compétence désactivée, ce choix reste affiché, grisé, et vous pouvez le régler avant de la réactiver.
- Des compétences de provenances différentes peuvent porter le même nom. L’étiquette de provenance de chaque ligne permet de les distinguer. Quand deux compétences du même nom sont activées, une seule figure dans la liste `/` et est utilisée : la première dans l’ordre Mes compétences, Intégrées, Dossier des compétences Claude, Dossier des compétences Codex, Plugins Claude. La ligne de l’autre indique quelle compétence est utilisée à sa place.
- Le menu d’options contient **Voir le contenu**, **Modifier** (mes compétences uniquement), **Exporter (zip)** (mes compétences uniquement) et **Ouvrir le dossier**. Les compétences intégrées n’ont pas **Ouvrir le dossier**. **Où l’utiliser** ouvre directement l’endroit où l’on choisit les éditeurs dans lesquels la compétence est utilisée.
- Mes compétences se trouvent dans le dossier `~/.ieumoffice/skills`. Sous Windows, il s’agit de `C:\Users\<nom d’utilisateur>\.ieumoffice\skills`. **Ouvrir le dossier**, dans le menu d’options, ouvre le dossier de la compétence.
- **Mettre à la corbeille** déplace une de mes compétences dans la corbeille du système, d’où vous pouvez la restaurer. Si une compétence du même nom venant d’une autre source est désactivée, la confirmation affiche une case cochée pour la réactiver. Décochez-la pour la laisser désactivée.
- Une compétence intégrée se masque au lieu d’être supprimée : choisissez **Masquer**. **Afficher à nouveau**, en bas de la liste, la rétablit telle qu’elle était au départ.
- Pour modifier une compétence intégrée ou issue d’un autre programme, choisissez **Copier dans mes compétences**. La copie apparaît dans mes compétences et l’original est désactivé.
- Quand vous exportez une compétence qui a un modèle, le document modèle est aussi placé dans le zip. Vérifiez qu’il ne contient aucune information personnelle avant de l’exporter.
- **Exporter plusieurs**, en haut de la page, place les compétences que vous cochez dans un seul fichier zip, avec un dossier par compétence. La personne qui reçoit le zip l’ajoute comme n’importe quel zip de compétence et peut choisir lesquelles installer.

## Ajouter une compétence

1. Dans **Paramètres ▸ Compétences**, cliquez sur **Ajouter**.
2. Choisissez **Depuis un dossier**, **Depuis un fichier zip**, **Depuis un texte collé** ou **Depuis un lien GitHub**. Pour un texte collé, collez tout le `SKILL.md`, à partir de sa première ligne `---`, puis cliquez sur **Aperçu**. Pour GitHub, saisissez l’adresse d’un dépôt public, `owner/repo` ou la page d’une compétence sur skills.sh, puis cliquez sur **Rechercher**.
3. Vérifiez les compétences trouvées dans l’aperçu. Il indique le nombre et la taille des fichiers, la présence éventuelle de scripts, les adresses web citées dans le texte, le fichier de licence et les lignes à lire avant d’installer. **Voir le contenu**, sous une compétence, ouvre le texte de son `SKILL.md` et ses fichiers texte pour les lire avant d’installer.
4. Cochez uniquement les compétences à installer et cliquez sur **Installer**. Les compétences installées sont activées d’emblée.

Sous l’aperçu figure toujours ce message : « N’installez que des compétences provenant de sources de confiance. Une compétence donne des instructions à l’IA et, dans la fenêtre de l’agent, elle peut exécuter des scripts. » Lisez une compétence d’origine inconnue avant de l’installer.

- Si mes compétences en contient déjà une du même nom, choisissez **Remplacer** ou **Ignorer** sur cette ligne. **Remplacer** conserve les réglages de la compétence : activée ou non, L’IA décide / Seulement sur appel et où l’utiliser.
- Vous pouvez aussi déposer le fichier zip d’une compétence ou un fichier `SKILL.md` sur n’importe quelle fenêtre de GenOffice. **Paramètres ▸ Compétences** s’ouvre avec le même aperçu. Un zip compte comme une compétence lorsque `SKILL.md` se trouve à sa racine ou que chaque dossier de premier niveau en contient un ; pour tout autre zip déposé seul, **Paramètres ▸ Compétences** indique « Aucune compétence trouvée ». Un fichier `SKILL.md` arrive seul : mettez dans un zip une compétence qui a d’autres fichiers.
- **Lignes à lire avant d’installer** : ce sont les lignes qui demandent à l’IA d’ignorer les instructions précédentes, de vous cacher quelque chose ou de suivre des instructions venant d’une adresse extérieure, ainsi que les chemins `../` qui pointent hors du dossier de la compétence. Chacune indique son fichier et sa ligne. Elles n’empêchent pas l’installation, et une compétence sans ces lignes n’est pas sûre pour autant.
- Pour télécharger depuis GitHub, GenOffice se connecte uniquement à `github.com`, `api.github.com` et `codeload.github.com`, et n’envoie aucune donnée de connexion. Si l’archive est trop volumineuse ou échoue aux contrôles de sécurité, rien n’est installé.
- La page d’une compétence sur skills.sh (`https://skills.sh/owner/repo/skill`) est lue comme cette compétence dans le dépôt GitHub `owner/repo`. GenOffice ne se connecte pas à skills.sh.
- **Nouvelle compétence** ouvre un éditeur vide où vous rédigez vous-même le nom, la description et les instructions. Le champ **Titre**, en haut, accepte un titre dans n’importe quelle langue ; le nom est rempli à partir du titre et vous pouvez le modifier. Si une compétence activée d’une autre source porte le même nom, une question vous est posée avant l’enregistrement, et enregistrer désactive cette compétence. Si le titre ne contient ni lettre latine ni chiffre, le nom est rempli avec `skill-` suivi de quelques caractères. Le nom sert aux autres programmes et à l’appel avec `/` ; vous pouvez le laisser tel quel.

## Rechercher des mises à jour

- Pour une compétence installée depuis GitHub, **Rechercher des mises à jour** dans le menu d’options vérifie s’il y a du nouveau contenu. GitHub n’est contacté que lorsque vous cliquez dessus.
- Si rien n’a changé, le message « À jour » s’affiche. Sinon, examinez les fichiers modifiés et l’aperçu, puis cliquez sur **Mettre à jour**.
- Si vous avez vous-même modifié la compétence après l’avoir installée, « Vos propres modifications seront perdues » s’affiche aussi.
- La mise à jour conserve l’état activé ou désactivé de la compétence, le choix L’IA décide / Seulement sur appel et où l’utiliser.

## Revenir à une version précédente

Quand vous modifiez l’une de vos compétences, en installez une autre du même nom à sa place ou la mettez à jour, la version d’avant est conservée. Elle ne va pas à la corbeille.

- **Versions précédentes**, en bas de **Voir le contenu** ou de **Modifier**, liste les versions conservées, de la plus récente à la plus ancienne, avec la date, la raison et la taille de chacune.
- **Voir les différences** montre quelles lignes de `SKILL.md` reviendraient, lesquelles disparaîtraient et quels autres fichiers changeraient.
- **Revenir à cette version** remet les fichiers de cette version tels qu’ils étaient. La version actuelle est conservée elle aussi : vous pourrez y revenir. L’état activé ou non et le moment d’utilisation restent tels que vous les avez réglés.
- Les versions conservées restent tant que vous ne les supprimez pas. **Supprimer** en supprime une définitivement.
- Les versions se trouvent dans le dossier `~/.ieumoffice/skill-history`. **Mettre à la corbeille** sur une compétence envoie aussi ses versions conservées à la corbeille.

## Appeler une compétence dans le panneau IA

1. Tapez `/` ou `$` au début de la zone de saisie de l’IA ou juste après une espace. La liste des compétences activées s’affiche.
2. Continuez à taper pour affiner la liste. Par exemple, `/meet` trouve `meeting-minutes`. Les mots de la description marchent aussi : `/compte` la trouve également.
3. Choisissez-en une avec les flèches et appuyez sur Entrée ou Tab. La compétence devient une pastille au-dessus de la zone de saisie.
4. Écrivez ce que vous voulez et envoyez. GenOffice joint le contenu de la compétence à la demande.

- Dans le panneau IA d’Excel, `$` n’ouvre la liste qu’au tout début de la zone de saisie, pour ne pas gêner les adresses de cellule comme `$A$1`.
- Vous pouvez ajouter plusieurs pastilles et en retirer une avec ×. Échap ferme seulement la liste ; il n’arrête pas l’exécution de l’IA.
- **Gérer les compétences…**, en bas de la liste, ouvre **Paramètres ▸ Compétences**.
- Les pastilles restent sur le message envoyé et dans la conversation enregistrée. Quand vous rouvrez une conversation et envoyez à nouveau, le contenu actuel de la compétence est relu. Une compétence supprimée ou désactivée entre-temps apparaît comme « Indisponible » sur sa pastille.
- Si le texte des compétences à joindre est trop long, « Les compétences sont trop volumineuses pour être envoyées » s’affiche et rien n’est envoyé.

## Les compétences que l’IA utilise d’elle-même

- Pour les compétences activées et réglées sur L’IA décide, les noms et les descriptions sont fournis à l’IA sous forme de liste. Quand l’une d’elles convient à la demande, l’IA en prend le contenu et l’utilise.
- Quand l’IA utilise une compétence, la conversation affiche « Compétence 〈nom〉 utilisée ».
- L’IA décide d’après la description si elle utilise une compétence. Une description qui précise dans quels cas la compétence doit servir l’aide à bien choisir.

## Créer une compétence en le demandant

1. Dans le panneau IA, dites par exemple « Enregistre ce qu’on vient de faire comme compétence » ou « Crée une compétence qui rédige les rapports dans notre style maison ».
2. L’IA repère les étapes et les règles qui méritent d’être reprises et affiche une carte **Nouvelle compétence**. Les valeurs propres à cette fois-ci, comme les noms et les dates, restent hors des instructions.
3. Vérifiez et modifiez le nom, la description et les instructions sur la carte. Le nom est ce qu’affiche la liste des compétences et ce que vous tapez après `/` : lettres anglaises minuscules, chiffres et traits d’union. Le champ **Titre**, au-dessus du nom, reçoit le titre affiché dans la liste, dans n’importe quelle langue.
4. Cliquez sur **Enregistrer**. La nouvelle compétence est ajoutée à mes compétences, activée, et apparaît aussitôt dans la liste `/`.

- Aucun fichier n’est écrit tant que vous n’avez pas cliqué sur **Enregistrer**. Si vous cliquez sur **Annuler**, la conversation la garde seulement comme « Proposition de compétence non enregistrée ».
- Vous pouvez aussi demander à modifier une compétence existante, par exemple « Adapte la compétence de compte rendu à notre façon de faire ». La carte s’intitule alors **Modifier la compétence**. Une de mes compétences est écrasée avec **Remplacer** ; une compétence intégrée ou issue d’un autre programme est enregistrée comme copie dans mes compétences et l’original est désactivé.

## Choisir où utiliser une compétence

Une compétence qui ne convient qu’à un type de document, comme la mise en forme de diapositives ou le rangement d’un tableur, peut n’apparaître que dans le panneau IA de cet éditeur. Dans les autres éditeurs, la liste `/` et la liste des compétences que l’IA utilise d’elle-même raccourcissent, et l’IA choisit plus souvent la bonne compétence.

- Pour une de mes compétences, ouvrez **Modifier** et choisissez **Tous les éditeurs** ou **Seulement ces éditeurs** sous **Où l’utiliser**. Les éditeurs choisis sont écrits dans le fichier de la compétence et la suivent quand vous l’exportez ou la passez à un autre programme. **Seulement ces éditeurs** commence sans aucun éditeur coché ; **Tout cocher** et **Tout décocher** les changent tous d’un coup.
- Pour une compétence intégrée ou celle d’un autre programme, changez-le sous **Où l’utiliser** dans **Voir le contenu**. Ce choix est enregistré uniquement dans les réglages de ce PC ; le fichier de la compétence ne change pas.
- Une compétence qui n’est pas utilisée dans tous les éditeurs l’indique sur sa ligne, par exemple « Utilisée dans : Présentation ».
- Quand l’IA crée une compétence qui ne convient qu’à un format, elle propose aussi où l’utiliser ; sinon elle laisse tous les éditeurs. Vous pouvez le changer sous **Où l’utiliser** sur la carte avant d’enregistrer.
- Demander à l’IA sur l’accueil et la fenêtre agent utilisent toutes les compétences activées, quel que soit l’endroit choisi.

## Joindre un document comme modèle

Quand vous créez une compétence dans le panneau IA d’un éditeur, le document en cours peut l’accompagner comme modèle. Cochez **Enregistrer aussi ce document comme modèle** sur la carte : le bouton se dédouble.

- **Créer un modèle vierge** : une copie du document s’ouvre dans un nouvel onglet, « Aperçu du modèle - 〈titre〉 », et l’IA de cet onglet efface les valeurs remplies comme les noms, les dates et les informations personnelles. Relisez l’onglet, retouchez-le à la main si besoin, puis cliquez sur **Enregistrer cet onglet comme modèle** ; l’onglet tel qu’il est à ce moment-là devient le modèle.
- **Enregistrer le document tel quel** : enregistre le document en cours comme modèle sans le modifier. Si le document contient des parties que vous avez masquées pour l’IA, ce bouton est bloqué, afin que le contenu masqué ne se retrouve pas tel quel dans le modèle.
- Le modèle est conservé comme copie du document dans le dossier de la compétence. Le document d’origine ne change pas.

## Utiliser une compétence avec modèle

- Une compétence qui a un modèle affiche **Contient un modèle** dans la liste.
- Appelez-la sous forme de pastille et envoyez : une copie du modèle s’ouvre comme nouveau document sans titre, et l’IA de cet onglet poursuit votre demande. Le panneau d’origine garde « Travail avec le modèle dans un nouvel onglet » et **Aller à l’onglet**.
- Quand l’IA choisit d’elle-même une compétence avec modèle, aucun onglet ne s’ouvre tout de suite. La conversation affiche à la place un bouton **Ouvrir un nouveau document à partir de ce modèle**.
- Appelée dans un document qui a déjà du contenu, elle demande où travailler au lieu d’ouvrir un onglet tout de suite. **Le faire dans ce document** modifie le document actuel selon la compétence, sans nouvel onglet (le fichier modèle n’est pas ouvert). **Nouveau document à partir du modèle (joindre celui-ci)** ouvre la copie du modèle dans un nouvel onglet et envoie le document actuel au panneau IA de cet onglet en pièce jointe. Pour le joindre, le document actuel doit être enregistré. S’il ne l’a jamais été ou a des modifications non enregistrées, le panneau le signale, et **Ouvrir sans joindre** ouvre la copie sans lui. Le bouton affiché quand l’IA choisit elle-même une compétence à modèle joint lui aussi un document qui a du contenu. Les éditeurs Markdown et PDF n’acceptent pas de pièces jointes : un modèle qui s’y ouvre ne reçoit rien.
- Vous choisissez généralement l’emplacement du nouveau document lors du premier enregistrement. Les éditeurs Markdown et HTML enregistrent comme toujours dans le dossier par défaut. Le fichier modèle lui-même reste inchangé.

## Compétences avec scripts

- Dans le panneau IA normal et dans Ask AI de l’accueil, les scripts d’une compétence ne s’exécutent jamais. Seul le texte de la compétence parvient à l’IA.
- Une compétence avec scripts affiche **Contient des scripts · fonctionne pleinement dans la fenêtre de l’agent**, et l’ajouter comme pastille affiche « Les scripts de cette compétence ne s’exécutent pas dans le panneau IA normal ». L’envoi n’est pas bloqué.
- `hangeul-gosu` n’affiche pas cette mention, et l’avertissement n’apparaît pas dans le panneau IA de l’éditeur Hangul. Là, l’application crée elle-même le document avec le Python qu’elle embarque.
- Pour utiliser aussi les scripts, appelez la compétence dans la fenêtre de l’agent. Voir [Mode agent](help://agent-mode).

## Compétences intégrées

| Compétence                    | Ce qu’elle fait                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `meeting-minutes`             | Transforme les notes de réunion en compte rendu qui fait ressortir les décisions et les actions                                                                                                                                                                                                                                                        |
| `internal-comms`              | Rédige annonces, lettres d’information, points d’avancement, FAQ et autres messages internes                                                                                                                                                                                                                                                           |
| `humanizer`                   | Repère les tournures qui sonnent écrites par une IA et les rend naturelles                                                                                                                                                                                                                                                                             |
| `copy-editing`                | Relit un texte anglais déjà écrit pour le rendre plus clair et plus concis                                                                                                                                                                                                                                                                             |
| `find-skills`                 | Trouve dans la fenêtre de l’agent les compétences utiles et propose de les installer                                                                                                                                                                                                                                                                   |
| `administration-report`       | Aligne un rapport sur la directive du ministère coréen de l'Intérieur : phrases rédigées, numérotation normalisée, polices disponibles partout, tableaux simples                                                                                                                                                                                       |
| `administration-report-draft` | Rédige un rapport administratif de zéro au format du ministère : sections, numérotation Ⅰ·1·가, phrases rédigées, titres de tableaux et polices disponibles partout                                                                                                                                                                                    |
| `docx`                        | Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer, modifier et lire des fichiers .docx dans le dossier du projet. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice ou pandoc installé sur ce PC                                                  |
| `pptx`                        | Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer, modifier et lire des fichiers .pptx dans le dossier du projet. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice ou Poppler installé sur ce PC                                                 |
| `xlsx`                        | Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer et modifier des fichiers .xlsx dans le dossier du projet et recalculer leurs formules. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice installé sur ce PC                                     |
| `pdf`                         | Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour lire, fusionner et diviser des fichiers .pdf dans le dossier du projet et remplir des formulaires. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme Poppler ou qpdf installé sur ce PC                           |
| `hangeul-gosu`                | Crée des documents Hangul (.hwpx) soigneusement mis en page : rapports, plans, courriers officiels, avis, bulletins et fiches d'activité. Remplit aussi les formulaires reçus et vérifie le texte, les chiffres et l'impression. Tout ce qu'il faut est fourni avec l'application : rien d'autre à installer                                           |
| `hwp-document`                | Rédige un nouveau document .hwp ou .hwpx à partir de zéro : choisit la structure d’un rapport, d’un plan, d’un avis, d’une lettre officielle ou d’un compte rendu, écrit dans le style du document et vérifie le résultat                                                                                                                              |
| `hwp-worksheet`               | Crée en document Hangul une évaluation formative, une fiche d’exercices ou un quiz : des questions liées aux objectifs d’apprentissage, des distracteurs qui révèlent les erreurs de compréhension, une mise en page A4 avec ligne de nom et lignes de réponse, et une page de corrigé qui explique chaque mauvais choix                               |
| `school-documents`            | Rédige en document Hangul les documents administratifs d’une école (projets de décision et lettres officielles, plans, lettres aux parents, comptes rendus, procès-verbaux) : demande les faits nécessaires, laisse les inconnues en ○○, écrit dates, heures, montants et pièces jointes selon les règles officielles et vérifie les calculs du budget |
| `mindmap`                     | Construit une carte mentale à partir d’un sujet ou de documents : trois à sept branches principales équilibrées, des titres courts avec le détail dans les notes, et une vérification de la structure à la fin                                                                                                                                         |
| `diagram`                     | Dessine un diagramme clair : choisit le type adapté, garde un seul sens de lecture, des libellés courts et peu de couleurs, puis vérifie les chevauchements et les formes isolées                                                                                                                                                                      |
| `html-document`               | Crée un document HTML agréable à lire à l’écran et propre à l’impression : fixe d’abord le lecteur, la longueur et le papier, puis vérifie les pages et le contenu                                                                                                                                                                                     |

`copy-editing` est conçue pour les textes marketing en anglais. `find-skills` fonctionne uniquement dans la fenêtre de l’agent. Dans **Voir le contenu** d’une compétence intégrée, la description est dans la langue de l’interface et les instructions sont le texte donné à l’IA, affiché tel quel (en anglais). `docx`, `pptx`, `xlsx` et `pdf` fonctionnent uniquement dans la fenêtre Agent ; ils exécutent des scripts avec le Python et les paquets fournis avec l’application, et certaines étapes demandent des programmes comme LibreOffice, pandoc ou Poppler installés sur ce PC. `hwp-document`, `mindmap`, `diagram` et `html-document` ne servent chacun que dans l’éditeur auquel ils sont destinés. `hangeul-gosu` crée des documents Hangul dans le panneau IA de l’éditeur Hangul et dans la fenêtre de l’agent. Tout ce qu’il faut est fourni avec l’application : rien d’autre à installer. Les anciennes compétences Hangul `hwp-document`, `hwp-worksheet`, `school-documents` et `hwp-official-prose` y sont regroupées et n’apparaissent plus dans la liste ; elles ne reviennent que si l’application ne peut pas utiliser le Python qu’elle inclut. Dans l’éditeur Hangul, `administration-report` et `administration-report-draft` lui cèdent aussi la place. Les sujets d’examen se font toujours avec `hwp-exam-paper`. Si vous désactivez ou masquez `hangeul-gosu`, les anciennes compétences Hangul et les deux compétences administratives reviennent aussi dans l’éditeur Hangul.

## Dans la fenêtre de l’agent

- La fenêtre de l’agent suit les mêmes réglages d’activation dans **Paramètres ▸ Compétences**, et on y appelle les compétences de la même façon, avec `/` ou `$` dans la zone de saisie.
- Les compétences des dossiers `.claude/skills` et `.agents/skills` du projet sont utilisées dans cette session sans avoir besoin d’être activées.
- La liste des compétences est fixée au démarrage de la session. Si vous activez ou désactivez des compétences pendant une session, « Les compétences modifiées s’appliquent à partir de la prochaine session » s’affiche.
- Quand l’agent crée une compétence, la même carte apparaît dans la fenêtre. Pour le modèle, choisissez parmi les documents ouverts dans des onglets et les fichiers du dossier du projet.
- Quand l’agent trouve une compétence qui mérite d’être installée, une proposition d’installation apparaît. Ouvrez-la avec **Ouvrir l’aperçu** et cliquez vous-même sur **Installer** ; sinon, rien n’est installé. Une compétence installée est disponible à partir de la prochaine session.
