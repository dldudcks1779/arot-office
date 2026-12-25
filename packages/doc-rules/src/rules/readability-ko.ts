import type { RuleSet } from '../rule-set'

/**
 * General readability rules for Korean Hangul documents: layout ergonomics, multi-page
 * table readability, reference alignment, and line-wrap hygiene.
 *
 * No rule here is marked `violation` because readability choices can be intentional in
 * forms or posters; structural readability issues are `check`, stylistic ones `suggestion`.
 */
export const READABILITY_RULES: RuleSet = {
  id: 'readability-ko',
  version: 1,
  title: '한글 문서 가독성 점검',
  source: '이음오피스 문서 가독성 기준 (레이아웃·표·참조)',
  limits: {
    mergedShare: 1 / 3,
    mergedRowSpan: 2,
    blankRun: 3,
    denseBodyLineSpacing: 140,
    longCenteredLines: 3,
    shortLastLineRatio: 0.3,
  },
  rules: [
    {
      id: 'readability.table-overflow',
      severity: 'check',
      enabled: true,
      principle: 'readability',
      title: '본문 폭을 넘친 표',
      why: '표 너비가 단 너비보다 넓으면 인쇄나 PDF에서 오른쪽 테두리가 잘리거나 여백을 침범합니다.',
    },
    {
      id: 'readability.table-repeat-header',
      severity: 'check',
      enabled: true,
      principle: 'readability',
      title: '여러 쪽 표에 제목 줄 반복 없음',
      why: '쪽을 넘어 이어지는 표는 첫 행(제목 줄)이 반복되지 않으면 다음 쪽에서 열의 뜻을 다시 찾아야 합니다.',
    },
    {
      id: 'readability.ref-page-mismatch',
      severity: 'check',
      enabled: true,
      principle: 'readability',
      title: '표·그림 참조와 대상이 다른 쪽에 있음',
      why: '"표 N", "그림 N"을 가리키는 문장과 그 표·그림이 서로 다른 쪽에 놓여 페이지를 앞뒤로 넘겨야 합니다.',
    },
    {
      id: 'readability.word-break',
      severity: 'check',
      enabled: true,
      principle: 'readability',
      title: '한글 낱말 중간 줄바꿈',
      why: '줄바꿈이 글자 단위로 설정된 여러 줄 문단은 낱말 중간이 끊겨 읽기 흐름이 깨집니다. 어절 단위를 권장합니다.',
    },
    {
      id: 'readability.manual-page-ref',
      severity: 'suggestion',
      enabled: true,
      principle: 'readability',
      title: '글로 직접 적은 쪽 번호 참조',
      why: '"3쪽", "다음 쪽"처럼 직접 적은 쪽 참조는 문서 편집이나 쪽 맞춤 뒤 실제 쪽과 어긋날 수 있습니다.',
    },
    {
      id: 'readability.short-last-line',
      severity: 'suggestion',
      enabled: false,
      principle: 'readability',
      title: '끝 줄에 몇 단어만 남은 문단',
      why: '문단의 마지막 줄이 너무 짧으면 한 줄을 더 차지해 여백이 어색해집니다. 쪽 맞춤의 자간 미세 조정으로 정리할 수 있습니다.',
    },
    {
      id: 'readability.dense-line-spacing',
      severity: 'suggestion',
      enabled: false,
      principle: 'readability',
      title: '줄 간격이 좁은 문단',
      why: '여러 줄 본문의 줄 간격이 140%보다 좁으면 행간이 답답해 읽기 피로도가 높아집니다.',
    },
    {
      id: 'readability.narrow-cell-justify',
      severity: 'suggestion',
      enabled: false,
      principle: 'readability',
      title: '좁은 표 칸의 양쪽 정렬',
      why: '좁은 칸에 양쪽 정렬을 쓰면 낱말 사이 빈칸이 과하게 벌어집니다. 왼쪽 정렬이 읽기 편합니다.',
    },
    {
      id: 'readability.long-centered',
      severity: 'suggestion',
      enabled: false,
      principle: 'readability',
      title: '세 줄 이상 가운데 정렬',
      why: '긴 문단을 가운데 정렬하면 매 줄의 시작 위치가 달라 시선이 흔들립니다. 제목이나 짧은 안내에만 쓰는 편이 좋습니다.',
    },
    {
      id: 'blank.run',
      severity: 'suggestion',
      enabled: false,
      principle: 'readability',
      title: '이어진 빈 줄',
      why: '빈 문단 여러 개 대신 문단 위·아래 간격을 쓰면 쪽 경계에서 불필요한 빈 공간이 생기지 않습니다.',
    },
  ],
}
