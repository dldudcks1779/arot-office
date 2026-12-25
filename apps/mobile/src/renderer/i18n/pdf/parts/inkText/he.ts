import type { zh } from './zh'

export const he = {
  pdfInkTextHint:
    'הקישו על מקום ריק כדי להוסיף תיבת טקסט. גררו תיבה כדי להזיז אותה והקישו עליה כדי לערוך; הקישו על טקסט המסמך כדי לשנות אותו במקומו.',
  pdfInkTextResize: 'גררו כדי לשנות את רוחב התיבה',
  pdfInkTextRedrawOthers: 'תיבות טקסט שנוצרו באפליקציות אחרות יצוירו מחדש וייראו מעט אחרת.',
  pdfInkTextReplied:
    'בתיבת טקסט עם תגובות אי אפשר לשנות טקסט או עיצוב. אפשר רק להזיז או למחוק אותה.',
} as const satisfies Record<keyof typeof zh, string>
