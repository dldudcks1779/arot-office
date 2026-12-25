import type { zh } from './zh'

export const ko = {
  pdfDrawFirstHint: '한 손가락은 그리기, 두 손가락은 화면 이동',
  pdfDrawColorRed: '빨강',
  pdfDrawColorYellow: '노랑',
  pdfDrawColorGreen: '초록',
  pdfDrawColorBlue: '파랑',
  pdfDrawColorBlack: '검정',
  pdfDrawRefused: '지금은 그릴 수 없습니다. 잠시 뒤 다시 해 보세요.',
} as const satisfies Record<keyof typeof zh, string>
