// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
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

describe.skipIf(!existsSync(chromium.executablePath()))('Word flow layout in Chromium', () => {
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(`<!doctype html><style>* {box-sizing:border-box} body {margin:0;line-height:1.25} ${css}</style>
      <div class="m-docx-workspace"><div class="m-docx-view"><article class="m-docx-flow">Text</article></div>
      <div class="m-docx-editor"><div><div class="m-docx-flow-editor"><header class="m-docx-readonly-part">Header</header>
      <div><div class="doc-page">Text</div></div></div></div></div></div>`)
  })
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    browser = await chromium.launch()
    page = await browser.newPage()
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing HTTP port')
    await page.goto(`http://127.0.0.1:${address.port}`)
  })
  afterAll(async () => {
    await browser?.close()
    server.close()
  })

  it.each([1280, 1800])('matches the reading and editing widths at %ipx', async (width) => {
    await page.setViewportSize({ width, height: 842 })
    for (const zoom of [0.8, 1.2, 2.4]) {
      await page
        .locator('.m-docx-workspace')
        .evaluate(
          (el, size) => (el as HTMLElement).style.setProperty('--docx-text-size', size + 'rem'),
          zoom,
        )
      const measure = (selector: string) =>
        page.locator(selector).evaluate((el) => el.getBoundingClientRect().width)
      const reading = await measure('.m-docx-flow')
      expect(await measure('.m-docx-editor .doc-page')).toBe(reading)
      if (width === 1800) expect(reading).toBeLessThan(width)
    }
  })

  it('preserves the inherited line height of read-only editor bands on wide screens', async () => {
    const lineHeight = () =>
      page.locator('.m-docx-readonly-part').evaluate((el) => getComputedStyle(el).lineHeight)
    await page.setViewportSize({ width: 839, height: 390 })
    const narrow = await lineHeight()
    await page.setViewportSize({ width: 844, height: 390 })
    expect(await lineHeight()).toBe(narrow)
  })

  it.each([
    [1280, 842],
    [844, 390],
  ])('keeps the loading label inside a %i by %i viewport', async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div class="m-docx-workspace" id="loading"><div class="ds-doc-skeleton"><div class="ds-doc-skeleton-page"></div><p>Opening</p></div></div>',
      )
      document.querySelector<HTMLElement>('#loading')!.style.cssText =
        'position:fixed;inset:0;height:calc(100% - 100px);overflow:hidden'
    })
    const fits = await page
      .locator('#loading')
      .evaluate(
        (el) =>
          el.querySelector('p')!.getBoundingClientRect().bottom <=
          el.getBoundingClientRect().bottom,
      )
    await page.locator('#loading').evaluate((el) => el.remove())
    expect(fits).toBe(true)
  })
})
