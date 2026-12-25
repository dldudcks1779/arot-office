import type { zh } from './zh'

export const he = {
  recording: 'מתבצעת הקלטה',
  paused: 'מושהה',
  showRecording: 'מעבר להקלטה',
  unsavedTitle: 'הקלטות שלא נשמרו',
  recordedOn: 'הוקלט {when}',
  addedTo: 'הוקלט בהמשך ל-{name}',
  unread: 'יש צליל שלא נקרא',
  endedDisk: 'ההקלטה הסתיימה: נגמר המקום',
  endedAppAbsent: 'ההקלטה הסתיימה: היישום היה סגור',
  endedSystem: 'ההקלטה הסתיימה: המחשב כבה או שהמשתמש התנתק',
  endedBroken: 'ההקלטה נקטעה',
  checking: 'בבדיקה',
  open: 'פתיחה',
  delete: 'מחיקה',
  openOne: 'פתיחת {name}',
  deleteOne: 'מחיקת {name}',
  models: 'מודלי תמלול',
  modelsDesc:
    'המודלים שהופכים הקלטות לטקסט תופסים {size} במחשב הזה. אם יימחקו, הם יורדו שוב בפעם הבאה שיידרשו.',
  modelsDelete: 'מחיקת המודלים',
  modelsConfirm: 'למחוק את מודלי התמלול? תמלול שמתבצע כעת ייעצר. ההקלטות והטקסט נשארים.',
  modelsFailed: 'לא ניתן היה למחוק את המודלים.',
} satisfies Record<keyof typeof zh, string>
