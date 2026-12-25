import type { zh } from './zh'

export const pl = {
  recording: 'Trwa nagrywanie',
  paused: 'Wstrzymano',
  showRecording: 'Przejdź do nagrania',
  unsavedTitle: 'Niezapisane nagrania',
  recordedOn: 'Nagrano: {when}',
  addedTo: 'Nagrano jako ciąg dalszy: {name}',
  unread: 'Zawiera nieczytelny dźwięk',
  endedDisk: 'Nagrywanie zakończone: brak miejsca',
  endedAppAbsent: 'Nagrywanie zakończone: aplikacja była zamknięta',
  endedSystem: 'Nagrywanie zakończone: komputer wyłączono lub wylogowano',
  endedBroken: 'Nagrywanie zostało przerwane',
  checking: 'Sprawdzanie',
  open: 'Otwórz',
  delete: 'Usuń',
  openOne: 'Otwórz {name}',
  deleteOne: 'Usuń {name}',
  models: 'Modele transkrypcji',
  modelsDesc:
    'Modele zamieniające nagrania na tekst zajmują {size} na tym komputerze. Po usunięciu zostaną pobrane ponownie, gdy będą potrzebne.',
  modelsDelete: 'Usuń modele',
  modelsConfirm:
    'Usunąć modele transkrypcji? Trwająca transkrypcja zostanie zatrzymana. Nagrania i tekst pozostaną.',
  modelsFailed: 'Nie udało się usunąć modeli.',
} satisfies Record<keyof typeof zh, string>
