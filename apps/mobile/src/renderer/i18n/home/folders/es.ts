import type { zh } from './zh'

export const es = {
  homeFolderListLabel: 'Carpetas vinculadas',
  homeFolderEmptyTitle: 'Aún no hay carpetas vinculadas',
  homeFolderEmptyBody:
    'Vincula una carpeta que uses a menudo y sus documentos e imágenes aparecerán aquí.',
  homeFolderLink: 'Añadir carpeta',
  homeFolderRelink: 'Volver a vincular',
  homeFolderRelinkNamed: 'Volver a vincular {name}',
  homeFolderOk: 'Vinculada',
  homeFolderLostRevoked: 'Se perdió el permiso para esta carpeta. Vuelve a vincularla.',
  homeFolderLostMissing:
    'No se encuentra esta carpeta. Si la moviste o la borraste, vuelve a vincularla.',
  homeFolderLost: 'No se puede acceder a la carpeta. Vuelve a vincularla.',
  homeFolderMenu: 'Menú de {name}',
  homeFolderRemove: 'Quitar',
  homeFolderRemoveTitle: '¿Quitar la carpeta «{name}»?',
  homeFolderRemoveBody:
    'También se quitarán las {count} entradas de recientes y favoritos de los archivos de esta carpeta. Los archivos no se borran.',
  homeFolderRemoved: 'Carpeta quitada.',
  homeFolderBack: 'Carpeta superior',
  homeFolderPath: 'Carpeta actual',
  homeFolderSubfolder: 'Carpeta',
  homeFolderInsideEmpty: 'Esta carpeta no tiene documentos ni imágenes que abrir.',
  homeDeviceDocsTitle: 'Documentos del dispositivo',
  homeDeviceDocsRowMeta: 'Todos los documentos del teléfono en una lista',
  homeDeviceDocsAskBody:
    'Encuentra automáticamente los documentos HWP, Word, Excel, PDF y otros de este teléfono y los reúne aquí.',
  homeDeviceDocsAskPrivacy:
    'Un documento solo se lee cuando lo abres y no se envía a ningún sitio. Todo sigue funcionando aunque no lo permitas.',
  homeDeviceDocsAllow: 'Permitir',
  homeDeviceDocsAllowHint:
    'En la página de ajustes que se abre, activa el acceso a todos los archivos para esta app y vuelve.',
  homeDeviceDocsNotGranted: 'Aún no está permitido. Vuelve a tocar cuando lo necesites.',
  homeDeviceDocsBack: 'Volver a las carpetas',
  homeDeviceDocsLoading: 'Buscando documentos',
  homeDeviceDocsFailed: 'No se pudo obtener la lista de documentos.',
  homeDeviceDocsRetry: 'Buscar de nuevo',
  homeDeviceDocsEmpty: 'No se encontraron documentos que se puedan abrir en este dispositivo.',
  homeDeviceDocsSearch: 'Buscar por nombre de documento',
  homeDeviceDocsKinds: 'Tipo de documento',
  homeDeviceDocsKindAll: 'Todos',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Otros',
  homeDeviceDocsCount: '{count} documentos',
  homeDeviceDocsNoMatch: 'Ningún documento coincide.',
  homeDeviceDocsMore: 'Mostrar {count} más',
  homeDeviceDocsOpenFailed:
    'No se pudo abrir el documento. Puede que se haya eliminado o que el acceso a todos los archivos esté desactivado.',
} as const satisfies Record<keyof typeof zh, string>
