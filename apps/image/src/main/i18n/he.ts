import type { zh } from './zh'

export const he = {
  untitled: 'תמונה ללא שם',
  dlgSaveTitle: 'שמירת תמונה',
  btnSave: 'שמירה',
  btnDontSave: 'לא לשמור',
  btnCancel: 'ביטול',
  closeUnsavedMsg: 'לשמור את השינויים בתמונה הזו?',
  closeUnsavedDetail: 'אם לא תשמרו, השינויים יאבדו.',
  flattenMsg: 'החלקים השקופים יהפכו ללבנים. לשמור כ-JPEG?',
  flattenDetail: 'כדי לשמור על השקיפות, שמרו כ-PNG או כ-WebP.',
  failUnreadable: 'לא ניתן לקרוא את הקובץ.',
  failNotPicture: 'זו אינה תמונת PNG, JPEG, WebP, GIF או BMP.',
  photoFiles: 'תמונות',
  dlgPickPhotos: 'בחירת תמונות',
  dlgPickFolder: 'בחירת תיקייה',
  dlgPickSaveFolder: 'בחירת מקום לשמירה',
  btnSaveHere: 'שמירה כאן',
  coveredFolder: 'תמונות עם פנים מוסתרות',
  convertedFolder: 'תמונות שהומרו',
} satisfies Record<keyof typeof zh, string>
