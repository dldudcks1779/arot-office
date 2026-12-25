import type { zh } from './zh'

export const pl = {
  pdfDropPagesAdded: 'Wstawione i zapisane strony: {n}',
  pdfDropSkipped: 'Pliki, których nie udało się wstawić: {n}',
  pdfDropNone: 'Żaden z upuszczonych plików nie jest plikiem PDF ani obrazem, który można wstawić.',
  pdfDropPwBody: '„{name}” jest chroniony hasłem. Wprowadź hasło, aby wstawić jego strony.',
  pdfDropPwSubmit: 'Wstaw',
} satisfies Record<keyof typeof zh, string>
