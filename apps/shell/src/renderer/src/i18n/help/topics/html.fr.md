# L’éditeur HTML

L’éditeur HTML ouvre les .html / .htm avec deux modes : **Aperçu** (la page rendue) et **Source**.

- **Aperçu** : rendu réel ; les feuilles de style et images relatives se chargent à côté du fichier.
- **Inspecteur d’aperçu** : cliquez pour sélectionner un élément, double-cliquez pour modifier son texte sur place, supprimez via la barre d’outils, et demandez à l’IA au sujet de la sélection.
- **Diapositives** : une page de diapositives affiche une liste de diapositives à gauche de l'aperçu, dessinée par la page elle-même ; cliquez sur l'une pour l'afficher. Une modification qui recharge l'aperçu revient à la diapositive où vous étiez, et les touches tapées dans le texte d'une diapositive ne la font jamais défiler.
- **Mode source** : modifiez le HTML ; ctrl+F pour rechercher, Remplacer tout enregistre le balisage réécrit.
- **Enregistrement** : fidèle octet pour octet (BOM/CRLF/saut de ligne final préservés) ; un enregistrement sans modification ne réécrit rien.
- **Zoom** : ctrl+molette / pincement met le résultat à l’échelle de l’aperçu ; ctrl+Z dans l’aperçu annule la dernière modification.
- **Masquer à l'IA** : en mode source, clic droit sur une sélection — contenu d'élément, valeur d'attribut, chaînes de script — et le modèle voit un espace réservé ; la page rendue ne change jamais (détails au chapitre du panneau IA).

## Modifier les diapositives

La liste des diapositives à gauche est le plan même de la présentation : chaque miniature est dessinée par la page, et la diapositive affichée est mise en évidence dans la liste.

- **Parcourir les diapositives** : cliquez sur une miniature, puis utilisez les flèches (ou Page précédente/Page suivante, Début/Fin) pour afficher la diapositive précédente, suivante, première ou dernière. Le focus suit la liste, et la liste défile pour garder la miniature courante visible.
- **Ajouter, copier et supprimer** : faites un clic droit sur une miniature (ou appuyez sur Maj+F10 ou la touche menu) pour Nouvelle diapositive, Dupliquer, Monter, Descendre et Supprimer. Les mêmes actions ont des raccourcis : Ctrl/Cmd+M ou Entrée ajoute une diapositive après l'actuelle, Ctrl/Cmd+D la duplique, Suppr ou Retour arrière la supprime, et Ctrl/Cmd+Maj+flèche haut/bas la déplace. Vous pouvez aussi glisser une miniature vers un nouvel emplacement ; une ligne indique où elle atterrira, et Échap annule le glissement. La dernière diapositive ne peut pas être supprimée.
- **Déplacer une diapositive zoomée** : une diapositive est dessinée à sa taille propre puis mise à l'échelle pour tenir dans la fenêtre. Une fois zoomé, faites défiler, ou maintenez Espace (ou le bouton du milieu de la souris) et glissez pour déplacer la vue. Espace maintenu affiche un curseur de prise en main ; un appui bref sur Espace fait toujours défiler une page ordinaire vers le bas.
- **Modifier le texte et les éléments** : double-cliquez sur le texte d'une diapositive pour le modifier sur place ; Entrée (ou Maj+Entrée) insère un saut de ligne (`<br>`). Les éléments se copient, se coupent, se collent et se dupliquent avec Ctrl/Cmd+C/X/V/D ; sans sélection, le contenu collé est placé dans la diapositive affichée. Le panneau de style s'ouvre en colonne à côté de la diapositive et ne la recouvre donc jamais.
- **Rechercher et annuler** : Ctrl/Cmd+F cherche dans le code et passe à la diapositive qui contient la correspondance ; fermer la recherche remet la vue comme avant. Annuler et rétablir passent aussi à la diapositive qu'ils ont modifiée.
- **Notes de l'orateur** : la bande sous la diapositive contient les notes de la diapositive affichée. Elles sont enregistrées à l'endroit prévu par la page pour ses notes (`data-notes`, ou un élément `aside.notes`, comme la présentation l'utilise déjà) et validées quand vous cliquez ailleurs ou appuyez sur Ctrl/Cmd+Entrée. La bande peut être repliée et sa hauteur modifiée par son bord supérieur.
- **Présenter** : F5 lance la présentation en plein écran depuis la diapositive affichée, Ctrl+F5 ou Maj+F5 la présente dans l'onglet, et Échap ou F5 la termine. Les touches agissent aussitôt, sans cliquer d'abord sur la diapositive.

## La barre d’outils

Cliquez sur n’importe quel élément dans l’aperçu et une barre d’outils flotte au-dessus :

![La barre d’outils flottante sur un élément sélectionné](img/html-toolbar.png)

- **Fichier et historique** : Enregistrer, Enregistrer sous, Annuler, Rétablir, Rechercher ; l’interrupteur **Enregistrement automatique** écrit les modifications à intervalles réguliers.
- Bascule **Aperçu / Source** ; **Plein écran** affiche la page en plein écran.
- **Mise en forme** : gras, italique, agrandir/réduire la taille de police ; le **panneau de style** de l’élément sélectionné (couleurs et plus encore).
- **Insertion** : titre, paragraphe, tableau, image (par lien), et plus.
- **Actions sur l’image** (avec une image sélectionnée) : rogner, **Supprimer l’arrière-plan**, remplacer, verrouiller les proportions.
- **Actions sur l’élément** (avec un élément sélectionné dans l’inspecteur d’aperçu) : supprimer, dupliquer, monter/descendre.
- **Bouton IA** : ouvre le panneau IA ; demandez directement au sujet de l’élément sélectionné.

## Exportation

Menu Fichier, tout est local et tout demande où mettre le résultat :

- **Exporter en Word…** et **Exporter en PDF…** écrivent un vrai .docx ou .pdf.
- **Exporter en ODT…** écrit un .odt (texte OpenDocument) par la même conversion que l'export Word ; si quelque chose change ou disparaît en route, la liste s'affiche et vous confirmez d'abord.
- **Exporter en HTML (fichier unique)…** écrit un seul .html avec les images incorporées. Il n’écrasera pas le fichier que vous avez ouvert et il indique combien d’images il n’a pas pu incorporer.

## Insérer un squelette

Pour une page vide, **Insertion ▸ Insérer un squelette** écrit un document minimal en mode standards :

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Chaque partie est là pour une raison, ce qui explique que ce soit une commande plutôt que quelque chose à taper :

- le **doctype**, sinon l’aperçu tourne en mode quirks, où le dimensionnement des boîtes et la mise en page des tableaux suivent d’autres règles que celles que vous attendez ;
- le **`lang`**, sinon un lecteur d’écran n’a pas de langue pour lire la page et le navigateur choisit une police et un correcteur orthographique pour la mauvaise ;
- le **charset**, sinon une page en écriture non latine peut se décoder en caractères déformés.

La balise meta de viewport est volontairement absente : ceci se rend dans un volet de bureau, sans viewport mobile auquel elle s’appliquerait.

Le `lang` suit la langue d’interface de l’application : le squelette que vous insérez est donc celui pour lequel votre outillage est déjà configuré. Modifiez-le librement ensuite.

L’élément n’apparaît qu’en mode édition, et seulement tant que le document est vide — dès qu’il y a du contenu, il n’y a plus rien _dans quoi_ insérer un squelette.

## Modifier une équation

Saisissez une formule ou modifiez le LaTeX. Le HTML conserve la source pour la réédition.

Choisissez Insérer une équation dans la barre d’outils, saisissez une formule visuellement, par modèle ou en LaTeX, puis appliquez. Cliquez sur une formule enregistrée dans l’aperçu pour la modifier. Pour une formule en ligne, sélectionnez un paragraphe et désactivez la ligne séparée : la formule sera ajoutée à sa fin.

Une expression que le moteur de composition ne gère pas n’est pas perdue : la formule conserve sa source LaTeX et affiche le texte brut dans la page, que vous pouvez rouvrir pour la corriger.
