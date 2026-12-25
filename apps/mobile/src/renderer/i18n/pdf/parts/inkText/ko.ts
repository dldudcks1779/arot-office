import type { zh } from './zh'

export const ko = {
  pdfInkTextHint:
    '빈 곳을 누르면 글상자를 넣습니다. 글상자는 끌어서 옮기고 눌러서 고치며, 문서 글자를 누르면 그 자리에서 고칩니다.',
  pdfInkTextResize: '끌어서 상자 폭 바꾸기',
  pdfInkTextRedrawOthers: '다른 앱에서 만든 글상자는 다시 그려져 모양이 조금 바뀝니다.',
  pdfInkTextReplied:
    '답글이 달린 글상자는 글과 서식을 고칠 수 없습니다. 옮기거나 지울 수만 있습니다.',
} as const satisfies Record<keyof typeof zh, string>
