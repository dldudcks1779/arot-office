import { afterEach, describe, expect, it } from 'vitest'
import {
  clampPageScale,
  closestPageIndex,
  docxViewLayout,
  fitPageScale,
  rememberDocxViewLayout,
} from '../src/renderer/editors/docx/page/layout'
import { scopeSelectors, scopedStyles } from '../src/renderer/editors/docx/page/scopedStyles'
import { rememberedLayout } from '../src/renderer/shell/layoutMemory'

afterEach(() => localStorage.clear())

describe('mobile Word page view', () => {
  it('defaults to pages and remembers the reading layout per document', () => {
    expect(docxViewLayout(localStorage, 'first')).toBe('page')
    rememberDocxViewLayout(localStorage, 'first', 'flow')
    expect(docxViewLayout(localStorage, 'first')).toBe('flow')
    expect(docxViewLayout(localStorage, 'second')).toBe('page')
    expect(rememberedLayout(localStorage, 'first')).toBeNull()
  })

  it('fits the widest paper and clamps a pinch to the viewing area', () => {
    const width = fitPageScale(374, 816)
    expect(width).toBeCloseTo(374 / 816)
    expect(clampPageScale(0.2, width)).toBe(width)
    expect(clampPageScale(8, width)).toBe(3)
    expect(closestPageIndex([8, 500, 1150], 299, 1200, 600)).toBe(0)
    expect(closestPageIndex([8, 500, 1150], 300, 1200, 600)).toBe(1)
    expect(closestPageIndex([8, 100], 0, 30, 600)).toBe(0)
    expect(closestPageIndex([8, 500, 1150], 1200, 1400, 600)).toBe(2)
    expect(closestPageIndex([8, 500], 231, 231, 600)).toBe(1)
  })

  it('scopes desktop selectors without splitting selector functions or pseudo-elements', () => {
    expect(scopeSelectors(':root, .doc-page :is(p, h1)::after, [data-x="a,b"]', '.word')).toBe(
      '.word, .word .doc-page :is(p, h1)::after, .word [data-x="a,b"]',
    )
    const styles = scopedStyles(
      document,
      'body { margin: 0 } @media print { body { margin: 99px } }',
      '.word',
    )
    expect(styles).toContain('.word { margin: 0px; }')
    expect(styles).not.toContain('99px')
  })
})
