import type { zh } from './zh'

export const nl = {
  scanBookTabSource: 'Bron',
  scanBookKindLabel: 'Verwerkingstype',
  scanBookKindDocument: 'Document',
  scanBookKindBook: 'Boek',
  scanBookLayoutLabel: 'Pagina-indeling',
  scanBookLayoutSingle: 'Eén pagina',
  scanBookLayoutSpread: 'Twee pagina’s',
  scanBookOrderLabel: 'Paginavolgorde',
  scanBookOrderLeftFirst: 'Links eerst',
  scanBookOrderRightFirst: 'Rechts eerst',
  scanBookFingerTitle: 'Vingers verwijderen',
  scanBookFingerHint: 'Verwijdert vingers langs de randen van de pagina.',
  scanBookSplitLabel: 'Scheidingslijn',
  scanBookSplitAdjust: 'Scheidingslijn aanpassen',
  scanBookSplitApply: 'Scheidingslijn toepassen',
  scanBookSplitReset: 'Centreren',
  scanBookSplitHandleTop: 'Bovenste handvat scheidingslijn',
  scanBookSplitHandleCenter: 'Middelste handvat scheidingslijn',
  scanBookSplitHandleBottom: 'Onderste handvat scheidingslijn',
  scanBookErrPermissionDenied:
    'Cameratoestemming vereist. Sta cameratoegang toe in de apparaatinstellingen.',
} as const satisfies Record<keyof typeof zh, string>
