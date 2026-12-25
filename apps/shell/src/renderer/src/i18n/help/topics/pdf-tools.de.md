# PDF-Werkzeuge

Ein eigenes Fenster für alltägliche PDF-Aufgaben, geordnet nach dem Ziel. Das Ergebnis wird stets als neue Datei gespeichert, ohne das Original zu verändern. Alle Werkzeuge laufen ausschließlich auf diesem PC und nutzen keine KI.

## So funktioniert es

1. Klicken Sie auf der Startseite auf **PDF-Werkzeuge ›** neben **Datei öffnen** oder öffnen Sie **PDF-Werkzeuge** über die Registerkarte **Seite** im PDF-Editor. Es öffnet sich ein separates Fenster.
2. Wählen Sie eine Aufgabe (oder suchen Sie nach dem Namen), wählen oder ziehen Sie die benötigten Dateien hinein, legen Sie die Optionen fest und klicken Sie auf **Als neue Datei speichern**.
3. Nach dem Speichern öffnet **In einem Tab öffnen** das Ergebnis sofort, **Im Ordner anzeigen** zeigt den Ordner und **Mit dieser Datei fortfahren** übergibt das Ergebnis direkt an das nächste Werkzeug.

## Die Werkzeuge

| Gruppe               | Werkzeuge                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seiten ordnen        | PDFs zusammenführen, PDF aufteilen, Seiten als PDF extrahieren, Seiten organisieren, Verschränkt zusammenführen, Reihenfolge umkehren, Alle drehen, Leere Seiten entfernen |
| Druck vorbereiten    | Für Duplexdruck ausgleichen, Seiten zusammenfassen, Seitengröße, Seiten teilen                                                                                             |
| Gestalten            | Hintergrund hinzufügen                                                                                                                                                     |
| Bereinigen           | Anmerkungen entfernen                                                                                                                                                      |
| Umwandeln            | Bilder zu PDF, Dokumente zu PDF, Bilder exportieren, PDF umwandeln, Als Text speichern, Scan-PDF OCR                                                                       |
| Größe und Sicherheit | Verkleinern, Passwort hinzufügen, Passwort entfernen, Datei reparieren, Personenbezogene Daten schwärzen                                                                   |
| Im PDF-Editor        | Wasserzeichen & Kopf-/Fußzeile, Seiten zuschneiden, Bearbeiten, signieren, schwärzen                                                                                       |

Die Karten unter **Im PDF-Editor** öffnen das gewählte PDF in einem Editor-Tab. Wählen Sie dort den Befehl im Menüband.

## Gut zu wissen

- Eine Quelldatei oder eine geöffnete Datei mit ungespeicherten Änderungen kann nicht überschrieben werden.
- Dateien lassen sich per Drag-and-drop direkt ins Fenster ziehen. Werkzeuge für einzelne PDFs unterstützen zudem **Stapelverarbeitung**, um mehrere PDFs in einen Zielordner zu verarbeiten (außer PDF aufteilen und Personenbezogene Daten schwärzen).
- Wenn Sie ein passwortgeschütztes PDF hinzufügen, geben Sie das Passwort direkt im Werkzeug ein, um für diesen Vorgang eine unverschlüsselte Kopie freizuschalten. Dateien ohne bekanntes Passwort lassen sich nicht öffnen.
- **Verkleinern** zeigt die Speicherverteilung (Bilder, Schriften, Ströme, Metadaten) und unterstützt Stufen, Zielgröße, Graustufen, Web-Optimierung sowie das Entfernen von Metadaten.
- **Seiten organisieren** ermöglicht das Umsortieren, Drehen, Duplizieren, Löschen und Einfügen leerer Seiten per Miniaturansicht sowie das Kombinieren mehrerer PDFs.
- **Dokumente zu PDF** wandelt Word-, Excel-, PowerPoint-, HWP-, Markdown-, HTML-, Mindmap- und EPUB-Dateien einzeln oder zusammengeführt in PDF um. Verweisen HTML- oder Markdown-Dateien auf externe Webbilder, können diese beim Rendern geladen werden – wie beim normalen PDF-Export im Editor.
- **Scan-PDF OCR** ergänzt gescannte PDFs mithilfe der integrierten Offline-OCR-Engine um eine unsichtbare, durchsuchbare Textebene.
- **Datei reparieren** stellt nur noch lesbare Teile wieder her. Prüfen Sie nach dem Öffnen, ob Seiten fehlen.
- **Leere Seiten entfernen** schlägt leere Seiten nur vor. Entfernt werden ausschließlich die markierten Seiten; Seiten mit auch nur einem Zeichen werden nie vorgeschlagen.
- **Anmerkungen entfernen** behält Formularfelder bei und entfernt Links nur auf ausdrückliche Auswahl. Der Inhalt entfernter Kommentare verbleibt nicht in der neuen Datei.
- **PDF aufteilen** teilt nach eigenen Bereichen (optional zusammengeführt), Seitenanzahl, Lesezeichen oder maximaler Dateigröße – inklusive Benennung und Unterordner.

## Personenbezogene Daten finden und schwärzen

**Personenbezogene Daten schwärzen** findet persönliche Daten in PDFs mit Textebene, lässt Sie jede Fundstelle prüfen und erstellt dann ein geschwärztes PDF und eine Textdatei mit Pseudonymen. Es arbeitet nur auf diesem PC und nutzt weder KI noch Netzwerk.

- Wählen Sie die gesuchten Arten und die Übereinstimmung. Namen ohne Beschriftung, etwa in einer Kopfzeile, gehören zuerst in **Zu schwärzende Namen**.
- Koreanische Namen aus der Liste werden auch ohne Familiennamen gefunden und wenn ein Zeilenumbruch oder Leerzeichen sie trennen. Namen, die zugleich gewöhnliche Wörter sind, etwa 지원 oder 하늘, erscheinen nicht angekreuzt mit dem umgebenden Text, damit Sie entscheiden können. Ein einsilbiger Vorname wird nicht allein gesucht.
- Es wird immer nur ein PDF bearbeitet. **Suchen** geht jede Seite der Datei durch; klicken Sie auf **Neue Aufgabe**, bevor Sie eine andere hinzufügen.
- Die Prüftabelle zeigt Seite, Art, Wert und Hinweis. Namen und Adressen sind als **Zu prüfen** gekennzeichnet. **Wert zeigen** zeigt einen Wert, **Dieser Wert komplett** markiert oder entfernt jede Stelle mit diesem Wert.
- Nichts wird von selbst geschwärzt: nur was markiert bleibt, wird entfernt. Mit **Mehr markieren** ziehen Sie ein Rechteck über alles, was die Suche übersehen hat.
- Das geschwärzte PDF lässt sich nicht zurücknehmen, und die Textdatei ersetzt jeden Wert durch eine Marke wie `{{성명1}}`. Die Zuordnungstabelle bleibt im Arbeitsspeicher, bis Sie **Zuordnungstabelle speichern** drücken, und wird nie neben den Ergebnissen angelegt.
- Dokumentinformationen, Lesezeichen und Anhänge werden ebenfalls bereinigt, und das Ergebnis wird vor dem Speichern geprüft. Eine Seite, die nur ein Bild ist, lässt sich nicht durchsuchen; das Werkzeug sagt das, statt das Ergebnis für sauber zu erklären.

## Anwendungsbeispiele

| Situation                                                                              | Passendes Werkzeug                                  |
| -------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Mehrere Dokumente zusammen doppelseitig drucken, jedes beginnend auf einer Vorderseite | Für Duplexdruck ausgleichen → Seiten zusammenfassen |
| Ungerade und gerade Seiten eines einseitigen Scanners zu einem PDF vereinen            | Verschränkt zusammenführen                          |
| Seiten neu anordnen, überflüssige Seiten löschen oder ein Trennblatt einfügen          | Seiten organisieren                                 |
| Ein gescanntes PDF durchsuchbar machen                                                 | Scan-PDF OCR                                        |
| Office-, HWP-, Markdown-, HTML-, Mindmap- oder EPUB-Dateien in PDF umwandeln           | Dokumente zu PDF                                    |
| PDF-Seiten als PNG- oder JPG-Bilder (oder ZIP-Archiv) speichern                        | Bilder exportieren                                  |
| Ein PDF in Word, Excel, PowerPoint, HWPX, Markdown oder EPUB umwandeln                 | PDF umwandeln                                       |
| Ein PDF für das Größenlimit einer E-Mail verkleinern                                   | Verkleinern                                         |
| Briefpapier eines Unternehmens oder einer Organisation auf jede Seite legen            | Hintergrund hinzufügen                              |
| Kommentare vor dem Versand eines geprüften Dokuments bereinigen                        | Anmerkungen entfernen                               |
| Mehrere Fotos mit eigener Drehung und Qualität zu einem PDF zusammenfassen             | Bilder zu PDF                                       |
| Ein abgebrochen heruntergeladenes PDF lässt sich nicht öffnen                          | Datei reparieren                                    |
