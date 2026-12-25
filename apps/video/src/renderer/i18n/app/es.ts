import type { zh } from './zh'

export const es = {
  appName: 'Vídeo',
  untitled: 'Vídeo nuevo',
  loading: 'Abriendo el editor de vídeo…',
  failEditor: 'No se pudo iniciar el editor de vídeo.',
  btnRetry: 'Reintentar',
  menuOpenProject: 'Abrir proyecto de vídeo…',
  menuUpdate: 'Actualizar el editor de vídeo…',
  menuExport: 'Exportar a MP4…',
  exportFailed: 'Error al exportar: {error}',
  exporting: 'Exportando… {percent} %',
  exportDone: 'Guardado como {name}.',
  exportShow: 'Mostrar en la carpeta',
  btnCancel: 'Cancelar',
  btnClose: 'Cerrar',
  speechAskTitle: '¿Crear subtítulos a partir de la voz?',
  speechAsk:
    'Hay que descargar una sola vez un modelo de voz ({size} MB). El sonido se procesa solo en este equipo y no se envía a ningún sitio.',
  speechGet: 'Descargar',
  speechGetting: 'Descargando el modelo de voz… {percent} %',
  speechHearing: 'Transcribiendo la voz… {percent} %',
  speechNoModel: 'Hay que descargar el modelo de voz para crear subtítulos a partir de la voz.',
  speechGetFailed:
    'No se pudo descargar el modelo de voz. Comprueba la conexión a internet e inténtalo de nuevo.',
  speechFailed: 'No se pudo transcribir la voz. Inténtalo de nuevo.',
  speechStopped: 'Transcripción detenida.',
  speechRemove: 'Eliminar el modelo de voz…',
  speechRemoveAsk:
    '¿Eliminar el modelo de voz ({size} MB)? Los subtítulos ya creados se conservan. Se descargará de nuevo la próxima vez que crees subtítulos a partir de la voz.',
  speechRemoveYes: 'Eliminar',
  speechNone: 'No se ha descargado ningún modelo de voz.',
  musicDip: 'Bajar la música al hablar',
  musicNone: 'Este vídeo no tiene música que ajuste la aplicación.',
  musicNoSpeech: 'Ningún clip tiene voz, así que no hay dónde bajar la música.',
  musicDipFailed: 'No se ha podido bajar la música al hablar. {reason}',
  musicStepChanged:
    'El vídeo ha cambiado desde entonces, así que este paso no se puede deshacer ni rehacer.',
} satisfies Record<keyof typeof zh, string>
