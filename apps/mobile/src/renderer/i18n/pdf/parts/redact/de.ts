import type { zh } from './zh'

export const de = {
  pdfRedactTitle: 'Dauerhaft schwärzen',
  pdfRedactModeGroup: 'Schwärzungsmodus',
  pdfRedactModeText: 'Text',
  pdfRedactModeRect: 'Bereich',
  pdfRedactModeFind: 'Suchen',
  pdfRedactCount: '{count} markiert',
  pdfRedactCountEmpty: 'Keine Markierung',
  pdfRedactClearAll: 'Alle löschen',
  pdfRedactApply: 'Anwenden',
  pdfRedactClose: 'Schwärzen schließen',
  pdfRedactMarkAction: 'Zum Schwärzen markieren',
  pdfRedactDeleteMark: 'Markierung entfernen',
  pdfRedactMarkLabel: 'Schwärzungsmarkierung {index}',
  pdfRedactResizeCorner: 'Schwärzungsbereich anpassen',
  pdfRedactTooSmall: 'Ziehen Sie einen etwas größeren Bereich auf.',
  pdfRedactNoTextOnPage:
    'Diese Seite enthält keinen auswählbaren Text. Zeichnen Sie stattdessen einen Bereich.',
  pdfRedactCapReached:
    'Maximal 500 Bereiche pro Durchgang. Wenden Sie die ersten 500 an und fahren Sie danach fort.',
  pdfRedactStructureBlocked:
    'Seitenstruktur kann bei offenen Schwärzungen nicht geändert werden. Wenden Sie sie zuerst an oder löschen Sie sie.',
  pdfRedactFindTitle: 'Suchen und schwärzen',
  pdfRedactFindPlaceholder: 'Zu schwärzenden Text eingeben',
  pdfRedactFindRun: 'Suchen',
  pdfRedactFindMatchCase: 'Groß-/Kleinschreibung',
  pdfRedactFindWholeWord: 'Ganzes Wort',
  pdfRedactFindScanning: 'Dokument wird durchsucht… ({scanned}/{total})',
  pdfRedactFindStop: 'Stopp',
  pdfRedactFindEmptyQuery: 'Geben Sie Text ein, um das gesamte Dokument zu durchsuchen.',
  pdfRedactFindNoHits: 'Kein passender Text gefunden.',
  pdfRedactFindNoTextLayer:
    'Dieses Dokument hat keine Textebene. Zeichnen Sie Bereiche direkt zum Schwärzen.',
  pdfRedactFindSwitchRect: 'Mit Bereich schwärzen',
  pdfRedactFindPageHeader: 'Seite {page}',
  pdfRedactFindSelectAll: 'Alle auswählen',
  pdfRedactFindMarkSelected: '{count} ausgewählte markieren',
  pdfRedactFindMarkAll: 'Alle markieren ({count})',
  pdfRedactSaveFirstTitle: 'Andere Änderungen zuerst speichern?',
  pdfRedactSaveFirstBody:
    'Speichern Sie zuerst Ihre anderen ausstehenden Änderungen, bevor Sie dauerhaft schwärzen.',
  pdfRedactSaveFirstConfirm: 'Speichern und fortfahren',
  pdfRedactConfirmTitle: 'Dauerhaft schwärzen anwenden',
  pdfRedactConfirmSummary: '{count} Bereich(e) auf {pages} Seite(n) dauerhaft entfernen.',
  pdfRedactConfirmIrreversible:
    'Nach dem Anwenden werden Text, Bilder und Kommentare in den markierten Bereichen unwiderruflich aus der Datei gelöscht.',
  pdfRedactConfirmResidualGeneral:
    'Text in Dokumenteigenschaften (Titel, Autor), Lesezeichen und Anhängen wird durch Bereichsschwärzung nicht entfernt.',
  pdfRedactConfirmResidualFound: 'Hinweis: „{term}“ ist weiterhin vorhanden in: {channels}.',
  pdfRedactConfirmAttachments:
    'Dieses Dokument enthält {count} eingebettete Anhänge, die nicht entfernt werden.',
  pdfRedactConfirmSaveNew:
    'Die Originaldatei bleibt unverändert. Eine neue Datei ({name}) wird gespeichert und geöffnet.',
  pdfRedactConfirmSaveInPlace:
    'Änderungen werden direkt auf diese geschwärzte Kopie angewendet und können nicht rückgängig gemacht werden.',
  pdfRedactConfirmApply: 'Dauerhaft schwärzen',
  pdfRedactChannelTitle: 'Dokumenttitel',
  pdfRedactChannelAuthor: 'Autor',
  pdfRedactChannelSubject: 'Betreff',
  pdfRedactChannelKeywords: 'Stichwörter',
  pdfRedactChannelCreator: 'Ersteller',
  pdfRedactChannelProducer: 'PDF-Erzeuger',
  pdfRedactChannelXmp: 'XMP-Metadaten',
  pdfRedactChannelOutline: 'Lesezeichen',
  pdfRedactProgressTitle: 'Schwärzung wird angewendet',
  pdfRedactStageChecking: 'Datei wird geprüft…',
  pdfRedactStageApplying: 'Inhalte werden dauerhaft entfernt…',
  pdfRedactStageSaving: 'Datei wird gespeichert…',
  pdfRedactAppliedNew: 'Dauerhafte Schwärzung angewendet und als neue Datei gespeichert.',
  pdfRedactAppliedCopy: 'Dauerhafte Schwärzung auf diese Kopie angewendet.',
  pdfRedactErrFormField:
    'Über Formularfeldern kann nicht geschwärzt werden. Erstellen Sie zuerst über [⋯] › Speichern unter › „In Seite einbetten“ eine Kopie.',
  pdfRedactErrSharedImage:
    'Das Schwärzen mehrfach verwendeter Bilder wird aus Sicherheitsgründen blockiert.',
  pdfRedactErrFormXObject:
    'Inhalte in einem Bild-Formularobjekt können nicht sicher geschwärzt werden.',
  pdfRedactErrOom:
    'Nicht genügend Gerätespeicher. Schließen Sie andere Apps oder schwärzen Sie weniger Bereiche gleichzeitig.',
  pdfRedactErrFailed:
    'Dauerhafte Schwärzung fehlgeschlagen. Originaldatei und Markierungen bleiben unverändert.',
  pdfRedactLeaveTitle: 'Markierungen verwerfen?',
  pdfRedactLeaveBody:
    'Es gibt {count} nicht angewendete Schwärzungsmarkierung(en). Ohne Anwendung bleibt der Originalinhalt erhalten.',
  pdfRedactLeaveContinue: 'Weiter markieren',
  pdfRedactLeaveDiscard: 'Verwerfen und verlassen',
  pdfRedactErrSameTarget:
    'Die Originaldatei darf nicht überschrieben werden. Bitte wählen Sie einen anderen Dateinamen.',
  pdfRedactSaveStructureFirst:
    'Es gibt ungespeicherte Änderungen an der Seitenstruktur. Speichern Sie sie zuerst, bevor Sie das dauerhafte Schwärzen starten.',
  pdfRedactMarksClearedAfterStructureSave:
    'Die Seitenstruktur hat sich geändert, daher wurden frühere Schwärzungsmarkierungen gelöscht. Bitte markieren Sie die Bereiche erneut.',
  pdfRedactFindSkipped:
    '{count} Treffer konnten nicht automatisch abgedeckt werden und wurden ausgeschlossen. Bitte schwärzen Sie sie mit einem Rechteck.',
  pdfRedactPostCheckResidual:
    'Achtung: Zum Schwärzen markierter Text („{terms}“) ist auf der bzw. den Seiten noch vorhanden. Bitte prüfen und per Rechteck schwärzen.',
} as const satisfies Record<keyof typeof zh, string>
