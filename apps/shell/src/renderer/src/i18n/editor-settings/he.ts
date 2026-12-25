import type { zh } from './zh'

export const he = {
  sectionDesc:
    'עורכים כבויים יוצאים מרשימות המסמכים החדשים, ובפתיחת קובץ שלהם תופיע שאלה אם להפעיל אותם. מסמכים פתוחים נשארים פתוחים.',
  aiOffKeeps:
    'כיבוי AI לא מוחק התחברויות, מפתחות, מיומנויות והגדרות; בהפעלה מחדש הכול חוזר. פקודות מסוף ו-MCP ממשיכים לעבוד.',
  aiOffAsk: 'משימות AI פועלות: {count}. לעצור אותן ולכבות את ה-AI?',
  aiOffStop: 'לעצור ולכבות',
  aiOffCancel: 'ביטול',
  saveFailed: 'השינוי נכשל. נסו שוב.',
  videoName: 'עורך הווידאו',
  videoNone:
    'חותכים סרטונים, מוסיפים כתוביות ושומרים כ‑MP4. כדאי להוסיף רק אם צריך (הורדה של כ‑{size} MB).',
  videoOutdated: 'לגרסה זו נדרשת הורדה חדשה (כ‑{size} MB). הסרטונים שלך יישמרו.',
  videoAdd: 'הוספה',
  videoAddFile: 'הוספה מקובץ…',
  videoUpdate: 'עדכון',
  videoGetting: 'מתבצעת הורדה {percent}%',
  videoUnpacking: 'מתבצעת התקנה {percent}%',
  videoReady: 'נוסף. יוצרים סרטון חדש עם + בסרגל הכרטיסיות (תופס {size} MB).',
  videoRemove: 'מחיקה',
  videoRemoving: 'מתבצעת מחיקה…',
  videoRemoveAsk: 'למחוק את עורך הווידאו? הסרטונים שלך יישמרו.',
  videoFailedDownload: 'ההורדה נכשלה. יש לבדוק את החיבור לאינטרנט ולנסות שוב.',
  videoFailedFile: 'הקובץ הזה אינו מתאים לגרסה זו.',
  videoFailedDisk: 'לא ניתן לשמור. יש לבדוק את המקום הפנוי בדיסק.',
  videoFailedOpen: 'יש לסגור קודם את כל כרטיסיות הווידאו הפתוחות, ואז למחוק.',
  videoFailedRemove: 'לא ניתן למחוק חלק מהקבצים. יש להפעיל מחדש את היישום ולנסות שוב.',
} satisfies Record<keyof typeof zh, string>
