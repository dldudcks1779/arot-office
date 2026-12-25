import type { zh } from './zh'

export const nl = {
  pdfInkTextHint:
    'Tik op een lege plek om een tekstvak toe te voegen. Sleep een tekstvak om het te verplaatsen en tik erop om het te bewerken; tik op documenttekst om die ter plekke te wijzigen.',
  pdfInkTextResize: 'Sleep om de breedte van het vak te wijzigen',
  pdfInkTextRedrawOthers:
    'Tekstvakken uit andere apps worden opnieuw getekend en zien er iets anders uit.',
  pdfInkTextReplied:
    'Bij een tekstvak met antwoorden kunnen tekst en opmaak niet worden gewijzigd. Je kunt het alleen verplaatsen of verwijderen.',
} as const satisfies Record<keyof typeof zh, string>
