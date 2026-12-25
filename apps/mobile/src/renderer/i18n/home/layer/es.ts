import type { zh } from './zh'

export const es = {
  homeRunSaveAsReceived: 'Este archivo se ha recibido. Al guardarlo se creará un archivo nuevo.',
  homeRunEditorOffTitle: 'El editor {name} está desactivado',
  homeRunEditorOffBody:
    'Actívalo para abrir este archivo. Puedes volver a desactivarlo en Ajustes.',
  homeRunEditorOffConfirm: 'Activar y abrir',
  homeRunReceiveTitle: 'Archivos recibidos',
  homeRunReceiveCount: '{count} archivos',
  homeRunReceiveClose: 'Cerrar archivos recibidos',
  homeRunReceiveOpen: 'Abrir',
  homeRunReceivePdfOff: 'Las herramientas PDF están desactivadas',
  homeRunReceivePdfOn: 'Activar y continuar',
  homeRunNext: 'Continuar',
  homeRunSkip: 'Omitir',
  homeHelpAccessTitle: 'Permisos y acceso',
  homeAccessFiles: 'Archivos',
  homeAccessFilesBody:
    'La aplicación solo abre los archivos que eliges, compartes con ella o abres desde una carpeta vinculada.',
  homeAccessFolders: 'Carpetas',
  homeAccessFoldersBody: 'La pestaña Carpetas solo muestra las carpetas que vinculas.',
  homeAccessCamera: 'Cámara',
  homeAccessCameraAndroid:
    'Al escanear con [Documento], el escáner de Google usa la cámara en su propia pantalla. La primera vez que usas [Libro], GenOffice pide permiso para usar la cámara. Las fotos tomadas no salen de tu dispositivo.',
  homeAccessCameraIos:
    'La cámara se usa al escanear documentos. iOS puede pedir permiso para usar la cámara la primera vez que escaneas. Las fotos tomadas no salen de tu dispositivo.',
  homeAccessCameraBody: 'La cámara se usa al escanear un documento.',
  homeAccessInternetBody:
    'La aplicación se conecta al usar la IA o abrir un archivo HTML con contenido en línea. También pregunta a la tienda de aplicaciones si hay una nueva versión; puedes desactivarlo en Ajustes.',
  homeAccessInternetAndroid:
    'En Android, Google puede descargar componentes de escaneo y reconocimiento de texto, y recibe datos de uso y diagnóstico. El contenido escaneado se queda en tu dispositivo.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Guía de bienvenida',
  homeRunStart: 'Empezar',
  homeRunTipEditButton: 'Para hacer cambios, toca [Editar]',
  homeRunTipFlowView: 'Para leer ajustado a la pantalla, toca [{view}]',
  homeRunTipFirstEdit:
    'Se crea una copia de recuperación automáticamente. El original se guarda al tocar [Listo]',
  homeRunTipFirstKeyboard: 'Cambia el formato del texto con [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Abre y edita documentos HWP, Word, Excel, PowerPoint, PDF, Markdown y más en una sola app.',
  homeRunDocsTitle: 'Documentos que abre',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Léelos y edítalos directamente en tu teléfono.',
  homeRunDocsPdfTitle: 'PDF: ver, editar, escanear',
  homeRunDocsPdfBody: 'Añade notas y firmas, o escanea papel a PDF.',
  homeRunDocsMoreTitle: 'Markdown, mapas mentales y más',
  homeRunDocsMoreBody: 'También abre texto, HTML y libros electrónicos (EPUB).',
  homeRunEditTitle: 'Edita y guarda',
  homeRunEditTextTitle: 'Texto y formato',
  homeRunEditTextBody: 'Toca [Editar] para hacer cambios y [Aa] para cambiar el formato del texto.',
  homeRunEditTableTitle: 'Tablas',
  homeRunEditTableBody: 'Inserta o elimina filas y columnas, combina o divide celdas.',
  homeRunEditSaveTitle: 'Guardado',
  homeRunEditSaveBody:
    'Toca [Listo] para guardar en el archivo original. Mientras editas, se guarda una copia de recuperación.',
  homeRunFreeTitle: 'Gratis',
  homeRunFreeAccount: 'Sin cuenta',
  homeRunFreeAds: 'Sin anuncios',
  homeRunFreePayment: 'Sin pagos',
  homeRunFreeBody:
    'No hay nada que comprar en la app. La IA empieza desactivada; si la activas, funciona con tu propia suscripción o clave.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Todos los documentos del dispositivo',
  homeAccessDeviceBody:
    'Si lo permites, la app encuentra los documentos de tu teléfono y los muestra en la pestaña Carpetas, en «{section}». Los archivos solo se leen al abrirlos y la lista no sale de tu teléfono.',
  homeAccessDeviceNote:
    '[Permitir] abre una página de los ajustes de Android. Puedes usar la app sin permitirlo.',
  homeAccessDeviceAllow: 'Permitir',
  homeAccessDeviceGranted: 'Permitido',
  homeAccessFilesBodyDevice:
    'La app abre los archivos que eliges, los que compartes con ella y los de una carpeta vinculada. Con acceso a todos los documentos, también encuentra los de tu teléfono.',
  homeAccessFoldersBodyDevice:
    'La pestaña Carpetas muestra las carpetas que vinculas y, si lo permites, «{section}».',
  homeRunPermTitle: 'Deja que la app encuentre tus documentos',
  homeRunPermSub: 'Puedes usar la app sin permitirlo.',
  homeRunPermOptional: 'Opcional',
  homeRunPermDeviceBody:
    'Reúne los HWP, Word, Excel y PDF del teléfono en «{section}», en Carpetas. Nada sale del teléfono.',
  homeRunPermFolderBody: 'Ten a mano en Carpetas una carpeta que uses a menudo.',
  homeRunPermMore:
    'Para ver cuándo se usan la cámara e internet, ve a {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
