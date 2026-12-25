import type { zh } from './zh'

export const cs = {
  recordingName: 'Nahrávka {when}',
  noteFiles: 'Hlasové poznámky',
  dlgSaveTitle: 'Uložit hlasovou poznámku',
  dlgPickModel: 'Vybrat soubor modelu řeči',
  modelFiles: 'Modely řeči',
  dlgOpenSound: 'Otevřít zvukový soubor',
  soundFiles: 'Zvukové soubory',
  allFiles: 'Všechny soubory',

  dlgMakeTitle: 'Vytvořit dokument',
  filesHwp: 'Dokumenty HWP',
  filesWord: 'Dokumenty Word',
  filesExcel: 'Sešity Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Text',
  filesSubtitles: 'Titulky',
  replaceMsg: 'Soubor „{name}“ už existuje. Nahradit?',
  replaceDetail: 'Současný obsah tohoto souboru se ztratí.',
  openNow: 'Tento soubor je právě otevřený. Zvolte jiný název.',
  failMake: 'Nepodařilo se vytvořit. Poznámka je beze změny. Zkuste jiný název nebo jiné místo.',

  btnSave: 'Uložit',
  btnDontSave: 'Neukládat',
  btnCancel: 'Zrušit',
  btnLater: 'Později',
  btnDiscard: 'Zahodit',
  btnDelete: 'Smazat',
  btnReplace: 'Nahradit',
  btnKeepRecording: 'Pokračovat v nahrávání',
  btnFinishAndClose: 'Ukončit nahrávání a zavřít',
  btnSaveAs: 'Uložit pod jiným názvem',
  btnTryAgain: 'Zkusit znovu',
  btnOk: 'OK',

  closeUnsavedMsg: 'Uložit změny v „{name}“?',
  closeUnsavedDetail: 'Pokud je neuložíte, opravy se ztratí. Přepsaný text zůstane.',

  recordingMsg: 'Právě nahráváte.',
  recordingTabDetail:
    'Pokud budete nahrávat dál, zavře se jen karta. Vrátí ji tlačítko „Nahrává se“.',
  recordingHideDetail: 'Pokud budete nahrávat dál, skryje se jen okno. Vrátí ho ikona vedle hodin.',
  recordingMinimizeDetail: 'Pokud budete nahrávat dál, okno se minimalizuje.',

  noAnswerMsg:
    'Nahrávací program neodpovídá, takže nahrávání ještě neskončilo. Dosavadní zvuk je v tomto počítači. Za chvíli to zkuste znovu.',
  endedUnsettledMsg: 'Nahrávání skončilo. Zvuk je v seznamu neuložených nahrávek v tomto počítači.',

  settleMsg: 'Uložit nahrávku?',
  settleDetail: 'Po volbě Později zůstane v seznamu neuložených nahrávek v tomto počítači.',
  discardMsg: 'Zahodit tuto nahrávku?',
  discardDetail: 'Zvuk se smaže. Nelze to vrátit zpět.',
  discardAddedDetail:
    'Smaže se jen to, co jste právě nahráli. Původní poznámka zůstane. Nelze to vrátit zpět.',

  deleteMsg: 'Smazat tuto nahrávku?',
  deleteWithAddedDetail: 'Smaže se i vše, co se k ní dohrálo. Nelze to vrátit zpět.',
  deleteChangesMsg: 'Ztratí se i opravy.',
  deleteChangesDetail:
    'Poznámku, ke které byla tato nahrávka přidána, nelze přečíst, takže se do ní neuložené opravy nepodařilo vrátit. Přesto smazat?',
  deleteRefusedMsg: 'Je otevřená na kartě nebo se ještě kontroluje, proto se nesmazala.',

  changedMsg: 'Tato poznámka byla změněna jinde.',
  changedDetail:
    'Aby zůstaly obě verze, uloží se to, co tu vidíte, pod jiným názvem. Soubor zůstane, jak je.',
  goneMsg: 'Soubor této poznámky zmizel.',
  goneDetail: 'Mohl být přesunut nebo smazán. Uložte to, co tu vidíte, pod jiným názvem.',
  notReplacedMsg:
    'Zde nelze soubor bezpečně nahradit. Původní soubor zůstal beze změny. Uložte ho pod jiným názvem nebo na jiné místo.',
  inUseMsg: 'Tento soubor používá jiný program, proto se neuložil.',
  inUseDetail:
    'Zavřete soubor v tom programu nebo chvíli počkejte a zkuste to znovu. Původní soubor zůstal beze změny.',
  openElsewhere: 'Tento soubor je otevřený na jiné kartě. Zvolte jiný název.',

  updateHeldMsg: 'GenOffice nainstaluje aktualizaci, až nahrávání ukončíte.',

  failNotANote: 'Tento soubor není hlasová poznámka.',
  failTooLarge: 'Tato hlasová poznámka je příliš velká na otevření.',
  failUnreadable: 'Soubor nelze přečíst.',
  failGone: 'Tato nahrávka už neexistuje.',
  failNoRecorder:
    'Chybí část GenOffice, kterou hlasové poznámky potřebují. Nainstalujte GenOffice znovu.',
  failSave: 'Poznámku se nepodařilo uložit. Vaše nahrávka je stále v tomto počítači.',
  failNoSpace: 'Disk je plný. Vaše nahrávka je stále v tomto počítači.',
  failDeleteSound: 'Zvuk se nepodařilo smazat.',

  trayRecording: 'Nahrává se',
  trayPaused: 'Nahrávání pozastaveno',
  trayOpen: 'Zobrazit nahrávku',
} satisfies Record<keyof typeof zh, string>
