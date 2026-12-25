import type { zh } from './zh'

export const pt = {
  appName: 'Vídeo',
  untitled: 'Novo vídeo',
  loading: 'Abrindo o editor de vídeo…',
  failEditor: 'Não foi possível iniciar o editor de vídeo.',
  btnRetry: 'Tentar novamente',
  menuOpenProject: 'Abrir projeto de vídeo…',
  menuUpdate: 'Atualizar editor de vídeo…',
  menuExport: 'Exportar para MP4…',
  exportFailed: 'Falha ao exportar: {error}',
  exporting: 'Exportando… {percent}%',
  exportDone: 'Salvo como {name}.',
  exportShow: 'Mostrar na pasta',
  btnCancel: 'Cancelar',
  btnClose: 'Fechar',
  speechAskTitle: 'Criar legendas a partir da fala?',
  speechAsk:
    'É preciso baixar um modelo de fala ({size} MB) uma única vez. O som é processado somente neste computador e nunca é enviado a lugar nenhum.',
  speechGet: 'Baixar',
  speechGetting: 'Baixando o modelo de fala… {percent}%',
  speechHearing: 'Transcrevendo a fala… {percent}%',
  speechNoModel: 'É preciso baixar o modelo de fala para criar legendas a partir da fala.',
  speechGetFailed:
    'Não foi possível baixar o modelo de fala. Verifique a conexão com a internet e tente de novo.',
  speechFailed: 'Não foi possível transcrever a fala. Tente de novo.',
  speechStopped: 'Transcrição interrompida.',
  speechRemove: 'Excluir modelo de fala…',
  speechRemoveAsk:
    'Excluir o modelo de fala ({size} MB)? As legendas já criadas continuam como estão. Ele será baixado de novo na próxima vez que você criar legendas a partir da fala.',
  speechRemoveYes: 'Excluir',
  speechNone: 'Nenhum modelo de fala foi baixado.',
  musicDip: 'Baixar a música durante a fala',
  musicNone: 'Este vídeo não tem música ajustada pelo aplicativo.',
  musicNoSpeech: 'Nenhum clipe tem fala, então não há onde baixar a música.',
  musicDipFailed: 'Não foi possível baixar a música durante a fala. {reason}',
  musicStepChanged:
    'O vídeo mudou desde então, então esta etapa não pode ser desfeita nem refeita.',
} satisfies Record<keyof typeof zh, string>
