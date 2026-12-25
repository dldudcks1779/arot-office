// @vitest-environment jsdom
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { DIALOG_THEME_ATTRIBUTE } from '../studio-plugin/dialog-theme.mjs'
import {
  TOOLBAR_THEME_CSS,
  TOOLBAR_THEME_STYLE_ID,
  installToolbarTheme,
} from '../studio-plugin/toolbar-theme.mjs'

function page(): Document {
  return new JSDOM('<!doctype html><html><head></head><body></body></html>').window.document
}

describe('HWP toolbar icons in one grey ink', () => {
  it('installs one style sheet, however often it is called', () => {
    const doc = page()
    expect(installToolbarTheme(doc)).toBe(true)
    expect(installToolbarTheme(doc)).toBe(true)
    const sheets = doc.querySelectorAll(`#${TOOLBAR_THEME_STYLE_ID}`)
    expect(sheets).toHaveLength(1)
    expect(sheets[0]?.textContent).toBe(TOOLBAR_THEME_CSS)
  })

  it('greys the sprite and the text icons, only while the app skin is on', () => {
    expect(TOOLBAR_THEME_CSS).toContain('#icon-toolbar .tb-sprite')
    expect(TOOLBAR_THEME_CSS).toContain('filter: grayscale(1)')
    expect(TOOLBAR_THEME_CSS).toContain('#icon-toolbar .tb-icon-text')
    // every rule sits behind the attribute the oldschool skin turns off
    const selectors = TOOLBAR_THEME_CSS.split('{')
      .slice(0, -1)
      .flatMap((head) => head.split('}').pop()!.split(','))
      .map((selector) => selector.trim())
      .filter(Boolean)
    expect(selectors.length).toBeGreaterThan(0)
    for (const selector of selectors) {
      expect(selector.startsWith(`:root[${DIALOG_THEME_ATTRIBUTE}]`)).toBe(true)
    }
  })

  it('uses no raw colour', () => {
    expect(TOOLBAR_THEME_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![\w-])/)
    expect(TOOLBAR_THEME_CSS).not.toMatch(/rgba?\(/)
  })
})
