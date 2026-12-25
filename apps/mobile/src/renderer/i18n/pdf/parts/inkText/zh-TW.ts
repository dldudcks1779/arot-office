import type { zh } from './zh'

export const zhTW = {
  pdfInkTextHint:
    '點一下空白處可新增文字方塊。拖曳文字方塊可移動，點一下可編輯；點一下文件文字則就地修改。',
  pdfInkTextResize: '拖曳以變更文字方塊寬度',
  pdfInkTextRedrawOthers: '其他應用程式建立的文字方塊會重新繪製，外觀會略有變化。',
  pdfInkTextReplied: '附有回覆的文字方塊無法修改文字和格式，只能移動或刪除。',
} as const satisfies Record<keyof typeof zh, string>
