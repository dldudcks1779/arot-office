import type { zh } from './zh'

export const it = {
  scanBookTabSource: 'Origine',
  scanBookKindLabel: 'Tipo di elaborazione',
  scanBookKindDocument: 'Documento',
  scanBookKindBook: 'Libro',
  scanBookLayoutLabel: 'Layout pagina',
  scanBookLayoutSingle: 'Pagina singola',
  scanBookLayoutSpread: 'Due pagine',
  scanBookOrderLabel: 'Ordine pagine',
  scanBookOrderLeftFirst: 'Prima sinistra',
  scanBookOrderRightFirst: 'Prima destra',
  scanBookFingerTitle: 'Rimozione dita',
  scanBookFingerHint: 'Rimuove le dita vicino ai bordi della pagina.',
  scanBookSplitLabel: 'Linea di divisione',
  scanBookSplitAdjust: 'Regola linea di divisione',
  scanBookSplitApply: 'Applica divisione',
  scanBookSplitReset: 'Centra',
  scanBookSplitHandleTop: 'Maniglia superiore della divisione',
  scanBookSplitHandleCenter: 'Maniglia centrale della divisione',
  scanBookSplitHandleBottom: 'Maniglia inferiore della divisione',
  scanBookErrPermissionDenied:
    'Autorizzazione fotocamera richiesta. Consenti l’accesso nelle impostazioni del dispositivo.',
} as const satisfies Record<keyof typeof zh, string>
