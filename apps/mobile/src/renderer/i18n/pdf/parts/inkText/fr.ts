import type { zh } from './zh'

export const fr = {
  pdfInkTextHint:
    'Touchez un espace vide pour ajouter une zone de texte. Faites glisser une zone pour la déplacer, touchez-la pour la modifier ; touchez le texte du document pour le changer sur place.',
  pdfInkTextResize: 'Faire glisser pour changer la largeur de la zone',
  pdfInkTextRedrawOthers:
    'Les zones de texte créées dans d’autres applications sont redessinées et changeront légèrement d’aspect.',
  pdfInkTextReplied:
    'Une zone de texte avec des réponses ne peut pas changer de texte ni de style. Vous pouvez seulement la déplacer ou la supprimer.',
} as const satisfies Record<keyof typeof zh, string>
