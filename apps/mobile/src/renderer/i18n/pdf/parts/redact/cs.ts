import type { zh } from './zh'

export const cs = {
  pdfRedactTitle: 'Trvalé začernění',
  pdfRedactModeGroup: 'Režim začernění',
  pdfRedactModeText: 'Text',
  pdfRedactModeRect: 'Rámeček',
  pdfRedactModeFind: 'Hledat',
  pdfRedactCount: 'Označeno: {count}',
  pdfRedactCountEmpty: 'Žádné značky',
  pdfRedactClearAll: 'Vymazat vše',
  pdfRedactApply: 'Použít',
  pdfRedactClose: 'Zavřít začernění',
  pdfRedactMarkAction: 'Označit k začernění',
  pdfRedactDeleteMark: 'Odebrat značku',
  pdfRedactMarkLabel: 'Značka začernění {index}',
  pdfRedactResizeCorner: 'Změnit velikost oblasti',
  pdfRedactTooSmall: 'Nakreslete o něco větší oblast.',
  pdfRedactNoTextOnPage:
    'Na této stránce není žádný vybratelný text. Nakreslete místo toho rámeček.',
  pdfRedactCapReached:
    'Najednou lze použít nejvýše 500 oblastí. Použijte prvních 500 a pak pokračujte.',
  pdfRedactStructureBlocked:
    'Dokud jsou nevyřízené značky začernění, nelze měnit strukturu stránek.',
  pdfRedactFindTitle: 'Najít a začernit vše',
  pdfRedactFindPlaceholder: 'Zadejte text k začernění',
  pdfRedactFindRun: 'Hledat',
  pdfRedactFindMatchCase: 'Rozlišovat velikost',
  pdfRedactFindWholeWord: 'Celé slovo',
  pdfRedactFindScanning: 'Prohledávání dokumentu… ({scanned}/{total})',
  pdfRedactFindStop: 'Zastavit',
  pdfRedactFindEmptyQuery: 'Zadejte text pro vyhledání v celém dokumentu.',
  pdfRedactFindNoHits: 'Nebyl nalezen žádný odpovídající text.',
  pdfRedactFindNoTextLayer: 'Tento dokument nemá textovou vrstvu. Nakreslete rámečky přímo.',
  pdfRedactFindSwitchRect: 'Začernit rámečkem',
  pdfRedactFindPageHeader: 'Strana {page}',
  pdfRedactFindSelectAll: 'Vybrat vše',
  pdfRedactFindMarkSelected: 'Označit vybrané ({count})',
  pdfRedactFindMarkAll: 'Označit vše ({count})',
  pdfRedactSaveFirstTitle: 'Uložit nejprve ostatní úpravy?',
  pdfRedactSaveFirstBody:
    'Před použitím trvalého začernění musíte uložit ostatní neuložené úpravy.',
  pdfRedactSaveFirstConfirm: 'Uložit a pokračovat',
  pdfRedactConfirmTitle: 'Použít trvalé začernění',
  pdfRedactConfirmSummary: 'Trvale odstraní {count} oblastí na {pages} stránkách.',
  pdfRedactConfirmIrreversible:
    'Po použití budou text, obrázky i poznámky v označených oblastech nevratně odstraněny.',
  pdfRedactConfirmResidualGeneral:
    'Vlastnosti dokumentu (název, autor), záložky a přílohy se plošným začerněním neodstraní.',
  pdfRedactConfirmResidualFound: 'Pozor: „{term}“ zůstává v: {channels}.',
  pdfRedactConfirmAttachments: 'Dokument obsahuje {count} příloh, které nebudou odstraněny.',
  pdfRedactConfirmSaveNew:
    'Původní soubor zůstane beze změny. Uloží a otevře se nový soubor ({name}).',
  pdfRedactConfirmSaveInPlace: 'Změny se použijí přímo na tuto kopii a nelze je vrátit zpět.',
  pdfRedactConfirmApply: 'Použít začernění',
  pdfRedactChannelTitle: 'název dokumentu',
  pdfRedactChannelAuthor: 'autor',
  pdfRedactChannelSubject: 'předmět',
  pdfRedactChannelKeywords: 'klíčová slova',
  pdfRedactChannelCreator: 'tvůrce',
  pdfRedactChannelProducer: 'nástroj PDF',
  pdfRedactChannelXmp: 'metadata XMP',
  pdfRedactChannelOutline: 'záložky',
  pdfRedactProgressTitle: 'Používání trvalého začernění',
  pdfRedactStageChecking: 'Kontrola souboru…',
  pdfRedactStageApplying: 'Trvalé odstraňování obsahu…',
  pdfRedactStageSaving: 'Ukládání souboru…',
  pdfRedactAppliedNew: 'Trvalé začernění bylo použito a uloženo do nového souboru.',
  pdfRedactAppliedCopy: 'Trvalé začernění bylo použito na tuto kopii.',
  pdfRedactErrFormField:
    'Pole formuláře nelze začernit. Nejprve vytvořte kopii přes [⋯] › Uložit jako › „Sloučit do stránky“.',
  pdfRedactErrSharedImage:
    'Začernění obrázku sdíleného na více místech je z bezpečnostních důvodů blokováno.',
  pdfRedactErrFormXObject: 'Obsah speciální skupiny obrázků nelze bezpečně odstranit.',
  pdfRedactErrOom:
    'Nedostatek paměti zařízení. Zavřete jiné aplikace nebo začerňte méně oblastí najednou.',
  pdfRedactErrFailed: 'Trvalé začernění se nezdařilo. Původní soubor i značky zůstaly zachovány.',
  pdfRedactLeaveTitle: 'Zahodit značky a odejít?',
  pdfRedactLeaveBody:
    'Máte {count} nepoužitých značek začernění. Odejdete-li nyní, původní obsah zůstane.',
  pdfRedactLeaveContinue: 'Pokračovat v označování',
  pdfRedactLeaveDiscard: 'Zahodit a odejít',
  pdfRedactErrSameTarget: 'Původní soubor nelze přepsat. Zvolte prosím jiný název souboru.',
  pdfRedactSaveStructureFirst:
    'Máte neuložené změny ve struktuře stránek. Před spuštěním trvalého začernění je nejprve uložte.',
  pdfRedactMarksClearedAfterStructureSave:
    'Struktura stránek se změnila, proto byla předchozí označení vymazána. Označte oblasti znovu.',
  pdfRedactFindSkipped:
    '{count} shod nebylo možné automaticky zakrýt a byly vyloučeny. Začerněte je prosím pomocí obdélníku.',
  pdfRedactPostCheckResidual:
    'Upozornění: text označený k začernění („{terms}“) se na stránce stále nachází. Zkontrolujte jej a zakryjte obdélníkem.',
} as const satisfies Record<keyof typeof zh, string>
