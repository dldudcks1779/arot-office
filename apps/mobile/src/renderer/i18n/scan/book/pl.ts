import type { zh } from './zh'

export const pl = {
  scanBookTabSource: 'Źródło',
  scanBookKindLabel: 'Typ przetwarzania',
  scanBookKindDocument: 'Dokument',
  scanBookKindBook: 'Książka',
  scanBookLayoutLabel: 'Układ stron',
  scanBookLayoutSingle: 'Jedna strona',
  scanBookLayoutSpread: 'Dwie strony',
  scanBookOrderLabel: 'Kolejność stron',
  scanBookOrderLeftFirst: 'Najpierw lewa',
  scanBookOrderRightFirst: 'Najpierw prawa',
  scanBookFingerTitle: 'Usuwanie palców',
  scanBookFingerHint: 'Usuwa palce przytrzymujące krawędzie strony.',
  scanBookSplitLabel: 'Linia podziału',
  scanBookSplitAdjust: 'Dostosuj linię podziału',
  scanBookSplitApply: 'Zastosuj podział',
  scanBookSplitReset: 'Wyśrodkuj',
  scanBookSplitHandleTop: 'Górny uchwyt linii podziału',
  scanBookSplitHandleCenter: 'Środkowy uchwyt linii podziału',
  scanBookSplitHandleBottom: 'Dolny uchwyt linii podziału',
  scanBookErrPermissionDenied:
    'Wymagane uprawnienie aparatu. Zezwól na dostęp w ustawieniach urządzenia.',
} as const satisfies Record<keyof typeof zh, string>
