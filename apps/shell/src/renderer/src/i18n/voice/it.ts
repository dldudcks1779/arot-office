import type { zh } from './zh'

export const it = {
  recording: 'Registrazione in corso',
  paused: 'In pausa',
  showRecording: 'Vai alla registrazione',
  unsavedTitle: 'Registrazioni non salvate',
  recordedOn: 'Registrato: {when}',
  addedTo: 'Registrato di seguito a {name}',
  unread: 'Contiene suono illeggibile',
  endedDisk: 'Registrazione terminata: spazio esaurito',
  endedAppAbsent: 'Registrazione terminata: l’app era chiusa',
  endedSystem: 'Registrazione terminata: computer spento o disconnesso',
  endedBroken: 'La registrazione si è interrotta',
  checking: 'Controllo in corso',
  open: 'Apri',
  delete: 'Elimina',
  openOne: 'Apri {name}',
  deleteOne: 'Elimina {name}',
  models: 'Modelli di trascrizione',
  modelsDesc:
    'I modelli che trasformano le registrazioni in testo occupano {size} su questo computer. Se li elimini, verranno scaricati di nuovo quando serviranno.',
  modelsDelete: 'Elimina i modelli',
  modelsConfirm:
    'Eliminare i modelli di trascrizione? Una trascrizione in corso si ferma. Registrazioni e testo restano.',
  modelsFailed: 'Impossibile eliminare i modelli.',
} satisfies Record<keyof typeof zh, string>
