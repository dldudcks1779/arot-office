import type { zh } from './zh'

export const ar = {
  pdfInkTextHint:
    'انقر على مكان فارغ لإضافة مربع نص. اسحب المربع لنقله وانقر عليه لتعديله، وانقر على نص المستند لتغييره في مكانه.',
  pdfInkTextResize: 'اسحب لتغيير عرض المربع',
  pdfInkTextRedrawOthers:
    'سيُعاد رسم مربعات النص التي أُنشئت في تطبيقات أخرى وستبدو مختلفة قليلًا.',
  pdfInkTextReplied: 'لا يمكن تغيير نص أو تنسيق مربع نص عليه ردود. يمكن نقله أو حذفه فقط.',
} as const satisfies Record<keyof typeof zh, string>
