# De HTML-editor

De HTML-editor opent .html / .htm met twee modi: **voorbeeld** (de weergegeven pagina) en **bron**.

- **Voorbeeld**: echte weergave; relatieve stylesheets en afbeeldingen worden naast het bestand geladen.
- **Voorbeeldinspecteur**: klik om een element te selecteren, dubbelklik om de tekst ter plekke te bewerken, verwijderen via de werkbalk en Vraag AI over de selectie.
- **Dia's**: een pagina met dia's krijgt links van het voorbeeld een dialijst, getekend door de pagina zelf; klik op een dia om die te tonen. Een bewerking die het voorbeeld opnieuw laadt, keert terug naar de dia waar u was, en toetsen die u in de tekst van een dia typt, slaan nooit een dia door.
- **Bronmodus**: de HTML bewerken; ctrl+F zoeken, Alles vervangen slaat de herschreven markup op.
- **Opslaan**: bytegetrouw (BOM/CRLF/afsluitende regel blijven behouden); opslaan zonder wijzigingen schrijft niets opnieuw.
- **Zoom**: ctrl+scrollwiel / knijpen schaalt het voorbeeld; ctrl+Z in het voorbeeld maakt de laatste bewerking ongedaan.
- **Voor AI verbergen**: in bronmodus rechtsklikt u op een selectie — elementinhoud, attribuutwaarde, script-strings — en het model ziet een placeholder; de gerenderde pagina verandert nooit (details in het hoofdstuk over het AI-paneel).

## Dia's bewerken

De dialijst links is de eigen inhoudsopgave van de presentatie: elke miniatuur wordt door de pagina zelf getekend en de getoonde dia is in de lijst gemarkeerd.

- **Tussen dia's wisselen**: klik op een miniatuur en gebruik dan de pijltjestoetsen (of Page Up/Page Down, Home/End) om de vorige, volgende, eerste of laatste dia te tonen. De focus verhuist mee met de lijst, en de lijst scrolt zodat de huidige miniatuur in beeld blijft.
- **Dia's toevoegen, kopiëren en verwijderen**: klik met de rechtermuisknop op een miniatuur (of druk op Shift+F10 of de menutoets) voor Nieuwe dia, Dupliceren, Omhoog, Omlaag en Verwijderen. Dezelfde acties hebben toetsen: Ctrl/Cmd+M of Enter voegt een dia na de huidige toe, Ctrl/Cmd+D dupliceert hem, Delete of Backspace verwijdert hem en Ctrl/Cmd+Shift+pijl omhoog/omlaag verplaatst hem. U kunt een miniatuur ook naar een nieuwe plek slepen; een lijn markeert waar hij landt en Escape breekt het slepen af. De laatste dia kan niet worden verwijderd.
- **Een ingezoomde dia verschuiven**: een dia wordt op zijn eigen grootte getekend en geschaald zodat hij past. Na inzoomen kunt u scrollen, of Space (of de middelste muisknop) ingedrukt houden en slepen om de weergave te verplaatsen. Bij ingedrukte Space verschijnt een grijphandcursor; een korte tik op Space scrolt op een gewone pagina nog steeds omlaag.
- **Tekst en elementen bewerken**: dubbelklik op de tekst van een dia om die ter plekke te bewerken; Enter (of Shift+Enter) voegt een regeleinde in (`<br>`). Elementen kunt u kopiëren, knippen, plakken en dupliceren met Ctrl/Cmd+C/X/V/D; is er niets geselecteerd, dan komt geplakte inhoud in de getoonde dia terecht. Het stijlvenster opent als kolom naast de dia en bedekt die dus nooit.
- **Zoeken en ongedaan maken**: Ctrl/Cmd+F zoekt in de bron en springt naar de dia met de treffer; zoeken sluiten zet de weergave terug zoals die was. Ongedaan maken en opnieuw uitvoeren springen ook naar de dia die ze hebben gewijzigd.
- **Notities van de spreker**: de strook onder de dia bevat de notities van de getoonde dia. Ze worden opgeslagen op de eigen notitieplek van de pagina (`data-notes` of een `aside.notes`-element, zoals de presentatie al gebruikt) en worden bevestigd wanneer u ergens anders klikt of Ctrl/Cmd+Enter indrukt. De strook kan worden ingeklapt en aan de bovenrand in hoogte worden aangepast.
- **Presenteren**: F5 start de presentatie op volledig scherm vanaf de getoonde dia, Ctrl+F5 of Shift+F5 presenteert hem in het tabblad, en Escape of F5 beëindigt hem. De toetsen werken meteen zonder eerst op de dia te klikken.

## De werkbalk

Klik op een willekeurig element in het voorbeeld en er verschijnt een werkbalk boven:

![De zwevende werkbalk boven een geselecteerd element](img/html-toolbar.png)

- **Bestand en geschiedenis**: Opslaan, Opslaan als…, Ongedaan maken, Opnieuw, Zoeken; de schakelaar **Automatisch opslaan** schrijft wijzigingen op een timer.
- Schakelaar **Voorbeeld / Bron**; **Presenteren** toont de pagina op volledig scherm.
- **Opmaak**: vet, cursief, tekengrootte omhoog/omlaag; het **stijlpaneel** voor het geselecteerde element (kleuren en meer).
- **Invoegen**: kop, alinea, tabel, afbeelding (via koppeling), meer.
- **Afbeeldingsacties** (met een afbeelding geselecteerd): bijsnijden, **achtergrond verwijderen**, vervangen, verhouding vergrendelen.
- **Elementacties** (met een element geselecteerd in de voorbeeldinspecteur): verwijderen, dupliceren, omhoog/omlaag verplaatsen.
- **AI-knop**: opent het AI-paneel; stel je vraag direct over het geselecteerde element.

## Exporteren

Menu Bestand, alles lokaal en alles vraagt waar het resultaat heen moet:

- **Exporteren als Word…** en **Exporteren als PDF…** schrijven een echte .docx of .pdf.
- **Exporteren als ODT…** schrijft een .odt (OpenDocument-tekst) via dezelfde omzetting als de Word-export; verandert er onderweg iets of valt er iets weg, dan ziet u de lijst en bevestigt u eerst.
- **Exporteren als één HTML-bestand…** schrijft één .html met de afbeeldingen erin ingesloten. Het overschrijft niet het bestand dat u nu open hebt en het meldt hoeveel afbeeldingen het niet kon insluiten.

## Skeleton invoegen

Voor een lege pagina schrijft **Invoegen ▸ Skeleton invoegen** een minimaal document in de standaardmodus:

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

Elk onderdeel zit er om een reden, en daarom is het een opdracht en niet iets wat je typt:

- de **doctype**, anders werkt het voorbeeld in de quirksmodus, waar de boxafmetingen en de tabelopmaak andere regels volgen dan je verwacht;
- de **`lang`**, anders heeft een schermlezer geen taal om de pagina in te lezen en kiest de browser een lettertype en een spellingscontrole voor de verkeerde taal;
- de **`charset`**, anders kan een pagina met niet-Latijns tekst als mojibake worden gelezen.

Een viewport-meta is bewust weggelaten: dit tekent zich af in een bureaubladpaneel zonder mobiele viewport waarop het van invloed zou zijn.

De `lang` volgt de taal van de gebruikersinterface van de app, dus het skeleton dat je invoegt is degene waar je gereedschap al op is ingesteld. Daarna kun je het vrij bewerken.

De optie verschijnt alleen in de bewerkingsmodus, en alleen zolang het document leeg is — zodra er inhoud is, is er niets meer om een skeleton _in_ in te voegen.

## Formule bewerken

Voer visueel in of bewerk LaTeX. HTML bewaart de bron voor latere bewerking.

Kies Formule invoegen in de werkbalk, gebruik het visuele veld, sjablonen of LaTeX en pas toe. Klik op een opgeslagen formule in het voorbeeld om deze te bewerken. Selecteer voor een formule in de tekst een alinea en schakel de aparte regel uit; de formule komt aan het einde.

Een formule die de zetter niet aankan, gaat niet verloren: de vergelijking houdt de LaTeX-bron en toont de ruwe tekst in de pagina, zodat je hem opnieuw kunt openen en verbeteren.
