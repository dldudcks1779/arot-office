import type { zh } from './zh'

export const it = {
  sectionDesc:
    'Gli editor disattivati spariscono dagli elenchi dei nuovi documenti e, aprendo un loro file, l’app chiede se riattivarli. I documenti già aperti restano aperti.',
  aiOffKeeps:
    'Disattivare l’IA non elimina accessi, chiavi, skill e impostazioni; riattivandola torna tutto com’era. I comandi da terminale e MCP continuano a funzionare.',
  aiOffAsk: 'Attività IA in corso: {count}. Fermarle e disattivare l’IA?',
  aiOffStop: 'Ferma e disattiva',
  aiOffCancel: 'Annulla',
  saveFailed: 'Impossibile modificare. Riprova.',
  videoName: 'Editor video',
  videoNone:
    'Taglia i video, aggiungi i sottotitoli e salvali in MP4. Aggiungilo solo se ti serve (download di circa {size} MB).',
  videoOutdated:
    'Questa versione richiede un nuovo download (circa {size} MB). I tuoi video restano.',
  videoAdd: 'Aggiungi',
  videoAddFile: 'Aggiungi da file…',
  videoUpdate: 'Aggiorna',
  videoGetting: 'Download {percent}%',
  videoUnpacking: 'Installazione {percent}%',
  videoReady: 'Aggiunto. Crea un nuovo video dal + nella barra delle schede (occupa {size} MB).',
  videoRemove: 'Elimina',
  videoRemoving: 'Eliminazione…',
  videoRemoveAsk: 'Eliminare l’editor video? I tuoi video restano.',
  videoFailedDownload: 'Download non riuscito. Controlla la connessione a Internet e riprova.',
  videoFailedFile: 'Questo file non è quello per questa versione.',
  videoFailedDisk: 'Impossibile salvare. Controlla lo spazio libero sul disco.',
  videoFailedOpen: 'Chiudi prima tutte le schede video aperte, poi eliminalo.',
  videoFailedRemove: 'Alcuni file non sono stati eliminati. Riavvia l’app e riprova.',
} satisfies Record<keyof typeof zh, string>
