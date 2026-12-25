import type { zh } from './zh'

export const es = {
  pdfInkZoomBar: 'Herramientas de escritura ampliada',
  pdfInkZoomTitle: 'Escribir ampliado · {zoom}×',
  pdfInkZoomStrip:
    'Franja de escritura. Lo que escribas aquí entra más pequeño en el recuadro de la página',
  pdfInkZoomBox: 'Recuadro ampliado, arrastra para moverlo',
  pdfInkZoomResize: 'Cambiar tamaño del recuadro',
  pdfInkZoomNext: 'Siguiente espacio',
  pdfInkZoomClose: 'Cerrar escritura ampliada',
} as const satisfies Record<keyof typeof zh, string>
