import type { zh } from './zh'

export const he = {
  pdfDropPagesAdded: 'עמודים שהוכנסו ונשמרו: {n}',
  pdfDropSkipped: 'קבצים שלא ניתן היה להכניס: {n}',
  pdfDropNone: 'אף אחד מהקבצים שנגררו אינו PDF או תמונה שאפשר להכניס.',
  pdfDropPwBody: '"{name}" מוגן בסיסמה. הזינו את הסיסמה כדי להכניס את העמודים שלו.',
  pdfDropPwSubmit: 'הכנסה',
} satisfies Record<keyof typeof zh, string>
