// @vitest-environment jsdom
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import {
  TEXT_CURSOR_ATTRIBUTE,
  TEXT_CURSOR_CSS,
  TEXT_CURSOR_STYLE_ID,
  installTextCursor,
  wantsTextCursor,
} from '../studio-plugin/text-cursor.mjs'

/** The studio's scroll area with one page canvas, as index.html and the canvas pool make it. */
function editor(withContainer = true): Document {
  return new JSDOM(
    `<!doctype html><html><head></head><body>${
      withContainer
        ? '<div id="scroll-container"><div id="scroll-content"><canvas class="document-page-canvas"></canvas></div></div>'
        : ''
    }</body></html>`,
  ).window.document
}

/** Lets the MutationObserver's callback run. */
const settle = () => new Promise((done) => setTimeout(done, 0))

describe('text cursor over the pages', () => {
  it('puts one style sheet that gives the page canvases the I-beam', () => {
    const doc = editor()
    installTextCursor(doc)
    installTextCursor(doc)
    const sheets = doc.querySelectorAll(`#${TEXT_CURSOR_STYLE_ID}`)
    expect(sheets).toHaveLength(1)
    expect(sheets[0].textContent).toBe(TEXT_CURSOR_CSS)
    expect(TEXT_CURSOR_CSS).toContain(
      `#scroll-container[${TEXT_CURSOR_ATTRIBUTE}] canvas.document-page-canvas`,
    )
    expect(TEXT_CURSOR_CSS).toContain('cursor: text')
  })

  it('marks the container while the studio leaves the pointer to the default', () => {
    const doc = editor()
    installTextCursor(doc)
    expect(doc.getElementById('scroll-container')!.hasAttribute(TEXT_CURSOR_ATTRIBUTE)).toBe(true)
  })

  it("steps aside for the studio's own cursor and comes back when it is cleared", async () => {
    const doc = editor()
    const container = doc.getElementById('scroll-container')!
    installTextCursor(doc)

    for (const own of ['col-resize', 'move', 'pointer', 'crosshair', 'not-allowed']) {
      container.style.cursor = own
      await settle()
      expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE), own).toBe(false)
      container.style.cursor = ''
      await settle()
      expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE), own).toBe(true)
    }
  })

  it('leaves the highlighter its pen cursor', async () => {
    const doc = editor()
    const container = doc.getElementById('scroll-container')!
    installTextCursor(doc)
    container.classList.add('highlight-pen-mode')
    container.style.setProperty('--highlight-pen-cursor', 'url(pen.svg) 2 18, text')
    await settle()
    expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE)).toBe(false)
    container.classList.remove('highlight-pen-mode')
    await settle()
    expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE)).toBe(true)
  })

  it('takes the mark away and stops following when stopped', async () => {
    const doc = editor()
    const container = doc.getElementById('scroll-container')!
    const stop = installTextCursor(doc)
    stop()
    expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE)).toBe(false)
    container.style.cursor = 'move'
    container.style.cursor = ''
    await settle()
    expect(container.hasAttribute(TEXT_CURSOR_ATTRIBUTE)).toBe(false)
  })

  it('does nothing in a document without the scroll area', () => {
    const doc = editor(false)
    expect(() => installTextCursor(doc)()).not.toThrow()
    expect(doc.getElementById(TEXT_CURSOR_STYLE_ID)).toBeNull()
  })

  it('reads the default from the inline cursor and the highlighter class', () => {
    const doc = editor()
    const container = doc.getElementById('scroll-container')!
    expect(wantsTextCursor(container)).toBe(true)
    container.style.cursor = 'grab'
    expect(wantsTextCursor(container)).toBe(false)
  })
})
