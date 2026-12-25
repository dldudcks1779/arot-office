import type { zh } from './zh'

export const cs = {
  pdfDropPagesAdded: 'Vložené a uložené stránky: {n}',
  pdfDropSkipped: 'Soubory, které nešlo vložit: {n}',
  pdfDropNone: 'Žádný z přetažených souborů není PDF ani obrázek, který lze vložit.',
  pdfDropPwBody: '„{name}“ je chráněn heslem. Pro vložení jeho stránek zadejte heslo.',
  pdfDropPwSubmit: 'Vložit',
} satisfies Record<keyof typeof zh, string>
