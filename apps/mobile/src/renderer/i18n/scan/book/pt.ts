import type { zh } from './zh'

export const pt = {
  scanBookTabSource: 'Origem',
  scanBookKindLabel: 'Tipo de processamento',
  scanBookKindDocument: 'Documento',
  scanBookKindBook: 'Livro',
  scanBookLayoutLabel: 'Layout da página',
  scanBookLayoutSingle: 'Uma página',
  scanBookLayoutSpread: 'Duas páginas',
  scanBookOrderLabel: 'Ordem das páginas',
  scanBookOrderLeftFirst: 'Esquerda primeiro',
  scanBookOrderRightFirst: 'Direita primeiro',
  scanBookFingerTitle: 'Remover dedos',
  scanBookFingerHint: 'Remove os dedos que seguram as bordas da página.',
  scanBookSplitLabel: 'Linha divisória',
  scanBookSplitAdjust: 'Ajustar linha divisória',
  scanBookSplitApply: 'Aplicar linha divisória',
  scanBookSplitReset: 'Centralizar',
  scanBookSplitHandleTop: 'Alça superior da linha divisória',
  scanBookSplitHandleCenter: 'Alça central da linha divisória',
  scanBookSplitHandleBottom: 'Alça inferior da linha divisória',
  scanBookErrPermissionDenied:
    'Permissão da câmera necessária. Permita o acesso nas configurações do dispositivo.',
} as const satisfies Record<keyof typeof zh, string>
