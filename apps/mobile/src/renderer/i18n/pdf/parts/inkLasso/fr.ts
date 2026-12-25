import type { zh } from './zh'

export const fr = {
  pdfInkLassoHint:
    "Entourez l'écriture au stylet pour la déplacer, la redimensionner, la faire pivoter, changer sa couleur ou la copier",
  pdfInkLassoMenu: 'Écriture sélectionnée',
  pdfInkLassoFrame: 'Sélection, faites glisser pour déplacer',
  pdfInkLassoResize: 'Redimensionner',
  pdfInkLassoRotate: 'Faire pivoter',
  pdfInkLassoCopy: 'Copier',
  pdfInkLassoCut: 'Couper',
  pdfInkLassoPaste: 'Coller',
  pdfInkLassoDelete: 'Supprimer',
  pdfInkLassoCopied: 'Copié',
  pdfInkLassoHasReplies:
    'Une écriture avec des réponses peut seulement être déplacée ou supprimée en entier',
} as const satisfies Record<keyof typeof zh, string>
