import type { zh } from './zh'

export const cs = {
  pdfInkTextHint:
    'Klepnutím na prázdné místo přidáte textové pole. Pole přesunete přetažením a upravíte klepnutím; klepnutím na text dokumentu ho změníte na místě.',
  pdfInkTextResize: 'Přetažením změníte šířku pole',
  pdfInkTextRedrawOthers:
    'Textová pole z jiných aplikací se překreslí a budou vypadat trochu jinak.',
  pdfInkTextReplied:
    'U textového pole s odpověďmi nelze měnit text ani formát. Lze ho jen přesunout nebo smazat.',
} as const satisfies Record<keyof typeof zh, string>
