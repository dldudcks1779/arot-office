import type { zh } from './zh'

export const cs = {
  recording: 'Nahrává se',
  paused: 'Pozastaveno',
  showRecording: 'Přejít k nahrávce',
  unsavedTitle: 'Neuložené nahrávky',
  recordedOn: 'Nahráno: {when}',
  addedTo: 'Nahráno jako pokračování: {name}',
  unread: 'Obsahuje nečitelný zvuk',
  endedDisk: 'Nahrávání ukončeno: došlo místo',
  endedAppAbsent: 'Nahrávání ukončeno: aplikace byla zavřená',
  endedSystem: 'Nahrávání ukončeno: počítač se vypnul nebo došlo k odhlášení',
  endedBroken: 'Nahrávání se přerušilo',
  checking: 'Kontroluje se',
  open: 'Otevřít',
  delete: 'Smazat',
  openOne: 'Otevřít {name}',
  deleteOne: 'Smazat {name}',
  models: 'Modely přepisu',
  modelsDesc:
    'Modely, které převádějí nahrávky na text, zabírají v tomto počítači {size}. Po smazání se při další potřebě stáhnou znovu.',
  modelsDelete: 'Smazat modely',
  modelsConfirm: 'Smazat modely přepisu? Probíhající přepis se zastaví. Nahrávky a text zůstanou.',
  modelsFailed: 'Modely se nepodařilo smazat.',
} satisfies Record<keyof typeof zh, string>
