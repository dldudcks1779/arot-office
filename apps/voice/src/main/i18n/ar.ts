import type { zh } from './zh'

export const ar = {
  recordingName: 'تسجيل {when}',
  noteFiles: 'ملاحظات صوتية',
  dlgSaveTitle: 'حفظ الملاحظة الصوتية',
  dlgPickModel: 'اختيار ملف نموذج كلام',
  modelFiles: 'نماذج الكلام',
  dlgOpenSound: 'فتح ملف صوتي',
  soundFiles: 'ملفات صوتية',
  allFiles: 'كل الملفات',

  dlgMakeTitle: 'إنشاء مستند',
  filesHwp: 'مستندات HWP',
  filesWord: 'مستندات Word',
  filesExcel: 'مصنفات Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'نص',
  filesSubtitles: 'ترجمات مصاحبة',
  replaceMsg: '“{name}” موجود بالفعل. هل تريد استبداله؟',
  replaceDetail: 'سيُفقد المحتوى الحالي لذلك الملف.',
  openNow: 'ذلك الملف مفتوح الآن. اختر اسمًا آخر.',
  failMake: 'تعذّر الإنشاء. الملاحظة كما كانت. جرّب اسمًا آخر أو مكانًا آخر.',

  btnSave: 'حفظ',
  btnDontSave: 'عدم الحفظ',
  btnCancel: 'إلغاء',
  btnLater: 'لاحقًا',
  btnDiscard: 'حذف',
  btnDelete: 'حذف',
  btnReplace: 'استبدال',
  btnKeepRecording: 'الاستمرار في التسجيل',
  btnFinishAndClose: 'إنهاء التسجيل والإغلاق',
  btnSaveAs: 'الحفظ باسم آخر',
  btnTryAgain: 'إعادة المحاولة',
  btnOk: 'موافق',

  closeUnsavedMsg: 'حفظ التغييرات في “{name}”؟',
  closeUnsavedDetail: 'إذا لم تحفظ فستفقد تصحيحاتك. ويبقى النص المحوَّل.',

  recordingMsg: 'أنت تسجّل الآن.',
  recordingTabDetail: 'إذا استمررت في التسجيل فستُغلق علامة التبويب فقط. زر “جارٍ التسجيل” يعيدها.',
  recordingHideDetail: 'إذا استمررت في التسجيل فستُخفى النافذة فقط. الرمز المجاور للساعة يعيدها.',
  recordingMinimizeDetail: 'إذا استمررت في التسجيل فستُصغَّر النافذة.',

  noAnswerMsg:
    'برنامج التسجيل لا يجيب، لذلك لم ينتهِ التسجيل بعد. الصوت المسجّل حتى الآن موجود على هذا الكمبيوتر. حاول مجددًا بعد قليل.',
  endedUnsettledMsg:
    'انتهى التسجيل. الصوت موجود في قائمة التسجيلات غير المحفوظة على هذا الكمبيوتر.',

  settleMsg: 'هل تريد حفظ التسجيل؟',
  settleDetail: 'إذا اخترت لاحقًا، يبقى في قائمة التسجيلات غير المحفوظة على هذا الكمبيوتر.',
  discardMsg: 'حذف هذا التسجيل؟',
  discardDetail: 'سيُحذف الصوت. لا يمكن التراجع عن ذلك.',
  discardAddedDetail: 'سيُحذف ما سجّلته للتو فقط. تبقى الملاحظة الأصلية. لا يمكن التراجع عن ذلك.',

  deleteMsg: 'حذف هذا التسجيل؟',
  deleteWithAddedDetail: 'سيُحذف أيضًا كل ما سُجّل تكملةً له. لا يمكن التراجع عن ذلك.',
  deleteChangesMsg: 'ستُفقد التصحيحات أيضًا.',
  deleteChangesDetail:
    'لا يمكن قراءة الملاحظة التي أُضيف إليها هذا التسجيل، لذلك تعذّرت إعادة التصحيحات غير المحفوظة إليها. هل تريد الحذف على أي حال؟',
  deleteRefusedMsg: 'إنه مفتوح في علامة تبويب أو ما زال قيد التحقق، لذلك لم يُحذف.',

  changedMsg: 'تغيّرت هذه الملاحظة في مكان آخر.',
  changedDetail: 'للاحتفاظ بالنسختين، يُحفظ ما تراه هنا باسم آخر. ويبقى الملف كما هو.',
  goneMsg: 'ملف هذه الملاحظة لم يعد موجودًا.',
  goneDetail: 'ربما نُقل أو حُذف. احفظ ما تراه هنا باسم آخر.',
  notReplacedMsg:
    'لا يمكن استبدال ملف بأمان هنا. تُرك الملف الأصلي كما كان. احفظ باسم آخر أو في مكان آخر.',
  inUseMsg: 'يستخدم برنامج آخر هذا الملف، لذلك لم يُحفظ.',
  inUseDetail:
    'أغلق الملف في ذلك البرنامج أو انتظر قليلًا ثم حاول مجددًا. تُرك الملف الأصلي كما كان.',
  openElsewhere: 'ذلك الملف مفتوح في علامة تبويب أخرى. اختر اسمًا آخر.',

  updateHeldMsg: 'سيثبّت GenOffice التحديث عند إنهاء التسجيل.',

  failNotANote: 'هذا الملف ليس ملاحظة صوتية.',
  failTooLarge: 'هذه الملاحظة الصوتية أكبر من أن تُفتح.',
  failUnreadable: 'تعذّرت قراءة الملف.',
  failGone: 'لم يعد هذا التسجيل موجودًا.',
  failNoRecorder: 'جزء من GenOffice تحتاج إليه الملاحظات الصوتية مفقود. أعد تثبيت GenOffice.',
  failSave: 'تعذّر حفظ الملاحظة. لا يزال تسجيلك على هذا الكمبيوتر.',
  failNoSpace: 'القرص ممتلئ. لا يزال تسجيلك على هذا الكمبيوتر.',
  failDeleteSound: 'تعذّر حذف الصوت.',

  trayRecording: 'جارٍ التسجيل',
  trayPaused: 'التسجيل متوقف مؤقتًا',
  trayOpen: 'إظهار التسجيل',
} satisfies Record<keyof typeof zh, string>
