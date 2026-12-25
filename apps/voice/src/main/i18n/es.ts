import type { zh } from './zh'

export const es = {
  recordingName: 'Grabación {when}',
  noteFiles: 'Notas de voz',
  dlgSaveTitle: 'Guardar nota de voz',
  dlgPickModel: 'Elegir un archivo de modelo de voz',
  modelFiles: 'Modelos de voz',
  dlgOpenSound: 'Abrir un archivo de audio',
  soundFiles: 'Archivos de audio',
  allFiles: 'Todos los archivos',

  dlgMakeTitle: 'Crear un documento',
  filesHwp: 'Documentos HWP',
  filesWord: 'Documentos de Word',
  filesExcel: 'Libros de Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Texto',
  filesSubtitles: 'Subtítulos',
  replaceMsg: '«{name}» ya existe. ¿Reemplazarlo?',
  replaceDetail: 'Se perderá el contenido actual de ese archivo.',
  openNow: 'Ese archivo está abierto ahora. Elige otro nombre.',
  failMake: 'No se pudo crear. La nota sigue como estaba. Prueba con otro nombre u otra ubicación.',

  btnSave: 'Guardar',
  btnDontSave: 'No guardar',
  btnCancel: 'Cancelar',
  btnLater: 'Más tarde',
  btnDiscard: 'Descartar',
  btnDelete: 'Eliminar',
  btnReplace: 'Reemplazar',
  btnKeepRecording: 'Seguir grabando',
  btnFinishAndClose: 'Terminar la grabación y cerrar',
  btnSaveAs: 'Guardar con otro nombre',
  btnTryAgain: 'Reintentar',
  btnOk: 'Aceptar',

  closeUnsavedMsg: '¿Guardar los cambios de «{name}»?',
  closeUnsavedDetail:
    'Si no guardas, se pierden tus correcciones. El texto transcrito se conserva.',

  recordingMsg: 'Estás grabando.',
  recordingTabDetail:
    'Si sigues grabando, solo se cierra la pestaña. El botón «Grabando» la recupera.',
  recordingHideDetail:
    'Si sigues grabando, solo se oculta la ventana. El icono junto al reloj la recupera.',
  recordingMinimizeDetail: 'Si sigues grabando, la ventana se minimiza.',

  noAnswerMsg:
    'El programa de grabación no responde, así que la grabación aún no ha terminado. El sonido obtenido hasta ahora está en este equipo. Inténtalo de nuevo en un momento.',
  endedUnsettledMsg:
    'La grabación ha terminado. El sonido está en la lista de grabaciones sin guardar de este equipo.',

  settleMsg: '¿Guardar la grabación?',
  settleDetail:
    'Si eliges Más tarde, se queda en la lista de grabaciones sin guardar de este equipo.',
  discardMsg: '¿Descartar esta grabación?',
  discardDetail: 'Se elimina el sonido. No se puede deshacer.',
  discardAddedDetail:
    'Solo se elimina lo que acabas de grabar. La nota original se conserva. No se puede deshacer.',

  deleteMsg: '¿Eliminar esta grabación?',
  deleteWithAddedDetail:
    'También se elimina todo lo que se grabó a continuación. No se puede deshacer.',
  deleteChangesMsg: 'También se perderán las correcciones.',
  deleteChangesDetail:
    'No se puede leer la nota a la que se añadió esta grabación, así que no se pudieron devolver a ella las correcciones sin guardar. ¿Eliminar de todos modos?',
  deleteRefusedMsg: 'Está abierta en una pestaña o aún se está comprobando, así que no se eliminó.',

  changedMsg: 'Esta nota se modificó en otro lugar.',
  changedDetail:
    'Para conservar ambas versiones, lo que ves aquí se guarda con otro nombre. El archivo queda como está.',
  goneMsg: 'El archivo de esta nota ya no está.',
  goneDetail: 'Puede que se haya movido o eliminado. Guarda lo que ves aquí con otro nombre.',
  notReplacedMsg:
    'Aquí no se puede reemplazar un archivo de forma segura. El archivo original quedó intacto. Guarda con otro nombre o en otro lugar.',
  inUseMsg: 'Otro programa está usando este archivo, así que no se guardó.',
  inUseDetail:
    'Cierra el archivo en ese programa o espera un momento e inténtalo de nuevo. El archivo original quedó intacto.',
  openElsewhere: 'Ese archivo está abierto en otra pestaña. Elige otro nombre.',

  updateHeldMsg: 'GenOffice instalará la actualización cuando termines de grabar.',

  failNotANote: 'Este archivo no es una nota de voz.',
  failTooLarge: 'Esta nota de voz es demasiado grande para abrirla.',
  failUnreadable: 'No se puede leer el archivo.',
  failGone: 'Esta grabación ya no está.',
  failNoRecorder:
    'Falta una parte de GenOffice que necesitan las notas de voz. Vuelve a instalar GenOffice.',
  failSave: 'No se pudo guardar la nota. Tu grabación sigue en este equipo.',
  failNoSpace: 'El disco está lleno. Tu grabación sigue en este equipo.',
  failDeleteSound: 'No se pudo eliminar el sonido.',

  trayRecording: 'Grabando',
  trayPaused: 'Grabación en pausa',
  trayOpen: 'Mostrar la grabación',
} satisfies Record<keyof typeof zh, string>
