import type { zh } from './zh'

export const es = {
  inkPen: 'Pluma',
  inkPenHint:
    'Escribe con pluma. En ▾ elige pluma estilográfica o bolígrafo, grosor y color. La estilográfica sigue la presión de una tableta gráfica',
  inkPenMenu: 'Tipo, grosor y color de la pluma',
  inkFountain: 'Pluma estilográfica',
  inkBallpoint: 'Bolígrafo',
  inkKind: 'Tipo',
  inkWidth: 'Grosor',
  inkColor: 'Color',
  inkHighlighter: 'Resaltador a mano',
  inkHighlighterHint:
    'Traza a mano una línea translúcida que no se ajusta al texto. Detente un momento al final para que quede recta. Clic derecho: color y grosor',
  inkTextBox: 'Cuadro de texto de anotación',
  inkTextBoxHint:
    'Añade texto como cuadro de texto de anotación. Otras aplicaciones PDF lo muestran como anotación y el texto del documento no cambia',
  inkEraser: 'Borrador',
  inkEraserHint:
    'Borrador: también borra escritura, formas y resaltados guardados. No borra firmas ni resaltados con nota',
  inkTextPlaceholder: 'Escribe el texto',
  inkTextDone: 'Listo',
  inkTextBold: 'Negrita',
  inkTextFont: 'Fuente',
  inkTextSize: 'Tamaño',
  inkTextColor: 'Color del texto',
  inkSelectSaved: 'Haz clic para seleccionar',
  inkTextUndrawable: 'A esta fuente le faltan algunos caracteres. Elige otra fuente o quítalos.',
  inkRedrawOthers: 'La escritura hecha en otras aplicaciones cambiará un poco de aspecto.',
  inkMemoSkip: 'Para quitar un resaltado con nota, haz clic en él y elimínalo.',
  inkLocked: 'Esta anotación está bloqueada y no se puede cambiar.',
  inkRepliedWhole: 'La escritura con respuestas siempre se elimina entera.',
  inkRewriteSkipped:
    'No se pudieron guardar los cambios de escritura de la página {pages} y quedaron como estaban',
  inkTextBoxSkipped:
    'No se pudieron guardar los cuadros de texto de anotación de la página {pages}',
  inkMarginSkipped: 'No se pudieron guardar los cambios de margen de la página {pages}',
  inkMoveSkipped: 'No se pudieron guardar los movimientos de anotaciones de la página {pages}',
  inkTextEdit: 'Editar texto',
  inkTextBoxReplied:
    'Un cuadro de texto con respuestas no puede cambiar de texto ni de formato. Solo se puede mover o eliminar.',
  inkTextBoxTarget: 'Clic para seleccionar · arrastra para mover · doble clic para editar el texto',
  inkTextBoxResize: 'Arrastra para cambiar el ancho del cuadro',
  inkColorBlack: 'Negro',
  inkColorBlue: 'Azul',
  inkColorRed: 'Rojo',
  inkColorGreen: 'Verde',
  inkColorYellow: 'Amarillo',
  inkColorPink: 'Rosa',
  inkColorOrange: 'Naranja',
  inkEngineLoading:
    'Las herramientas de escritura a mano aún se están preparando. Inténtalo de nuevo en un momento.',
} satisfies Record<keyof typeof zh, string>
