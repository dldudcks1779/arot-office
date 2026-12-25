import type { zh } from './zh'

export const pt = {
  scanHomeActionDocument: 'Documento',
  scanHomeActionBook: 'Livro',
  scanHomeActionPhotos: 'Importar fotos',
  scanHomeDraftsHeading: 'Digitalizações em andamento',
  scanHomeDraftPages: '{n} páginas',
  scanHomeDraftExported: 'Exportado',
  scanHomeDraftMenu: 'Menu de {name}',
  scanHomeDraftDelete: 'Excluir',
  scanHomeDraftDeleteConfirm: 'Excluir "{name}" permanentemente? Esta ação não pode ser desfeita.',
  scanHomeDraftDeletedToast: 'Lote de digitalização excluído.',
  scanHomeEmptyTitle: 'Nenhuma digitalização em andamento.',
  scanHomeEmptyBody:
    'Inicie uma digitalização ou importe fotos acima para manter seu trabalho aqui.',
  scanHomeMlKitDeclinedHint:
    'Aviso do scanner do Google recusado: Documento importa fotos e o reconhecimento de texto está desativado.',
  scanStorageTitle: 'Digitalizações em andamento',
  scanStorageSummary: '{count} lotes · {size}',
  scanStorageDeleteAll: 'Excluir tudo',
  scanStorageDeleteAllAria: 'Excluir todas as digitalizações em andamento',
  scanStorageDeleteAllTitle: 'Excluir todas as digitalizações em andamento?',
  scanStorageDeleteAllBody:
    'Exclui permanentemente {count} lotes salvos ({size}). Esta ação não pode ser desfeita.',
  scanShortcutDisabledToast:
    'Ative Ferramentas de PDF em Configurações para digitalizar documentos.',
  scanHomeDraftDeleteBusy: 'Não é possível excluir um lote de digitalização aberto ou em captura.',
  scanStorageDeleteAllPartial: '{size} liberados. {remaining} lotes em uso foram mantidos.',
  scanStorageDeleteAllBusy: 'Não é possível excluir {remaining} lotes de digitalização em uso.',
} as const satisfies Record<keyof typeof zh, string>
