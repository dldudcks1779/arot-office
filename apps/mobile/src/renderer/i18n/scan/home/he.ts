import type { zh } from './zh'

export const he = {
  scanHomeActionDocument: 'מסמך',
  scanHomeActionBook: 'ספר',
  scanHomeActionPhotos: 'ייבוא מתמונות',
  scanHomeDraftsHeading: 'סריקות בתהליך',
  scanHomeDraftPages: '{n} עמודים',
  scanHomeDraftExported: 'יוצא',
  scanHomeDraftMenu: 'תפריט עבור {name}',
  scanHomeDraftDelete: 'מחיקה',
  scanHomeDraftDeleteConfirm: 'למחוק לצמיתות את "{name}"? לא ניתן לבטל פעולה זו.',
  scanHomeDraftDeletedToast: 'חבילת הסריקה נמחקה.',
  scanHomeEmptyTitle: 'אין סריקות בתהליך.',
  scanHomeEmptyBody: 'התחילו לסרוק מסמך או ייבאו תמונות למעלה והעבודה שלכם תישמר כאן.',
  scanHomeMlKitDeclinedHint: 'הודעת הסורק של Google נדחתה: "מסמך" מייבא תמונות וזיהוי הטקסט כבוי.',
  scanStorageTitle: 'סריקות בתהליך',
  scanStorageSummary: '{count} חבילות · {size}',
  scanStorageDeleteAll: 'מחיקת הכול',
  scanStorageDeleteAllAria: 'מחיקת כל הסריקות בתהליך',
  scanStorageDeleteAllTitle: 'למחוק את כל הסריקות בתהליך?',
  scanStorageDeleteAllBody:
    'פעולה זו תמחק לצמיתות {count} חבילות סריקה שמורות ({size}). לא ניתן לבטל זאת.',
  scanShortcutDisabledToast: 'הפעל את כלי PDF בהגדרות כדי להשתמש בסריקת מסמכים.',
  scanHomeDraftDeleteBusy: 'לא ניתן למחוק חבילת סריקה פתוחה או בצילום.',
  scanStorageDeleteAllPartial: 'פונו {size}. נשמרו {remaining} חבילות שבשימוש.',
  scanStorageDeleteAllBusy: 'לא ניתן למחוק {remaining} חבילות סריקה שנמצאות כעת בשימוש.',
} as const satisfies Record<keyof typeof zh, string>
