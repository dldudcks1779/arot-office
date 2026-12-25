import type { zh } from './zh'

export const es = {
  pdfInkTextHint:
    'Toca un espacio vacío para añadir un cuadro de texto. Arrastra el cuadro para moverlo y tócalo para editarlo; toca el texto del documento para cambiarlo en su sitio.',
  pdfInkTextResize: 'Arrastra para cambiar el ancho del cuadro',
  pdfInkTextRedrawOthers:
    'Los cuadros de texto creados en otras aplicaciones se vuelven a dibujar y cambiarán un poco de aspecto.',
  pdfInkTextReplied:
    'Un cuadro de texto con respuestas no puede cambiar de texto ni de formato. Solo se puede mover o eliminar.',
} as const satisfies Record<keyof typeof zh, string>
