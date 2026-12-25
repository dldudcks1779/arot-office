import type { zh } from './zh'

export const ko = {
  scanBookTabSource: '원본 설정',
  scanBookKindLabel: '처리 종류',
  scanBookKindDocument: '문서',
  scanBookKindBook: '책',
  scanBookLayoutLabel: '쪽 배치',
  scanBookLayoutSingle: '한 쪽',
  scanBookLayoutSpread: '두 쪽',
  scanBookOrderLabel: '두 쪽 순서',
  scanBookOrderLeftFirst: '왼쪽 먼저',
  scanBookOrderRightFirst: '오른쪽 먼저',
  scanBookFingerTitle: '손가락 지우기',
  scanBookFingerHint: '쪽 가장자리를 누른 손가락을 지워요.',
  scanBookSplitLabel: '나누는 선',
  scanBookSplitAdjust: '나누는 선 옮기기',
  scanBookSplitApply: '나누는 선 적용',
  scanBookSplitReset: '가운데로',
  scanBookSplitHandleTop: '위쪽 나누는 선 손잡이',
  scanBookSplitHandleCenter: '가운데 나누는 선 손잡이',
  scanBookSplitHandleBottom: '아래쪽 나누는 선 손잡이',
  scanBookErrPermissionDenied: '카메라 권한이 필요해요. 기기 설정에서 카메라를 허용해 주세요.',
} as const satisfies Record<keyof typeof zh, string>
