import type { zh } from './zh'

export const nl = {
  pdfDropPagesAdded: 'Ingevoegde en opgeslagen pagina’s: {n}',
  pdfDropSkipped: 'Bestanden die niet konden worden ingevoegd: {n}',
  pdfDropNone:
    'Geen van de neergezette bestanden is een pdf of afbeelding die kan worden ingevoegd.',
  pdfDropPwBody:
    '"{name}" is met een wachtwoord beveiligd. Voer het wachtwoord in om de pagina’s in te voegen.',
  pdfDropPwSubmit: 'Invoegen',
} satisfies Record<keyof typeof zh, string>
