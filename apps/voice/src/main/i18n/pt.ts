import type { zh } from './zh'

export const pt = {
  recordingName: 'Gravação {when}',
  noteFiles: 'Notas de voz',
  dlgSaveTitle: 'Salvar nota de voz',
  dlgPickModel: 'Escolher um arquivo de modelo de fala',
  modelFiles: 'Modelos de fala',
  dlgOpenSound: 'Abrir um arquivo de áudio',
  soundFiles: 'Arquivos de áudio',
  allFiles: 'Todos os arquivos',

  dlgMakeTitle: 'Criar um documento',
  filesHwp: 'Documentos HWP',
  filesWord: 'Documentos do Word',
  filesExcel: 'Pastas de trabalho do Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Texto',
  filesSubtitles: 'Legendas',
  replaceMsg: '“{name}” já existe. Substituir?',
  replaceDetail: 'O conteúdo atual desse arquivo será perdido.',
  openNow: 'Esse arquivo está aberto agora. Escolha outro nome.',
  failMake: 'Não foi possível criar. A nota está como antes. Tente outro nome ou outro local.',

  btnSave: 'Salvar',
  btnDontSave: 'Não salvar',
  btnCancel: 'Cancelar',
  btnLater: 'Mais tarde',
  btnDiscard: 'Descartar',
  btnDelete: 'Excluir',
  btnReplace: 'Substituir',
  btnKeepRecording: 'Continuar a gravação',
  btnFinishAndClose: 'Encerrar gravação e fechar',
  btnSaveAs: 'Salvar com outro nome',
  btnTryAgain: 'Tentar de novo',
  btnOk: 'OK',

  closeUnsavedMsg: 'Salvar as alterações em “{name}”?',
  closeUnsavedDetail: 'Se não salvar, suas correções serão perdidas. O texto transcrito fica.',

  recordingMsg: 'Você está gravando.',
  recordingTabDetail:
    'Se continuar a gravação, só a aba é fechada. O botão “Gravando” a traz de volta.',
  recordingHideDetail:
    'Se continuar a gravação, só a janela é ocultada. O ícone ao lado do relógio a traz de volta.',
  recordingMinimizeDetail: 'Se continuar a gravação, a janela é minimizada.',

  noAnswerMsg:
    'O programa de gravação não responde, então a gravação ainda não foi encerrada. O som até agora está neste computador. Tente novamente em instantes.',
  endedUnsettledMsg:
    'A gravação foi encerrada. O som está na lista de gravações não salvas deste computador.',

  settleMsg: 'Salvar a gravação?',
  settleDetail:
    'Se escolher Mais tarde, ela fica na lista de gravações não salvas deste computador.',
  discardMsg: 'Descartar esta gravação?',
  discardDetail: 'O som é excluído. Isso não pode ser desfeito.',
  discardAddedDetail:
    'Só o que você acabou de gravar é excluído. A nota original fica. Isso não pode ser desfeito.',

  deleteMsg: 'Excluir esta gravação?',
  deleteWithAddedDetail:
    'Tudo o que foi gravado em seguida também é excluído. Isso não pode ser desfeito.',
  deleteChangesMsg: 'As correções também serão perdidas.',
  deleteChangesDetail:
    'A nota à qual esta gravação foi adicionada não pode ser lida, então as correções não salvas não puderam voltar para ela. Excluir mesmo assim?',
  deleteRefusedMsg: 'Ela está aberta em uma aba ou ainda sendo verificada, então não foi excluída.',

  changedMsg: 'Esta nota foi alterada em outro lugar.',
  changedDetail:
    'Para manter as duas versões, o que você vê aqui é salvo com outro nome. O arquivo fica como está.',
  goneMsg: 'O arquivo desta nota sumiu.',
  goneDetail: 'Ele pode ter sido movido ou excluído. Salve o que você vê aqui com outro nome.',
  notReplacedMsg:
    'Aqui não é possível substituir um arquivo com segurança. O arquivo original ficou como estava. Salve com outro nome ou em outro lugar.',
  inUseMsg: 'Outro programa está usando este arquivo, então ele não foi salvo.',
  inUseDetail:
    'Feche o arquivo nesse programa ou aguarde um momento e tente novamente. O arquivo original ficou como estava.',
  openElsewhere: 'Esse arquivo está aberto em outra aba. Escolha outro nome.',

  updateHeldMsg: 'O GenOffice instalará a atualização quando você encerrar a gravação.',

  failNotANote: 'Este arquivo não é uma nota de voz.',
  failTooLarge: 'Esta nota de voz é grande demais para ser aberta.',
  failUnreadable: 'Não é possível ler o arquivo.',
  failGone: 'Esta gravação não existe mais.',
  failNoRecorder:
    'Falta uma parte do GenOffice de que as notas de voz precisam. Reinstale o GenOffice.',
  failSave: 'Não foi possível salvar a nota. Sua gravação ainda está neste computador.',
  failNoSpace: 'O disco está cheio. Sua gravação ainda está neste computador.',
  failDeleteSound: 'Não foi possível excluir o som.',

  trayRecording: 'Gravando',
  trayPaused: 'Gravação em pausa',
  trayOpen: 'Mostrar a gravação',
} satisfies Record<keyof typeof zh, string>
