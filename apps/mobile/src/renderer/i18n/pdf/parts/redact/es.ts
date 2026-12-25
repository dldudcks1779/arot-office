import type { zh } from './zh'

export const es = {
  pdfRedactTitle: 'Censura permanente',
  pdfRedactModeGroup: 'Modo de censura',
  pdfRedactModeText: 'Texto',
  pdfRedactModeRect: 'Recuadro',
  pdfRedactModeFind: 'Buscar',
  pdfRedactCount: '{count} marcada(s)',
  pdfRedactCountEmpty: 'Sin marcas',
  pdfRedactClearAll: 'Borrar todo',
  pdfRedactApply: 'Aplicar',
  pdfRedactClose: 'Cerrar censura',
  pdfRedactMarkAction: 'Marcar para censurar',
  pdfRedactDeleteMark: 'Quitar marca',
  pdfRedactMarkLabel: 'Marca de censura {index}',
  pdfRedactResizeCorner: 'Cambiar tamaño del área',
  pdfRedactTooSmall: 'Dibuja un área un poco más grande.',
  pdfRedactNoTextOnPage:
    'Esta página no tiene texto seleccionable. Dibuja un recuadro para censurar.',
  pdfRedactCapReached:
    'Se pueden aplicar hasta 500 áreas a la vez. Aplica las primeras 500 y continúa después.',
  pdfRedactStructureBlocked:
    'No se puede cambiar la estructura de páginas mientras haya marcas de censura pendientes.',
  pdfRedactFindTitle: 'Buscar y censurar todo',
  pdfRedactFindPlaceholder: 'Escribe el texto a censurar',
  pdfRedactFindRun: 'Buscar',
  pdfRedactFindMatchCase: 'Mayúsculas/minúsculas',
  pdfRedactFindWholeWord: 'Palabra completa',
  pdfRedactFindScanning: 'Buscando en el documento… ({scanned}/{total})',
  pdfRedactFindStop: 'Detener',
  pdfRedactFindEmptyQuery: 'Escribe texto para buscar en todo el documento.',
  pdfRedactFindNoHits: 'No se encontraron coincidencias.',
  pdfRedactFindNoTextLayer:
    'Este documento no tiene texto seleccionable. Dibuja recuadros directamente.',
  pdfRedactFindSwitchRect: 'Censurar con recuadro',
  pdfRedactFindPageHeader: 'Página {page}',
  pdfRedactFindSelectAll: 'Seleccionar todo',
  pdfRedactFindMarkSelected: 'Marcar {count} seleccionada(s)',
  pdfRedactFindMarkAll: 'Marcar todo ({count})',
  pdfRedactSaveFirstTitle: '¿Guardar otros cambios primero?',
  pdfRedactSaveFirstBody:
    'Guarda primero los demás cambios pendientes antes de aplicar la censura permanente.',
  pdfRedactSaveFirstConfirm: 'Guardar y continuar',
  pdfRedactConfirmTitle: 'Aplicar censura permanente',
  pdfRedactConfirmSummary: 'Se eliminarán permanentemente {count} área(s) en {pages} página(s).',
  pdfRedactConfirmIrreversible:
    'Al aplicarla, el texto, las imágenes y las anotaciones marcadas se eliminan de forma irreversible.',
  pdfRedactConfirmResidualGeneral:
    'El texto en propiedades del documento (título, autor), marcadores y archivos adjuntos no se elimina con la censura por área.',
  pdfRedactConfirmResidualFound: 'Aviso: «{term}» sigue apareciendo en: {channels}.',
  pdfRedactConfirmAttachments:
    'Este documento contiene {count} archivo(s) adjunto(s) que no se eliminarán.',
  pdfRedactConfirmSaveNew:
    'El archivo original queda intacto. Se guardará y abrirá un archivo nuevo ({name}).',
  pdfRedactConfirmSaveInPlace:
    'Los cambios se aplicarán directamente a esta copia censurada y no se podrán deshacer.',
  pdfRedactConfirmApply: 'Aplicar censura',
  pdfRedactChannelTitle: 'título del documento',
  pdfRedactChannelAuthor: 'autor',
  pdfRedactChannelSubject: 'asunto',
  pdfRedactChannelKeywords: 'palabras clave',
  pdfRedactChannelCreator: 'creador',
  pdfRedactChannelProducer: 'productor',
  pdfRedactChannelXmp: 'metadatos XMP',
  pdfRedactChannelOutline: 'marcadores',
  pdfRedactProgressTitle: 'Aplicando censura permanente',
  pdfRedactStageChecking: 'Comprobando archivo…',
  pdfRedactStageApplying: 'Eliminando contenido…',
  pdfRedactStageSaving: 'Guardando archivo…',
  pdfRedactAppliedNew: 'Censura permanente aplicada y guardada en un nuevo archivo.',
  pdfRedactAppliedCopy: 'Censura permanente aplicada a esta copia.',
  pdfRedactErrFormField:
    'No se puede censurar sobre campos de formulario. Usa primero [⋯] › Guardar como › «Aplanar en página».',
  pdfRedactErrSharedImage:
    'Por seguridad, se bloquea censurar una imagen compartida en varios lugares.',
  pdfRedactErrFormXObject:
    'No se puede eliminar de forma segura el contenido de un grupo de imágenes especial.',
  pdfRedactErrOom: 'No hay suficiente memoria. Cierra otras apps o censura menos áreas a la vez.',
  pdfRedactErrFailed:
    'No se pudo aplicar la censura permanente. El archivo original y las marcas siguen intactos.',
  pdfRedactLeaveTitle: '¿Descartar marcas y salir?',
  pdfRedactLeaveBody:
    'Hay {count} marca(s) de censura sin aplicar. Si sales ahora, el contenido original permanecerá.',
  pdfRedactLeaveContinue: 'Seguir marcando',
  pdfRedactLeaveDiscard: 'Descartar y salir',
  pdfRedactErrSameTarget:
    'No se puede sobrescribir el archivo original. Elige otro nombre de archivo.',
  pdfRedactSaveStructureFirst:
    'Tienes cambios de estructura de páginas sin guardar. Guárdalos antes de iniciar la censura permanente.',
  pdfRedactMarksClearedAfterStructureSave:
    'La estructura de páginas cambió, por lo que se borraron las marcas anteriores. Vuelve a marcar las áreas.',
  pdfRedactFindSkipped:
    'Se excluyeron {count} coincidencia(s) que no pudieron cubrirse automáticamente. Censúralas con un recuadro.',
  pdfRedactPostCheckResidual:
    'Aviso: el texto marcado para censurar (“{terms}”) sigue apareciendo en la(s) página(s). Revísalo y censúralo con un recuadro.',
} as const satisfies Record<keyof typeof zh, string>
