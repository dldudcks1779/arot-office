import type { zh } from './zh'

export const fr = {
  inkPen: 'Stylo',
  inkPenHint:
    'Écrire au stylo. Choisissez stylo-plume ou stylo à bille, épaisseur et couleur sous ▾. Le stylo-plume suit la pression d’une tablette graphique',
  inkPenMenu: 'Type, épaisseur et couleur du stylo',
  inkFountain: 'Stylo-plume',
  inkBallpoint: 'Stylo à bille',
  inkKind: 'Type',
  inkWidth: 'Épaisseur',
  inkColor: 'Couleur',
  inkHighlighter: 'Surligneur libre',
  inkHighlighterHint:
    'Tracez à main levée un trait translucide qui ne s’accroche pas au texte. Marquez une pause à la fin pour le rendre droit. Clic droit : couleur et épaisseur',
  inkTextBox: 'Zone de texte d’annotation',
  inkTextBoxHint:
    'Ajoute du texte comme zone de texte d’annotation. Les autres applications PDF l’affichent comme annotation, et le texte du document reste inchangé',
  inkEraser: 'Gomme',
  inkEraserHint:
    'Gomme — efface aussi l’écriture, les formes et les surlignages enregistrés. Les signatures et les surlignages avec note ne sont pas effacés',
  inkTextPlaceholder: 'Saisissez du texte',
  inkTextDone: 'Terminé',
  inkTextBold: 'Gras',
  inkTextFont: 'Police',
  inkTextSize: 'Taille',
  inkTextColor: 'Couleur du texte',
  inkSelectSaved: 'Cliquer pour sélectionner',
  inkTextUndrawable:
    'Cette police ne contient pas certains caractères. Choisissez une autre police ou retirez-les.',
  inkRedrawOthers: 'L’écriture faite dans d’autres applications changera légèrement d’aspect.',
  inkMemoSkip: 'Pour supprimer un surlignage avec une note, cliquez dessus puis supprimez-le.',
  inkLocked: 'Cette annotation est verrouillée et ne peut pas être modifiée.',
  inkRepliedWhole: 'L’écriture qui a reçu des réponses est toujours supprimée en entier.',
  inkRewriteSkipped:
    'Les modifications d’écriture de la page {pages} n’ont pas pu être enregistrées et sont restées telles quelles',
  inkTextBoxSkipped:
    'Les zones de texte d’annotation de la page {pages} n’ont pas pu être enregistrées',
  inkMarginSkipped: 'Les changements de marge de la page {pages} n’ont pas pu être enregistrés',
  inkMoveSkipped: 'Les déplacements d’annotations de la page {pages} n’ont pas pu être enregistrés',
  inkTextEdit: 'Modifier le texte',
  inkTextBoxReplied:
    'Une zone de texte avec des réponses ne peut pas changer de texte ni de style. Vous pouvez seulement la déplacer ou la supprimer.',
  inkTextBoxTarget:
    'Cliquer pour sélectionner · glisser pour déplacer · double-cliquer pour modifier le texte',
  inkTextBoxResize: 'Faire glisser pour changer la largeur de la zone',
  inkColorBlack: 'Noir',
  inkColorBlue: 'Bleu',
  inkColorRed: 'Rouge',
  inkColorGreen: 'Vert',
  inkColorYellow: 'Jaune',
  inkColorPink: 'Rose',
  inkColorOrange: 'Orange',
  inkEngineLoading:
    'Les outils d’écriture manuscrite sont en cours de préparation. Réessayez dans un instant.',
} satisfies Record<keyof typeof zh, string>
