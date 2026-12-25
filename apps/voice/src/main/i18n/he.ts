import type { zh } from './zh'

export const he = {
  recordingName: 'הקלטה {when}',
  noteFiles: 'הערות קוליות',
  dlgSaveTitle: 'שמירת הערה קולית',
  dlgPickModel: 'בחירת קובץ מודל דיבור',
  modelFiles: 'מודלי דיבור',
  dlgOpenSound: 'פתיחת קובץ שמע',
  soundFiles: 'קובצי שמע',
  allFiles: 'כל הקבצים',

  dlgMakeTitle: 'יצירת מסמך',
  filesHwp: 'מסמכי HWP',
  filesWord: 'מסמכי Word',
  filesExcel: 'חוברות עבודה של Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'טקסט',
  filesSubtitles: 'כתוביות',
  replaceMsg: '“{name}” כבר קיים. להחליף?',
  replaceDetail: 'התוכן הנוכחי של הקובץ הזה יאבד.',
  openNow: 'הקובץ הזה פתוח כרגע. בחרו שם אחר.',
  failMake: 'היצירה נכשלה. ההערה כפי שהייתה. נסו שם אחר או מקום אחר.',

  btnSave: 'שמירה',
  btnDontSave: 'לא לשמור',
  btnCancel: 'ביטול',
  btnLater: 'מאוחר יותר',
  btnDiscard: 'מחיקה',
  btnDelete: 'מחיקה',
  btnReplace: 'החלפה',
  btnKeepRecording: 'להמשיך בהקלטה',
  btnFinishAndClose: 'סיום ההקלטה וסגירה',
  btnSaveAs: 'שמירה בשם אחר',
  btnTryAgain: 'ניסיון חוזר',
  btnOk: 'אישור',

  closeUnsavedMsg: 'לשמור את השינויים ב-“{name}”?',
  closeUnsavedDetail: 'אם לא תשמרו, התיקונים שלכם יאבדו. הטקסט המתומלל נשאר.',

  recordingMsg: 'אתם מקליטים.',
  recordingTabDetail: 'אם תמשיכו בהקלטה, רק הכרטיסייה תיסגר. הלחצן “מתבצעת הקלטה” יחזיר אותה.',
  recordingHideDetail: 'אם תמשיכו בהקלטה, רק החלון יוסתר. הסמל ליד השעון יחזיר אותו.',
  recordingMinimizeDetail: 'אם תמשיכו בהקלטה, החלון ימוזער.',

  noAnswerMsg:
    'תוכנת ההקלטה לא עונה, ולכן ההקלטה עוד לא הסתיימה. הקול שהוקלט עד עכשיו נמצא במחשב הזה. נסו שוב בעוד רגע.',
  endedUnsettledMsg: 'ההקלטה הסתיימה. הקול נמצא ברשימת ההקלטות שלא נשמרו במחשב הזה.',

  settleMsg: 'לשמור את ההקלטה?',
  settleDetail: 'אם תבחרו מאוחר יותר, היא תישאר ברשימת ההקלטות שלא נשמרו במחשב הזה.',
  discardMsg: 'למחוק את ההקלטה הזאת?',
  discardDetail: 'הקול יימחק. אי אפשר לבטל זאת.',
  discardAddedDetail: 'רק מה שהקלטתם עכשיו יימחק. ההערה המקורית נשארת. אי אפשר לבטל זאת.',

  deleteMsg: 'למחוק את ההקלטה הזאת?',
  deleteWithAddedDetail: 'יימחק גם כל מה שהוקלט בהמשך לה. אי אפשר לבטל זאת.',
  deleteChangesMsg: 'גם התיקונים יאבדו.',
  deleteChangesDetail:
    'אי אפשר לקרוא את ההערה שאליה נוספה ההקלטה הזאת, ולכן לא ניתן היה להחזיר אליה את התיקונים שלא נשמרו. למחוק בכל זאת?',
  deleteRefusedMsg: 'היא פתוחה בכרטיסייה או עדיין נבדקת, ולכן לא נמחקה.',

  changedMsg: 'ההערה הזאת השתנתה במקום אחר.',
  changedDetail: 'כדי להשאיר את שתי הגרסאות, מה שמוצג כאן נשמר בשם אחר. הקובץ נשאר כפי שהוא.',
  goneMsg: 'הקובץ של ההערה הזאת איננו.',
  goneDetail: 'ייתכן שהועבר או נמחק. שמרו את מה שמוצג כאן בשם אחר.',
  notReplacedMsg:
    'אי אפשר להחליף כאן קובץ בבטחה. הקובץ המקורי נשאר כפי שהיה. שמרו בשם אחר או במקום אחר.',
  inUseMsg: 'תוכנה אחרת משתמשת בקובץ הזה, ולכן הוא לא נשמר.',
  inUseDetail: 'סגרו את הקובץ שם או המתינו רגע ונסו שוב. הקובץ המקורי נשאר כפי שהיה.',
  openElsewhere: 'הקובץ הזה פתוח בכרטיסייה אחרת. בחרו שם אחר.',

  updateHeldMsg: 'GenOffice יתקין את העדכון כשתסיימו את ההקלטה.',

  failNotANote: 'הקובץ הזה אינו הערה קולית.',
  failTooLarge: 'ההערה הקולית הזאת גדולה מכדי להיפתח.',
  failUnreadable: 'לא ניתן לקרוא את הקובץ.',
  failGone: 'ההקלטה הזאת כבר איננה.',
  failNoRecorder: 'חסר רכיב של GenOffice שהערות קוליות צריכות. התקינו מחדש את GenOffice.',
  failSave: 'לא ניתן היה לשמור את ההערה. ההקלטה שלכם עדיין במחשב הזה.',
  failNoSpace: 'הדיסק מלא. ההקלטה שלכם עדיין במחשב הזה.',
  failDeleteSound: 'לא ניתן היה למחוק את הקול.',

  trayRecording: 'מתבצעת הקלטה',
  trayPaused: 'ההקלטה מושהית',
  trayOpen: 'הצגת ההקלטה',
} satisfies Record<keyof typeof zh, string>
