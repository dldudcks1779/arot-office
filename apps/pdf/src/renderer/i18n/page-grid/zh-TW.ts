import type { zh } from './zh'

export const zhTW = {
  pageGrid: '頁面網格',
  pageGridTip: '以網格檢視全部頁面。連按兩下或按 Enter 開啟所選頁面，按 Esc 關閉。',
  pageGridCount: '共 {total} 頁',
  pageGridSelected: '已選 {count} 頁',
  pageGridSizeLabel: '縮圖大小',
  pageGridSmaller: '縮小',
  pageGridLarger: '放大',
  pageGridClose: '返回閱讀檢視',
  pageGridPageLabel: '第 {page} 頁',
} satisfies Record<keyof typeof zh, string>
