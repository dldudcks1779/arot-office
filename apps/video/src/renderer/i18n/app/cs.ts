import type { zh } from './zh'

export const cs = {
  appName: 'Video',
  untitled: 'Nové video',
  loading: 'Otevírá se editor videa…',
  failEditor: 'Editor videa se nepodařilo spustit.',
  btnRetry: 'Zkusit znovu',
  menuOpenProject: 'Otevřít projekt videa…',
  menuUpdate: 'Aktualizovat editor videa…',
  menuExport: 'Exportovat do MP4…',
  exportFailed: 'Export se nezdařil: {error}',
  exporting: 'Exportuje se… {percent} %',
  exportDone: 'Uloženo jako {name}.',
  exportShow: 'Zobrazit ve složce',
  btnCancel: 'Zrušit',
  btnClose: 'Zavřít',
  speechAskTitle: 'Vytvořit titulky z řeči?',
  speechAsk:
    'Je potřeba jednou stáhnout model řeči ({size} MB). Zvuk se zpracovává jen v tomto počítači a nikam se neodesílá.',
  speechGet: 'Stáhnout',
  speechGetting: 'Stahování modelu řeči… {percent} %',
  speechHearing: 'Přepisování řeči… {percent} %',
  speechNoModel: 'K vytvoření titulků z řeči je potřeba stáhnout model řeči.',
  speechGetFailed:
    'Model řeči se nepodařilo stáhnout. Zkontrolujte připojení k internetu a zkuste to znovu.',
  speechFailed: 'Řeč se nepodařilo přepsat. Zkuste to znovu.',
  speechStopped: 'Přepisování řeči zastaveno.',
  speechRemove: 'Smazat model řeči…',
  speechRemoveAsk:
    'Smazat model řeči ({size} MB)? Už vytvořené titulky zůstanou. Při příštím vytváření titulků z řeči se stáhne znovu.',
  speechRemoveYes: 'Smazat',
  speechNone: 'Žádný model řeči není stažený.',
  musicDip: 'Ztišit hudbu při řeči',
  musicNone: 'Toto video nemá hudbu, kterou aplikace přizpůsobuje.',
  musicNoSpeech: 'Žádný klip neobsahuje řeč, takže není kde hudbu ztišit.',
  musicDipFailed: 'Hudbu se při řeči nepodařilo ztišit. {reason}',
  musicStepChanged: 'Video se mezitím změnilo, proto tento krok nejde vrátit zpět ani zopakovat.',
} satisfies Record<keyof typeof zh, string>
