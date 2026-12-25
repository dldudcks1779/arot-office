import type { zh } from './zh'

export const ko = {
  pageGrid: '페이지 모아 보기',
  pageGridTip:
    '모든 페이지를 격자로 한눈에 봅니다. 더블클릭하거나 Enter를 누르면 그 페이지로 이동하고, Esc를 누르면 닫습니다.',
  pageGridCount: '{total}페이지',
  pageGridSelected: '{count}개 선택됨',
  pageGridSizeLabel: '미리보기 크기',
  pageGridSmaller: '작게',
  pageGridLarger: '크게',
  pageGridClose: '보통 보기로 돌아가기',
  pageGridPageLabel: '{page}페이지',
} satisfies Record<keyof typeof zh, string>
