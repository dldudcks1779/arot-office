// Keys of the "inkText" part of the pdf strings: annotation text boxes (T15).
// zh holds the key set; every key starts with `pdfInkText`.
export const zh = {
  pdfInkTextHint:
    '在空白处点按可添加文本框。拖动文本框可移动，点按可编辑；点按文档文字则就地修改。',
  pdfInkTextResize: '拖动以更改文本框宽度',
  pdfInkTextRedrawOthers: '其他应用创建的文本框会重新绘制，外观会略有变化。',
  pdfInkTextReplied: '带回复的文本框无法修改文字和格式，只能移动或删除。',
} as const
