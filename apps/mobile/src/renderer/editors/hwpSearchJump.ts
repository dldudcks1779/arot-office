/**
 * Pure jump-index resolution helpers shared by the HWP page (studio) view and flow view when
 * opening a multi-document search hit that lives inside a nested table cell or textbox.
 */

export interface HwpJumpMatchTarget {
  readonly section: number
  readonly sectionOccurrence?: number
  readonly occurrence?: number
}

/**
 * Picks the exact studio `findMatches` entry corresponding to `(section, sectionOccurrence)` in
 * reading order (body + tables + textboxes), falling back to document-wide `occurrence`.
 */
export function pickHwpStudioMatch<T extends { kind?: string; sec?: number }>(
  matches: readonly T[],
  target: HwpJumpMatchTarget,
): T | undefined {
  if (matches.length === 0) return undefined
  const inSection = matches.filter((m) => m.sec === target.section)
  if (inSection.length > 0) {
    const idx = Math.min(Math.max(0, target.sectionOccurrence ?? 0), inSection.length - 1)
    return inSection[idx]
  }
  const docIdx = Math.min(Math.max(0, target.occurrence ?? 0), matches.length - 1)
  return matches[docIdx]
}

/**
 * Picks the 0-based index into `allRanges` that matches `(section, sectionOccurrence)` using the
 * `data-sec` attributes rendered on every HWP flow block and table cell, falling back to
 * document-wide `occurrence`.
 */
export function pickFlowMatchIndex(
  allRanges: readonly Range[],
  opts?: { section?: number; sectionOccurrence?: number; occurrence?: number },
): number {
  if (allRanges.length === 0) return -1
  if (typeof opts?.section === 'number') {
    const secStr = String(opts.section)
    const secIndices: number[] = []
    for (let i = 0; i < allRanges.length; i++) {
      const node = allRanges[i]!.startContainer
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement
      const host = el?.closest?.('[data-sec]')
      if (host?.getAttribute('data-sec') === secStr) {
        secIndices.push(i)
      }
    }
    if (secIndices.length > 0) {
      const wanted = Math.min(Math.max(0, opts.sectionOccurrence ?? 0), secIndices.length - 1)
      return secIndices[wanted]!
    }
  }
  return Math.min(Math.max(0, opts?.occurrence ?? 0), allRanges.length - 1)
}
