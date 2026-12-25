import type { zh } from './zh'

export const pt = {
  scanInsertEntry: 'Digitalizar e inserir',
  scanInsertTitle: 'Digitalizar e inserir',
  scanInsertStartHint: 'As páginas digitalizadas são inseridas neste PDF e descartadas ao fechar.',
  scanInsertAction: 'Inserir',
  scanInsertPageSizeHint:
    'As páginas inseridas seguem o tamanho da página anterior (ou da seguinte se inseridas no início).',
  scanInsertSheetCount: 'Inserir {n} páginas digitalizadas.',
  scanInsertPreparing: 'Preparando páginas digitalizadas…',
  scanInsertFailed: 'Não foi possível inserir as páginas digitalizadas.',
} as const satisfies Record<keyof typeof zh, string>
