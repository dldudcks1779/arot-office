import type { zh } from './zh'

export const pt = {
  homeFolderListLabel: 'Pastas vinculadas',
  homeFolderEmptyTitle: 'Nenhuma pasta vinculada ainda',
  homeFolderEmptyBody:
    'Vincule uma pasta que você usa com frequência e os documentos e imagens dela aparecem aqui.',
  homeFolderLink: 'Adicionar pasta',
  homeFolderRelink: 'Vincular de novo',
  homeFolderRelinkNamed: 'Vincular {name} de novo',
  homeFolderOk: 'Vinculada',
  homeFolderLostRevoked: 'A permissão para esta pasta foi perdida. Vincule de novo.',
  homeFolderLostMissing:
    'Esta pasta não foi encontrada. Se você a moveu ou excluiu, vincule de novo.',
  homeFolderLost: 'Não é possível acessar a pasta. Vincule-a novamente.',
  homeFolderMenu: 'Menu de {name}',
  homeFolderRemove: 'Remover',
  homeFolderRemoveTitle: 'Remover a pasta "{name}"?',
  homeFolderRemoveBody:
    'As {count} entradas de recentes e favoritos dos arquivos desta pasta também serão removidas. Os arquivos em si continuam lá.',
  homeFolderRemoved: 'Pasta removida.',
  homeFolderBack: 'Pasta acima',
  homeFolderPath: 'Pasta atual',
  homeFolderSubfolder: 'Pasta',
  homeFolderInsideEmpty: 'Esta pasta não tem documentos nem imagens para abrir.',
  homeDeviceDocsTitle: 'Documentos do dispositivo',
  homeDeviceDocsRowMeta: 'Todos os documentos do telefone em uma lista',
  homeDeviceDocsAskBody:
    'Encontra automaticamente documentos HWP, Word, Excel, PDF e outros neste telefone e os reúne aqui.',
  homeDeviceDocsAskPrivacy:
    'Um documento só é lido quando você o abre, e nada é enviado para lugar nenhum. Tudo continua funcionando se você não permitir.',
  homeDeviceDocsAllow: 'Permitir',
  homeDeviceDocsAllowHint:
    'Na página de configurações que abrir, ative o acesso a todos os arquivos para este app e volte.',
  homeDeviceDocsNotGranted: 'Ainda não permitido. Toque de novo quando precisar.',
  homeDeviceDocsBack: 'Voltar às pastas',
  homeDeviceDocsLoading: 'Procurando documentos',
  homeDeviceDocsFailed: 'Não foi possível obter a lista de documentos.',
  homeDeviceDocsRetry: 'Procurar de novo',
  homeDeviceDocsEmpty: 'Nenhum documento que possa ser aberto foi encontrado neste dispositivo.',
  homeDeviceDocsSearch: 'Pesquisar pelo nome do documento',
  homeDeviceDocsKinds: 'Tipo de documento',
  homeDeviceDocsKindAll: 'Todos',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Outros',
  homeDeviceDocsCount: '{count} documentos',
  homeDeviceDocsNoMatch: 'Nenhum documento corresponde.',
  homeDeviceDocsMore: 'Mostrar mais {count}',
  homeDeviceDocsOpenFailed:
    'Não foi possível abrir o documento. Ele pode ter sido excluído, ou o acesso a todos os arquivos está desativado.',
} as const satisfies Record<keyof typeof zh, string>
