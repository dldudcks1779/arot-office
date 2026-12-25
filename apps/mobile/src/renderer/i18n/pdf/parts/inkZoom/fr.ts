import type { zh } from './zh'

export const fr = {
  pdfInkZoomBar: 'Outils d’écriture en zoom',
  pdfInkZoomTitle: 'Écrire en zoom · {zoom}×',
  pdfInkZoomStrip:
    'Bande d’écriture. Ce que vous écrivez ici entre en plus petit dans le cadre de la page',
  pdfInkZoomBox: 'Cadre agrandi, faites glisser pour le déplacer',
  pdfInkZoomResize: 'Redimensionner le cadre',
  pdfInkZoomNext: 'Emplacement suivant',
  pdfInkZoomClose: 'Fermer l’écriture en zoom',
} as const satisfies Record<keyof typeof zh, string>
