import type { zh } from './zh'

export const nl = {
  pdfRedactTitle: 'Definitief weglakken',
  pdfRedactModeGroup: 'Weglakmodus',
  pdfRedactModeText: 'Tekst',
  pdfRedactModeRect: 'Kader',
  pdfRedactModeFind: 'Zoeken',
  pdfRedactCount: '{count} gemarkeerd',
  pdfRedactCountEmpty: 'Geen markeringen',
  pdfRedactClearAll: 'Alles wissen',
  pdfRedactApply: 'Toepassen',
  pdfRedactClose: 'Weglakken sluiten',
  pdfRedactMarkAction: 'Markeren om weg te lakken',
  pdfRedactDeleteMark: 'Markering verwijderen',
  pdfRedactMarkLabel: 'Weglakmarkering {index}',
  pdfRedactResizeCorner: 'Gebied vergroten of verkleinen',
  pdfRedactTooSmall: 'Teken een iets groter gebied.',
  pdfRedactNoTextOnPage:
    'Deze pagina bevat geen selecteerbare tekst. Teken in plaats daarvan een kader.',
  pdfRedactCapReached:
    'Maximaal 500 gebieden per keer. Pas eerst de eerste 500 toe en ga daarna verder.',
  pdfRedactStructureBlocked:
    'Paginastructuur kan niet worden gewijzigd zolang weglakmarkeringen openstaan.',
  pdfRedactFindTitle: 'Zoeken en alles weglakken',
  pdfRedactFindPlaceholder: 'Voer tekst in om weg te lakken',
  pdfRedactFindRun: 'Zoeken',
  pdfRedactFindMatchCase: 'Hoofdlettergevoelig',
  pdfRedactFindWholeWord: 'Heel woord',
  pdfRedactFindScanning: 'Document doorzoeken… ({scanned}/{total})',
  pdfRedactFindStop: 'Stoppen',
  pdfRedactFindEmptyQuery: 'Voer tekst in om in het hele document te zoeken.',
  pdfRedactFindNoHits: 'Geen overeenkomende tekst gevonden.',
  pdfRedactFindNoTextLayer:
    'Dit document heeft geen tekstlaag. Teken direct kaders om weg te lakken.',
  pdfRedactFindSwitchRect: 'Weglakken met kader',
  pdfRedactFindPageHeader: 'Pagina {page}',
  pdfRedactFindSelectAll: 'Alles selecteren',
  pdfRedactFindMarkSelected: '{count} geselecteerde markeren',
  pdfRedactFindMarkAll: 'Alles markeren ({count})',
  pdfRedactSaveFirstTitle: 'Andere bewerkingen eerst opslaan?',
  pdfRedactSaveFirstBody:
    'Sla eerst uw andere openstaande bewerkingen op voordat u definitief weglakt.',
  pdfRedactSaveFirstConfirm: 'Opslaan en doorgaan',
  pdfRedactConfirmTitle: 'Definitief weglakken toepassen',
  pdfRedactConfirmSummary: '{count} gebied(en) op {pages} pagina(’s) definitief verwijderen.',
  pdfRedactConfirmIrreversible:
    'Na toepassen worden tekst, afbeeldingen en aantekeningen in de gemarkeerde gebieden onherroepelijk verwijderd.',
  pdfRedactConfirmResidualGeneral:
    'Tekst in documenteigenschappen (titel, auteur), bladwijzers en bijlagen wordt niet verwijderd door gebiedsweglakking.',
  pdfRedactConfirmResidualFound: 'Let op: “{term}” komt nog voor in: {channels}.',
  pdfRedactConfirmAttachments: 'Dit document bevat {count} bijlage(n) die niet worden verwijderd.',
  pdfRedactConfirmSaveNew:
    'Het originele bestand blijft intact. Een nieuw bestand ({name}) wordt opgeslagen en geopend.',
  pdfRedactConfirmSaveInPlace:
    'Wijzigingen worden direct op deze kopie toegepast en kunnen niet ongedaan worden gemaakt.',
  pdfRedactConfirmApply: 'Definitief weglakken',
  pdfRedactChannelTitle: 'documenttitel',
  pdfRedactChannelAuthor: 'auteur',
  pdfRedactChannelSubject: 'onderwerp',
  pdfRedactChannelKeywords: 'trefwoorden',
  pdfRedactChannelCreator: 'maker',
  pdfRedactChannelProducer: 'PDF-maker',
  pdfRedactChannelXmp: 'XMP-metadata',
  pdfRedactChannelOutline: 'bladwijzers',
  pdfRedactProgressTitle: 'Weglakken toepassen',
  pdfRedactStageChecking: 'Bestand controleren…',
  pdfRedactStageApplying: 'Inhoud definitief verwijderen…',
  pdfRedactStageSaving: 'Bestand opslaan…',
  pdfRedactAppliedNew: 'Definitief weglakken toegepast en als nieuw bestand opgeslagen.',
  pdfRedactAppliedCopy: 'Definitief weglakken toegepast op deze kopie.',
  pdfRedactErrFormField:
    'Weglakken over formuliervelden is niet mogelijk. Maak eerst een kopie via [⋯] › Opslaan als › “Afvlakken op pagina”.',
  pdfRedactErrSharedImage: 'Weglakken op een gedeelde afbeelding is uit veiligheid geblokkeerd.',
  pdfRedactErrFormXObject:
    'Inhoud in een speciale afbeeldingsgroep kan niet veilig worden weggelakt.',
  pdfRedactErrOom:
    'Onvoldoende apparaatgeheugen. Sluit andere apps of lak minder gebieden tegelijk weg.',
  pdfRedactErrFailed:
    'Definitief weglakken mislukt. Origineel bestand en markeringen blijven ongewijzigd.',
  pdfRedactLeaveTitle: 'Markeringen verwerpen en afsluiten?',
  pdfRedactLeaveBody:
    'Er zijn {count} niet-toegepaste markeringen. Bij afsluiten blijft de oorspronkelijke inhoud behouden.',
  pdfRedactLeaveContinue: 'Blijven markeren',
  pdfRedactLeaveDiscard: 'Verwerpen en afsluiten',
  pdfRedactErrSameTarget:
    'Het oorspronkelijke bestand kan niet worden overschreven. Kies een andere bestandsnaam.',
  pdfRedactSaveStructureFirst:
    'Er zijn niet-opgeslagen wijzigingen in de paginastructuur. Sla ze eerst op voordat u permanent zwartmaken start.',
  pdfRedactMarksClearedAfterStructureSave:
    'De paginastructuur is gewijzigd, daarom zijn eerdere markeringen gewist. Markeer de gebieden opnieuw.',
  pdfRedactFindSkipped:
    '{count} treffer(s) konden niet automatisch worden bedekt en zijn uitgesloten. Maak ze met een vak zwart.',
  pdfRedactPostCheckResidual:
    'Waarschuwing: gemarkeerde tekst (“{terms}”) staat nog op de pagina. Controleer dit en maak het met een vak zwart.',
} as const satisfies Record<keyof typeof zh, string>
