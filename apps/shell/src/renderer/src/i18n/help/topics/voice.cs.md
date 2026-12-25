# Hlasová poznámka: nahrát a přečíst si, kdo co řekl

Hlasová poznámka nahraje schůzku, rozhovor nebo přednášku a převede je na text s rozlišením mluvčích. Všechno se děje ve vašem počítači a zvuk se nikam neposílá.

![Úvodní obrazovka: mikrofon, úroveň zvuku a jazyk řeči](img/voice-start.png)

## Nahrávání

- Na domovské obrazovce zvolte **Hlasová poznámka** a něco řekněte. Když se ukazatel hýbe, mikrofon funguje. Potom stiskněte **Spustit nahrávání**. Předem dejte vědět všem přítomným.
- Při nahrávání pište do širokého pole **Poznámky**. Enter začne nový odstavec a každý odstavec si uchová čas, kdy jste ho začali psát. Shift+Enter jen zalomí řádek. **Přidat značku** označí tento okamžik.
- Na konci stiskněte **Ukončit nahrávání**. Po volbě **Později** nahrávka čeká na domovské obrazovce v části **Neuložené nahrávky**, dokud ji tam nesmažete.
- **Navázat nahrávkou** přidá pokračování na konec otevřené poznámky.
- **Otevřít zvukový soubor** vytvoří poznámku z nahrávky, kterou už máte, třeba z telefonu. Otevírá soubory m4a, mp3, wav, aac, flac, ogg, opus, webm a mp4. Původní soubor se nezmění.

## Kdy nahrávání pokračuje a kdy se zastaví

| Co se stane                                                                              | Co udělá nahrávání                                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Pracujete na jiné kartě, nebo zavřete kartu či okno a zvolíte **Pokračovat v nahrávání** | Pokračuje. Zpět vás vrátí tlačítko **Nahrává se** nahoře.                                        |
| Aplikace spadne                                                                          | Pokračuje a aplikace se znovu otevře.                                                            |
| Mikrofon se odpojí                                                                       | Pokračuje s jiným mikrofonem a oznámí vám s kterým.                                              |
| Z mikrofonu nepřichází zvuk                                                              | Pokračuje a oznámí vám to. V tomto upozornění můžete zkusit jiný mikrofon.                       |
| Počítač přejde do spánku, nebo zavřete notebook                                          | Zastaví se. Když se počítač probudí do 10 minut, samo se rozběhne. Později se vás nejprve zeptá. |
| Počítač se vypne                                                                         | Skončí. Co se do té doby nahrálo, zůstane.                                                       |
| Disk je plný                                                                             | Uloží se a skončí. Předtím dostanete upozornění.                                                 |

## Převod na text

- Poprvé se zobrazí dotaz, zda stáhnout modely řeči, asi 500 MB. Potom to funguje bez internetu.
- Rozumí 14 jazykům, mimo jiné angličtině, korejštině, japonštině a čínštině, a rozliší až 8 mluvčích.
- Jak dlouho to trvá, záleží na vašem počítači. Mezitím můžete dál pracovat a opravovat text, který už je hotový.
- Počítač zapojený do sítě, který má dost volné paměti (celkem alespoň 16 GB), začne už během nahrávání. I dlouhá nahrávka má proto text brzy po skončení.
- Text není dokonalý. Jména, čísla a místa, kde mluví víc lidí najednou, bývají často špatně. Stisknutím času vedle odstavce začnete poslouchat od toho místa.

## Opravy textu a mluvčích

![Poznámka: vlevo mluvčí a zápisky, vpravo text a dole přehrávač](img/voice-note.png)

- Napište jméno do seznamu mluvčích a změní se v celém textu. Stisknutím jména v textu změníte, kdo daný odstavec řekl.
- Vaše zápisky a značky stojí v textu u svého času. Když vypnete **Zápisky v textu**, zůstanou jen v seznamu vlevo.
- Když byl jeden člověk považován za dva, stiskněte **Sloučit** a vyberte oba. Když poznámka hlásí, že dva znějí jako tatáž osoba, nejprve si je poslechněte a pak se rozhodněte.
- F8 přehrává a pozastavuje, F7 skočí o 5 sekund zpět a F9 vpřed. Ctrl+F hledá a nahrazuje slova.
- **Přepsat znovu** v nabídce poznámky nahradí celý text, například když zvolíte jiný jazyk. Vrácením zpět získáte původní text.

## Vytvoření dokumentu a odeslání poznámky

- **Vytvořit dokument** vytvoří dokument HWP, Word nebo Excel, Markdown, prostý text, CSV nebo titulky, se jmény, časy a zápisky, nebo bez nich. V Excelu a CSV je každá promluva jeden řádek a začátek, konec, mluvčí a slova mají vlastní sloupce.
- Chcete-li poznámku někomu předat, zvolte ve stejném okně **Hlasová poznámka**. **Jen text** vynechá zvuk. Vaše vlastní poznámka se nezmění.
- Soubor poznámky obsahuje zvuk, text i vaše zápisky. Kdo má soubor, může si ho poslechnout.
- **Smazat zvuk, ponechat text** soubor výrazně zmenší. Nelze to vrátit zpět a poznámku už pak nepůjde poslouchat ani znovu přepsat.

## Pomoc AI

- [Panel AI](help://ai-panel) umí sepsat zápis, vypsat rozhodnutí a opravit špatně slyšená slova. Jedno tlačítko vrátí zpět vše, co odpověď změnila.
- Můžete požádat i o přepis v souboru Excel nebo Word. AI text nepíše znovu: soubor vytvoří aplikace slovo od slova.
- Posílá se jen text, když odešlete zprávu, a to té AI, kterou jste zvolili. Zvuk se neposílá nikdy.

## Co zatím nejde

- Text, který se objevuje už během řeči.
- Nahrávání druhé strany online schůzky. Nahrává se jen to, co slyší mikrofon.
- Přepis řeči na počítačích s Windows a procesorem ARM. Nahrávání a poslech tam fungují.
