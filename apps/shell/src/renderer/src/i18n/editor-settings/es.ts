import type { zh } from './zh'

export const es = {
  sectionDesc:
    'Los editores desactivados desaparecen de las listas de documentos nuevos y, al abrir uno de sus archivos, se pregunta si activarlos. Los documentos ya abiertos siguen abiertos.',
  aiOffKeeps:
    'Desactivar la IA conserva tus inicios de sesión, claves, habilidades y ajustes; al volver a activarla, todo regresa. Los comandos de terminal y MCP siguen funcionando.',
  aiOffAsk: 'Tareas de IA en curso: {count}. ¿Detenerlas y desactivar la IA?',
  aiOffStop: 'Detener y desactivar',
  aiOffCancel: 'Cancelar',
  saveFailed: 'No se pudo cambiar. Inténtalo de nuevo.',
  videoName: 'Editor de vídeo',
  videoNone:
    'Corta vídeos, añade subtítulos y guárdalos en MP4. Añádelo solo si lo necesitas (descarga de unos {size} MB).',
  videoOutdated:
    'Esta versión necesita una nueva descarga (unos {size} MB). Tus vídeos se conservan.',
  videoAdd: 'Añadir',
  videoAddFile: 'Añadir desde archivo…',
  videoUpdate: 'Actualizar',
  videoGetting: 'Descargando {percent} %',
  videoUnpacking: 'Instalando {percent} %',
  videoReady: 'Añadido. Crea un vídeo con el + de la barra de pestañas (ocupa {size} MB).',
  videoRemove: 'Eliminar',
  videoRemoving: 'Eliminando…',
  videoRemoveAsk: '¿Eliminar el editor de vídeo? Tus vídeos se conservan.',
  videoFailedDownload:
    'No se pudo descargar. Comprueba la conexión a Internet e inténtalo de nuevo.',
  videoFailedFile: 'Este archivo no es el de esta versión.',
  videoFailedDisk: 'No se pudo guardar. Comprueba el espacio libre del disco.',
  videoFailedOpen: 'Cierra primero todas las pestañas de vídeo abiertas y luego elimínalo.',
  videoFailedRemove:
    'No se pudieron eliminar algunos archivos. Reinicia la aplicación e inténtalo de nuevo.',
} satisfies Record<keyof typeof zh, string>
