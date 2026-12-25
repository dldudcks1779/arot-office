import type { zh } from './zh'

export const ko = {
  pdfInkZoomBar: '확대해서 쓰기 도구',
  pdfInkZoomTitle: '확대해서 쓰기 · {zoom}배',
  pdfInkZoomStrip: '쓰기 칸. 여기에 쓴 글씨는 쪽의 네모 안에 작게 들어갑니다',
  pdfInkZoomBox: '확대할 네모, 끌어서 옮기기',
  pdfInkZoomResize: '네모 크기 바꾸기',
  pdfInkZoomNext: '다음 칸',
  pdfInkZoomClose: '확대해서 쓰기 닫기',
} as const satisfies Record<keyof typeof zh, string>
