import type { zh } from './zh'

export const pt = {
  sectionDesc:
    'Os editores desativados saem das listas de novos documentos e, ao abrir um arquivo deles, o app pergunta se deve ativá-los. Os documentos já abertos continuam abertos.',
  aiOffKeeps:
    'Desativar a IA mantém seus logins, chaves, habilidades e configurações; ao reativá-la, tudo volta. Os comandos de terminal e o MCP continuam funcionando.',
  aiOffAsk: 'Tarefas de IA em andamento: {count}. Parar e desativar a IA?',
  aiOffStop: 'Parar e desativar',
  aiOffCancel: 'Cancelar',
  saveFailed: 'Não foi possível alterar. Tente novamente.',
  videoName: 'Editor de vídeo',
  videoNone:
    'Corte vídeos, adicione legendas e salve em MP4. Adicione só se precisar (download de cerca de {size} MB).',
  videoOutdated:
    'Esta versão precisa de um novo download (cerca de {size} MB). Seus vídeos são mantidos.',
  videoAdd: 'Adicionar',
  videoAddFile: 'Adicionar de arquivo…',
  videoUpdate: 'Atualizar',
  videoGetting: 'Baixando {percent}%',
  videoUnpacking: 'Instalando {percent}%',
  videoReady: 'Adicionado. Crie um vídeo pelo + na barra de abas (usa {size} MB).',
  videoRemove: 'Excluir',
  videoRemoving: 'Excluindo…',
  videoRemoveAsk: 'Excluir o editor de vídeo? Seus vídeos são mantidos.',
  videoFailedDownload:
    'Não foi possível baixar. Verifique a conexão com a internet e tente de novo.',
  videoFailedFile: 'Este arquivo não é o desta versão.',
  videoFailedDisk: 'Não foi possível salvar. Verifique o espaço livre no disco.',
  videoFailedOpen: 'Feche primeiro todas as abas de vídeo abertas e depois exclua.',
  videoFailedRemove:
    'Alguns arquivos não puderam ser excluídos. Reinicie o aplicativo e tente de novo.',
} satisfies Record<keyof typeof zh, string>
