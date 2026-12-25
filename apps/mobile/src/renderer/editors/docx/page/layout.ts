import { rememberedLayout, rememberLayout, type HwpLayout } from '../../../shell/layoutMemory'

export type DocxViewLayout = HwpLayout

export function docxViewLayout(storage: Storage, docKey: string): DocxViewLayout {
  return rememberedLayout(storage, `docx:${docKey}`) ?? 'page'
}

export function rememberDocxViewLayout(storage: Storage, docKey: string, layout: DocxViewLayout) {
  rememberLayout(storage, `docx:${docKey}`, layout)
}

export function fitPageScale(width: number, paper: number): number {
  return width > 0 && paper > 0 ? Math.min(3, width / paper) : 1
}

export function clampPageScale(scale: number, fit: number): number {
  return Math.min(3, Math.max(fit, scale))
}

export function closestPageIndex(
  tops: readonly number[],
  scrollTop: number,
  maxScroll: number,
  viewportHeight: number,
): number {
  if (scrollTop <= 0) return 0
  if (tops.length > 1 && maxScroll > 0 && scrollTop >= maxScroll - 1) return tops.length - 1
  const anchor = scrollTop + viewportHeight / 3
  let lo = 0
  let hi = tops.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (tops[mid]! > anchor) hi = mid
    else lo = mid + 1
  }
  return Math.max(0, lo - 1)
}
