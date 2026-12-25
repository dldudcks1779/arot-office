# Der HTML-Editor

Der HTML-Editor öffnet .html / .htm mit zwei Modi: **Vorschau** (die gerenderte Seite) und **Quelltext**.

- **Vorschau**: echtes Rendering; relative Stylesheets und Bilder werden neben der Datei geladen.
- **Vorschau-Inspektor**: Klicken, um ein Element auszuwählen, Doppelklick, um dessen Text direkt zu bearbeiten, Löschen über die Werkzeugleiste und KI fragen zur Auswahl.
- **Folien**: Eine Seite aus Folien erhält links neben der Vorschau eine Folienliste, von der Seite selbst gezeichnet; ein Klick zeigt die Folie. Eine Bearbeitung, die die Vorschau neu lädt, kehrt zur bisherigen Folie zurück, und Tasten, die Sie in den Text einer Folie tippen, blättern nie weiter.
- **Quelltextmodus**: HTML bearbeiten; Strg+F zum Suchen, „Alle ersetzen“ speichert das neu geschriebene Markup.
- **Speichern**: bytegetreu (BOM/CRLF/abschließender Zeilenumbruch bleiben erhalten); Speichern ohne Änderung schreibt nicht neu.
- **Zoom**: Strg+Radrad / Ziehen skaliert die Vorschau; Strg+Z in der Vorschau macht die letzte Änderung rückgängig.
- **Vor der KI verbergen**: im Quelltextmodus mit der rechten Maustaste auf eine Auswahl klicken — Elementinhalte, Attributwerte, Skript-Strings — und das Modell sieht einen Platzhalter; die gerenderte Seite ändert sich nie (Details im KI-Panel-Kapitel).

## Folien bearbeiten

Die Folienliste links ist die Gliederung der Präsentation selbst: Jede Miniatur wird von der Seite gezeichnet, und die angezeigte Folie ist in der Liste hervorgehoben.

- **Zwischen Folien wechseln**: Klicken Sie auf eine Miniatur und wechseln Sie dann mit den Pfeiltasten (oder Bild auf/Bild ab, Pos1/Ende) zur vorherigen, nächsten, ersten oder letzten Folie. Der Fokus wandert mit der Liste, und die Liste scrollt mit, damit die aktuelle Miniatur sichtbar bleibt.
- **Folien hinzufügen, kopieren und löschen**: Klicken Sie mit der rechten Maustaste auf eine Miniatur (oder drücken Sie Umschalt+F10 bzw. die Menütaste) für Neue Folie, Duplizieren, Nach oben, Nach unten und Löschen. Dieselben Aktionen haben Tasten: Strg/Befehl+M oder Eingabe fügt eine Folie nach der aktuellen ein, Strg/Befehl+D dupliziert sie, Entf oder Rücktaste löscht sie, und Strg/Befehl+Umschalt+Pfeil oben/unten verschiebt sie. Sie können eine Miniatur auch an eine neue Stelle ziehen; eine Linie zeigt die Zielposition, und Escape bricht das Ziehen ab. Die letzte Folie lässt sich nicht löschen.
- **Vergrößerte Folie verschieben**: Eine Folie wird in ihrer eigenen Größe gezeichnet und passend skaliert. Nach dem Vergrößern können Sie scrollen oder die Leertaste (bzw. die mittlere Maustaste) gedrückt halten und die Ansicht ziehen. Bei gehaltener Leertaste erscheint ein Greifcursor; ein kurzer Druck auf die Leertaste scrollt auf einer normalen Seite weiterhin nach unten.
- **Text und Elemente bearbeiten**: Doppelklicken Sie auf den Text einer Folie, um ihn direkt zu bearbeiten; Eingabe (oder Umschalt+Eingabe) fügt einen Zeilenumbruch ein (`<br>`). Elemente lassen sich mit Strg/Befehl+C/X/V/D kopieren, ausschneiden, einfügen und duplizieren; ist nichts ausgewählt, wird Eingefügtes in die angezeigte Folie gesetzt. Der Stilbereich öffnet sich als Spalte neben der Folie und verdeckt sie daher nie.
- **Suchen und rückgängig machen**: Strg/Befehl+F durchsucht den Quelltext und springt zu der Folie mit dem Treffer; beim Schließen der Suche kehrt die Ansicht in ihren vorherigen Zustand zurück. Rückgängig und Wiederholen springen ebenfalls zu der Folie, die sie geändert haben.
- **Notizen**: Der Streifen unter der Folie enthält die Notizen der angezeigten Folie. Sie werden an der Stelle gespeichert, die die Seite selbst für Notizen nutzt (`data-notes` oder ein `aside.notes`-Element, wie die Präsentation es bereits verwendet), und beim Klicken woandershin oder mit Strg/Befehl+Eingabe übernommen. Der Streifen lässt sich einklappen und an seiner Oberkante in der Höhe verändern.
- **Präsentieren**: F5 startet die Präsentation im Vollbild ab der angezeigten Folie, Strg+F5 oder Umschalt+F5 zeigt sie im Tab, und Escape oder F5 beendet sie. Die Tasten wirken sofort, ohne vorher auf die Folie zu klicken.

## Die Werkzeugleiste

Klicken Sie in der Vorschau auf ein beliebiges Element, und eine Werkzeugleiste schwebt darüber:

![Die schwebende Werkzeugleiste über einem ausgewählten Element](img/html-toolbar.png)

- **Datei und Verlauf**: Speichern, Speichern unter, Rückgängig, Wiederholen, Suchen; der Schalter **AutoSpeichern** schreibt Änderungen in regelmäßigen Abständen.
- Umschalter **Vorschau / Quelltext**; **Vollbild** zeigt die Seite im Vollbild.
- **Formatierung**: Fett, Kursiv, Schriftgrad vergrößern/verkleinern; der **Stilbereich** für das ausgewählte Element (Farben und mehr).
- **Einfügen**: Überschrift, Absatz, Tabelle, Bild (per Link), weitere.
- **Bildaktionen** (wenn ein Bild ausgewählt ist): Zuschneiden, **Hintergrund entfernen**, ersetzen, Seitenverhältnis sperren.
- **Elementaktionen** (wenn im Vorschau-Inspektor ein Element ausgewählt ist): löschen, duplizieren, nach oben/nach unten verschieben.
- **KI-Schaltfläche**: öffnet den KI-Bereich; fragen Sie direkt zum ausgewählten Element.

## Exportieren

Menü Datei, alles lokal und alles fragt nach, wohin das Ergebnis soll:

- **Als Word exportieren…** und **Als PDF exportieren…** schreiben eine echte .docx bzw. .pdf.
- **Als ODT exportieren…** schreibt eine .odt (OpenDocument-Text) über dieselbe Umwandlung wie der Word-Export; ändert sich dabei etwas oder fällt etwas weg, sehen Sie die Liste und bestätigen zuerst.
- **Als Einzeldatei-HTML exportieren…** schreibt eine einzelne .html mit eingebetteten Bildern. Sie überschreibt nicht die Datei, die Sie gerade geöffnet haben, und meldet, wie viele Bilder sie nicht einbetten konnte.

## Gerüst einfügen

Für eine leere Seite schreibt **Einfügen ▸ Gerüst einfügen** ein minimales Dokument im Standardmodus:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Jeder Teil hat seinen Grund, weshalb das ein Befehl ist und nicht etwas, das Sie tippen müssten:

- den **doctype**, sonst läuft die Vorschau im Quirks-Modus, in dem Boxgrößen und Tabellenlayout anderen Regeln folgen als erwartet;
- das **`lang`**, sonst hat ein Screenreader keine Sprache, um die Seite vorzulesen, und der Browser wählt Schriftart und Rechtschreibprüfung für die falsche Sprache;
- den **charset**, sonst kann eine Seite mit nicht lateinischer Schrift als Zeichenbrei dekodiert werden.

Die Viewport-Meta-Angabe fehlt bewusst: Sie wird in einer Desktop-Fläche gerendert, auf die kein mobiler Viewport wirkt.

Das `lang` folgt der Oberflächensprache der App; das eingefügte Gerüst ist also das, für das Ihre Werkzeuge bereits eingerichtet sind. Bearbeiten Sie es danach frei.

Der Eintrag erscheint nur im Bearbeitungsmodus und nur, solange das Dokument leer ist — sobald Inhalt da ist, gibt es nichts mehr, _worein_ ein Gerüst einzufügen wäre.

## Formel bearbeiten

Formeln direkt eingeben oder LaTeX bearbeiten. HTML speichert den Quelltext zur späteren Bearbeitung.

Wählen Sie Formel einfügen in der Werkzeugleiste, verwenden Sie das Eingabefeld, Vorlagen oder LaTeX und wenden Sie die Formel an. Gespeicherte Formeln lassen sich per Klick in der Vorschau bearbeiten. Für eine Formel im Text wählen Sie einen Absatz und deaktivieren die eigene Zeile; die Formel wird am Absatzende eingefügt.

Ein Ausdruck, den der Formelsatz nicht verarbeitet, geht nicht verloren: Die Formel behält ihren LaTeX-Quelltext und zeigt im Dokument den Rohtext, den Sie zum Korrigieren erneut öffnen können.
