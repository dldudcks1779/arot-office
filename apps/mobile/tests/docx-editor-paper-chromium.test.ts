// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const css = [
  'styles/m-tokens.css',
  'ds/ds.css',
  'editors/docx/read/flow.css',
  'editors/docx/editor/flow.css',
]
  .map((path) => readFileSync(new URL('../src/renderer/' + path, import.meta.url), 'utf8'))
  .join('\n')

const RESERVED = 72

function html(editing: boolean, hidden = false) {
  return `<!doctype html><html data-theme="dark"><style>* {box-sizing:border-box} html, body {margin:0;height:100%} ${css}</style>
    <div class="m-docx-workspace" style="--ds-floating-reserved:${RESERVED}px">
      <div class="m-docx-view"><article class="m-docx-flow">Text</article></div>
      <div class="m-docx-editor"${hidden ? ' hidden' : ''}><div><div class="m-docx-flow-editor" data-docx-theme="dark" data-docx-editing="${editing}">
        <div><div class="doc-page">Short text</div></div></div></div></div>
    </div></html>`
}

describe.skipIf(!existsSync(chromium.executablePath()))('Word editing paper in Chromium', () => {
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    browser = await chromium.launch()
    page = await browser.newPage()
  })
  afterAll(async () => {
    await browser?.close()
  })

  const box = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
    })

  async function hideReadView() {
    await page.locator('.m-docx-view').evaluate((el) => ((el as HTMLElement).hidden = true))
  }

  it.each([
    [390, 844],
    [1280, 842],
  ])('fills the whole editing area with paper while editing at %ix%i', async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.setContent(html(true))
    await hideReadView()
    const area = await box('.m-docx-editor')
    const paper = await box('.m-docx-flow-editor')
    expect(area.height).toBeGreaterThan(400)
    expect(paper.top).toBe(area.top)
    expect(paper.bottom).toBe(area.bottom)
    // The floating row's room is paper now, not the app background.
    const hit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('.m-docx-flow-editor') !== null,
      { x: width / 2, y: area.bottom - 2 },
    )
    expect(hit).toBe(true)
    expect(
      await page
        .locator('.m-docx-flow-editor')
        .evaluate((el) => getComputedStyle(el).paddingBottom),
    ).toBe(`${RESERVED}px`)
  })

  it('keeps the editing column as wide as the reading column on wide screens', async () => {
    await page.setViewportSize({ width: 1280, height: 842 })
    await page.setContent(html(true))
    const reading = (await box('.m-docx-flow')).width
    await hideReadView()
    expect((await box('.m-docx-editor .doc-page')).width).toBe(reading)
  })

  it('leaves the view after Done and the read view as they were', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.setContent(html(false))
    const view = await page.locator('.m-docx-view').evaluate((el) => {
      const style = getComputedStyle(el)
      return { background: style.backgroundColor, paddingBottom: style.paddingBottom }
    })
    expect(view).toEqual({ background: 'rgba(0, 0, 0, 0)', paddingBottom: `${RESERVED}px` })
    await hideReadView()
    const area = await box('.m-docx-editor')
    const paper = await box('.m-docx-flow-editor')
    expect(paper.bottom).toBeLessThan(area.bottom - RESERVED)
    expect(
      await page.locator('.m-docx-editor').evaluate((el) => getComputedStyle(el).paddingBottom),
    ).toBe(`${RESERVED}px`)
  })

  it('keeps a hidden editing area hidden', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.setContent(html(true, true))
    expect(
      await page.locator('.m-docx-editor').evaluate((el) => getComputedStyle(el).display),
    ).toBe('none')
  })
})
