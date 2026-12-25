import type { zh } from './zh'

export const nl = {
  recording: 'Opname loopt',
  paused: 'Gepauzeerd',
  showRecording: 'Naar de opname',
  unsavedTitle: 'Niet-opgeslagen opnamen',
  recordedOn: 'Opgenomen: {when}',
  addedTo: 'Opgenomen na {name}',
  unread: 'Bevat onleesbaar geluid',
  endedDisk: 'Opname beëindigd: geen ruimte meer',
  endedAppAbsent: 'Opname beëindigd: de app was gesloten',
  endedSystem: 'Opname beëindigd: computer uitgeschakeld of afgemeld',
  endedBroken: 'De opname is onderbroken',
  checking: 'Wordt gecontroleerd',
  open: 'Openen',
  delete: 'Verwijderen',
  openOne: '{name} openen',
  deleteOne: '{name} verwijderen',
  models: 'Transcriptiemodellen',
  modelsDesc:
    'De modellen die opnamen omzetten in tekst gebruiken {size} op deze computer. Als je ze verwijdert, worden ze opnieuw gedownload zodra ze weer nodig zijn.',
  modelsDelete: 'De modellen verwijderen',
  modelsConfirm:
    'De transcriptiemodellen verwijderen? Een transcriptie die bezig is, stopt. Opnamen en tekst blijven.',
  modelsFailed: 'De modellen konden niet worden verwijderd.',
} satisfies Record<keyof typeof zh, string>
