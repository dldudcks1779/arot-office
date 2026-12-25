import type { zh } from './zh'

export const ko = {
  scanPaperLabel: '용지 크기',
  scanPaperImageSize: '쪽 크기 그대로',
  scanQualityLabel: '화질',
  scanQualityOriginal: '원래 화질',
  scanQualityBalanced: '보통',
  scanQualityCompact: '작게',
  scanQualityEstimate: '예상 크기: 약 {size}',
  scanRecentNamesLabel: '최근 이름',
  scanCopyAllText: '글자 모두 복사',
  scanCopiedTextToast: '모든 쪽의 글자를 복사했습니다.',
  scanAskAi: 'AI에게 묻기',
  scanDeleteAfterExportConfirm: '내보내기가 끝났습니다. 이 묶음을 지울까요?',
  scanDeleteAfterExportDelete: '지우기',
  scanDeleteAfterExportKeep: '남기기',
  scanErrStorageFull: '저장 공간이 부족합니다. 묶음은 그대로 남아 있습니다.',
  scanErrCopyFailed: '글자를 복사하지 못했습니다.',
} as const satisfies Record<keyof typeof zh, string>
