import type { zh } from './zh'

export const ja = {
  pageGrid: 'ページ一覧',
  pageGridTip:
    'すべてのページをグリッド表示します。ダブルクリックまたは Enter でページを開き、Esc で閉じます。',
  pageGridCount: '全 {total} ページ',
  pageGridSelected: '{count} 件選択',
  pageGridSizeLabel: 'サムネイルサイズ',
  pageGridSmaller: '小さく',
  pageGridLarger: '大きく',
  pageGridClose: '通常表示に戻る',
  pageGridPageLabel: '{page} ページ',
} satisfies Record<keyof typeof zh, string>
