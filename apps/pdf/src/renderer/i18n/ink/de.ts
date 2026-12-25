import type { zh } from './zh'

export const de = {
  inkPen: 'Stift',
  inkPenHint:
    'Mit dem Stift schreiben. Unter ▾ Füller oder Kugelschreiber, Breite und Farbe wählen. Der Füller folgt dem Druck eines Grafiktabletts',
  inkPenMenu: 'Stiftart, Breite und Farbe',
  inkFountain: 'Füller',
  inkBallpoint: 'Kugelschreiber',
  inkKind: 'Art',
  inkWidth: 'Breite',
  inkColor: 'Farbe',
  inkHighlighter: 'Freihand-Textmarker',
  inkHighlighterHint:
    'Einen durchscheinenden Strich von Hand ziehen, der nicht am Text einrastet. Am Ende kurz verweilen für eine gerade Linie. Rechtsklick: Farbe und Breite',
  inkTextBox: 'Anmerkungs-Textfeld',
  inkTextBoxHint:
    'Fügt Text als Anmerkungs-Textfeld ein. Andere PDF-Apps zeigen es als Anmerkung, der Dokumenttext bleibt unverändert',
  inkEraser: 'Radierer',
  inkEraserHint:
    'Radierer — löscht auch gespeicherte Handschrift, Formen und Markierungen. Unterschriften und Markierungen mit Notiz bleiben erhalten',
  inkTextPlaceholder: 'Text eingeben',
  inkTextDone: 'Fertig',
  inkTextBold: 'Fett',
  inkTextFont: 'Schriftart',
  inkTextSize: 'Schriftgröße',
  inkTextColor: 'Textfarbe',
  inkSelectSaved: 'Zum Auswählen klicken',
  inkTextUndrawable:
    'Diese Schriftart enthält einige Zeichen nicht. Wählen Sie eine andere Schriftart oder entfernen Sie die Zeichen.',
  inkRedrawOthers: 'Handschrift aus anderen Apps sieht danach etwas anders aus.',
  inkMemoSkip: 'Eine Markierung mit Notiz zum Löschen anklicken.',
  inkLocked: 'Diese Anmerkung ist gesperrt und lässt sich nicht ändern.',
  inkRepliedWhole: 'Handschrift mit Antworten wird immer ganz gelöscht.',
  inkRewriteSkipped:
    'Handschriftänderungen auf Seite {pages} konnten nicht gespeichert werden und bleiben unverändert',
  inkTextBoxSkipped: 'Anmerkungs-Textfelder auf Seite {pages} konnten nicht gespeichert werden',
  inkMarginSkipped: 'Randänderungen auf Seite {pages} konnten nicht gespeichert werden',
  inkMoveSkipped: 'Verschobene Anmerkungen auf Seite {pages} konnten nicht gespeichert werden',
  inkTextEdit: 'Text bearbeiten',
  inkTextBoxReplied:
    'Bei einem Textfeld mit Antworten lassen sich Text und Format nicht ändern. Es kann nur verschoben oder gelöscht werden.',
  inkTextBoxTarget:
    'Klicken zum Auswählen · ziehen zum Verschieben · Doppelklick zum Bearbeiten des Texts',
  inkTextBoxResize: 'Ziehen, um die Breite des Felds zu ändern',
  inkColorBlack: 'Schwarz',
  inkColorBlue: 'Blau',
  inkColorRed: 'Rot',
  inkColorGreen: 'Grün',
  inkColorYellow: 'Gelb',
  inkColorPink: 'Rosa',
  inkColorOrange: 'Orange',
  inkEngineLoading:
    'Die Handschriftwerkzeuge werden noch vorbereitet. Versuchen Sie es gleich noch einmal.',
} satisfies Record<keyof typeof zh, string>
