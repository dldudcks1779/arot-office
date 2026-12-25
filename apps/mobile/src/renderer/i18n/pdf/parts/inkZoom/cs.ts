import type { zh } from './zh'

export const cs = {
  pdfInkZoomBar: 'Nástroje psaní ve zvětšení',
  pdfInkZoomTitle: 'Psaní ve zvětšení · {zoom}×',
  pdfInkZoomStrip: 'Pás pro psaní. Co sem napíšete, vejde se zmenšené do rámečku na stránce',
  pdfInkZoomBox: 'Zvětšený rámeček, přetažením přesunete',
  pdfInkZoomResize: 'Změnit velikost rámečku',
  pdfInkZoomNext: 'Další místo',
  pdfInkZoomClose: 'Zavřít psaní ve zvětšení',
} as const satisfies Record<keyof typeof zh, string>
