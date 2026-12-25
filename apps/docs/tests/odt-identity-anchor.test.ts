import { describe, expect, it } from 'vitest'
import { hasParagraphAnchors } from '../src/renderer/ai/inherit-formatting'

const para = (attrs: Record<string, unknown>) => ({ attrs }) as never

describe('paragraph anchors', () => {
  it('does not count the identity bookmark an opened ODT gives every paragraph', () => {
    expect(hasParagraphAnchors(para({ hiddenBookmarks: ['_odtp12'] }))).toBe(false)
  })

  it('still counts ODT marker bookmarks, other hidden bookmarks and visible anchors', () => {
    expect(hasParagraphAnchors(para({ hiddenBookmarks: ['_odtp1', '_odtm1_0'] }))).toBe(true)
    expect(hasParagraphAnchors(para({ hiddenBookmarks: ['_Toc123'] }))).toBe(true)
    expect(hasParagraphAnchors(para({ bookmarks: ['intro'] }))).toBe(true)
    expect(hasParagraphAnchors(para({ commentStarts: ['1'] }))).toBe(true)
  })
})
