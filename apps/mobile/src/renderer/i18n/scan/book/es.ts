import type { zh } from './zh'

export const es = {
  scanBookTabSource: 'Origen',
  scanBookKindLabel: 'Tipo de procesamiento',
  scanBookKindDocument: 'Documento',
  scanBookKindBook: 'Libro',
  scanBookLayoutLabel: 'Diseño de página',
  scanBookLayoutSingle: 'Una página',
  scanBookLayoutSpread: 'Dos páginas',
  scanBookOrderLabel: 'Orden de páginas',
  scanBookOrderLeftFirst: 'Izquierda primero',
  scanBookOrderRightFirst: 'Derecha primero',
  scanBookFingerTitle: 'Borrar dedos',
  scanBookFingerHint: 'Elimina los dedos que sujetan los bordes de la página.',
  scanBookSplitLabel: 'Línea divisoria',
  scanBookSplitAdjust: 'Ajustar línea divisoria',
  scanBookSplitApply: 'Aplicar línea divisoria',
  scanBookSplitReset: 'Centrar',
  scanBookSplitHandleTop: 'Control superior de la línea divisoria',
  scanBookSplitHandleCenter: 'Control central de la línea divisoria',
  scanBookSplitHandleBottom: 'Control inferior de la línea divisoria',
  scanBookErrPermissionDenied:
    'Se requiere permiso de cámara. Permite el acceso en los ajustes del dispositivo.',
} as const satisfies Record<keyof typeof zh, string>
