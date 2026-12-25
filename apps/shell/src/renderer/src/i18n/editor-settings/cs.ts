import type { zh } from './zh'

export const cs = {
  sectionDesc:
    'Vypnuté editory zmizí ze seznamů nových dokumentů a při otevření jejich souboru se aplikace zeptá, zda je zapnout. Otevřené dokumenty zůstanou otevřené.',
  aiOffKeeps:
    'Vypnutím AI se nesmažou přihlášení, klíče, dovednosti ani nastavení; po zapnutí se vše vrátí. Příkazy terminálu a MCP fungují dál.',
  aiOffAsk: 'Běžící úlohy AI: {count}. Zastavit je a vypnout AI?',
  aiOffStop: 'Zastavit a vypnout',
  aiOffCancel: 'Zrušit',
  saveFailed: 'Změna se nezdařila. Zkuste to znovu.',
  videoName: 'Editor videa',
  videoNone:
    'Stříhejte videa, přidávejte titulky a ukládejte je do MP4. Přidejte jen v případě potřeby (stažení asi {size} MB).',
  videoOutdated: 'Tato verze vyžaduje nové stažení (asi {size} MB). Vaše videa zůstanou.',
  videoAdd: 'Přidat',
  videoAddFile: 'Přidat ze souboru…',
  videoUpdate: 'Aktualizovat',
  videoGetting: 'Stahování {percent} %',
  videoUnpacking: 'Instalace {percent} %',
  videoReady: 'Přidáno. Nové video vytvoříte tlačítkem + na panelu karet (zabírá {size} MB).',
  videoRemove: 'Odstranit',
  videoRemoving: 'Odstraňování…',
  videoRemoveAsk: 'Odstranit editor videa? Vaše videa zůstanou.',
  videoFailedDownload:
    'Stažení se nezdařilo. Zkontrolujte připojení k internetu a zkuste to znovu.',
  videoFailedFile: 'Tento soubor není určen pro tuto verzi.',
  videoFailedDisk: 'Nepodařilo se uložit. Zkontrolujte volné místo na disku.',
  videoFailedOpen: 'Nejprve zavřete všechny otevřené karty s videem, potom editor odstraňte.',
  videoFailedRemove:
    'Některé soubory se nepodařilo odstranit. Restartujte aplikaci a zkuste to znovu.',
} satisfies Record<keyof typeof zh, string>
