import type { zh } from './zh'

export const ko = {
  scanInsertEntry: '스캔해서 넣기',
  scanInsertTitle: '스캔해서 넣기',
  scanInsertStartHint: '스캔한 쪽은 이 PDF에 바로 들어가며, 닫으면 임시 스캔은 지워져요.',
  scanInsertAction: '넣기',
  scanInsertPageSizeHint: '넣는 쪽 크기는 고른 자리의 앞 쪽(맨 앞이면 뒤 쪽) 크기에 맞춰요.',
  scanInsertSheetCount: '스캔한 {n}쪽을 넣습니다.',
  scanInsertPreparing: '스캔한 쪽을 준비하는 중…',
  scanInsertFailed: '스캔한 쪽을 넣지 못했습니다.',
} as const satisfies Record<keyof typeof zh, string>
