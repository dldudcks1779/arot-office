import type { zh } from './zh'

export const de = {
  scanBookTabSource: 'Quelle',
  scanBookKindLabel: 'Verarbeitungsart',
  scanBookKindDocument: 'Dokument',
  scanBookKindBook: 'Buch',
  scanBookLayoutLabel: 'Seitenlayout',
  scanBookLayoutSingle: 'Einzelseite',
  scanBookLayoutSpread: 'Doppelseite',
  scanBookOrderLabel: 'Seitenfolge',
  scanBookOrderLeftFirst: 'Links zuerst',
  scanBookOrderRightFirst: 'Rechts zuerst',
  scanBookFingerTitle: 'Finger entfernen',
  scanBookFingerHint: 'Entfernt Finger am Rand der Buchseite.',
  scanBookSplitLabel: 'Trennlinie',
  scanBookSplitAdjust: 'Trennlinie anpassen',
  scanBookSplitApply: 'Trennlinie anwenden',
  scanBookSplitReset: 'Zentrieren',
  scanBookSplitHandleTop: 'Oberer Griff der Trennlinie',
  scanBookSplitHandleCenter: 'Mittlerer Griff der Trennlinie',
  scanBookSplitHandleBottom: 'Unterer Griff der Trennlinie',
  scanBookErrPermissionDenied:
    'Kameraberechtigung erforderlich. Bitte erlauben Sie den Kamerazugriff in den Geräteeinstellungen.',
} as const satisfies Record<keyof typeof zh, string>
