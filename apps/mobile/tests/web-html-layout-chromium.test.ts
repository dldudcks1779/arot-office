// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

describe.skipIf(!existsSync(chromium.executablePath()))('HTML mobile layout', () => {
  let browser: Browser
  let page: Page
  let css: string
  let js: string
  beforeAll(async () => {
    const bundle = await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['tests/fixtures/web-html-layout.tsx'],
      loader: { '.svg': 'dataurl', '.woff2': 'dataurl' },
      external: ['genoffice-app://*'],
      alias: {
        '@genoffice/ui/tokens.css': '../../packages/ui/src/tokens.css',
        '@genoffice/ui': '../../packages/ui/src/use-redact-label.ts',
      },
      write: false,
      outdir: 'out',
      bundle: true,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))!.text
    js = bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text
    browser = await chromium.launch()
  })
  beforeEach(async () => {
    page = await browser.newPage({ viewport: { width: 960, height: 500 } })
    await page.route('http://test.local/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
    )
    await page.goto('http://test.local/')
    await page.addStyleTag({
      content:
        css +
        'body{margin:0}main{height:100vh;display:flex;--m-floating-bottom:12px;--m-floating-h:48px;--m-space-2:12px}@media print{.ds-floating-tools{display:none!important}}',
    })
    await page.addScriptTag({
      content: js,
    })
  })
  afterEach(async () => page?.close())
  afterAll(async () => browser?.close())
  async function draw(html: string, tools: boolean, raw = false) {
    await page.evaluate((args) => (window as any).draw(...args), [html, tools, raw])
    if (raw) await page.locator('textarea').waitFor()
    else await page.frameLocator('iframe').locator('#content').waitFor()
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    )
  }
  const source = (css: string, dir = 'ltr') => `<!doctype html><html dir="${dir}"><style>
html,body{margin:0;height:100%}body > :last-child{border-top:3px solid}body::after{content:"end";display:block}
*{transition:padding 2s!important} ${css}</style><body><section id="content"><p>text</p></section><footer>foot</footer></body></html>`
  for (const zoom of [0.5, 1, 3]) {
    it(`reserves 72 screen pixels at zoom ${zoom} without moving author boxes`, async () => {
      const html = source(
        `html{zoom:${zoom}}body{display:flex;flex-direction:column;align-items:center}#content{min-height:2000px}footer{position:fixed;bottom:0}*{visibility:visible!important;pointer-events:auto!important}`,
        'rtl',
      )
      await draw(html, false)
      const frame = page.frameLocator('iframe')
      const metrics = () =>
        frame.locator('html').evaluate((el) => ({
          height: el.scrollHeight,
          width: el.scrollWidth,
          boxes: [...el.querySelectorAll('body > *')].map((n) =>
            n.getBoundingClientRect().toJSON(),
          ),
        }))
      const initial = await metrics()
      await draw(html, true)
      await expect.poll(async () => (await metrics()).height - initial.height).toBe(72)
      expect((await metrics()).boxes).toEqual(initial.boxes)
      expect((await metrics()).width).toBe(initial.width)
      expect(await page.locator('iframe').evaluate((el) => el.clientWidth)).toBe(960)
      const liveZoom = zoom === 3 ? 0.5 : 3
      await frame.locator('html').evaluate((el, z) => {
        ;(el as HTMLElement).style.zoom = String(z)
      }, liveZoom)
      const enlarged = (await metrics()).height
      await draw(html, false)
      await expect.poll(async () => enlarged - (await metrics()).height).toBe(72)
      await frame.locator('html').evaluate((el) => {
        ;(el as HTMLElement).style.zoom = ''
      })
      await draw(html, true)
      await page.emulateMedia({ media: 'print' })
      await expect.poll(async () => (await metrics()).height).toBe(initial.height)
      await page.emulateMedia({ media: 'screen' })
      await draw(html, false)
      await expect.poll(async () => (await metrics()).height).toBe(initial.height)
    })
  }
  it('remeasures resized content without accumulating room or adding anything to PDF pages', async () => {
    const html = source('#content{height:1800px}')
    await draw(html, false)
    const frame = page.frameLocator('iframe')
    const height = () => frame.locator('html').evaluate((el) => el.scrollHeight)
    const initial = await height()
    const pdfStreams = async () => {
      await page.emulateMedia({ media: 'print' })
      const bytes = await page.pdf({ tagged: false })
      await page.emulateMedia({ media: 'screen' })
      return Array.from(
        bytes.toString('latin1').matchAll(/\bstream\r?\n([\s\S]*?)\r?\nendstream/g),
        (match) => match[1],
      )
    }
    const baseline = await pdfStreams()
    expect(baseline.length).toBeGreaterThan(0)
    await draw(html, true)
    await expect.poll(height).toBe(initial + 72)
    await frame.locator('#content').evaluate((el) => {
      ;(el as HTMLElement).style.height = '2200px'
    })
    await expect.poll(height).toBe(initial + 472)
    await frame.locator('#content').evaluate((el) => {
      ;(el as HTMLElement).style.height = ''
    })
    await expect.poll(height).toBe(initial + 72)
    expect(await pdfStreams()).toEqual(baseline)
  })

  it('keeps the outer page short while its inner box reports scrolling', async () => {
    const html = source(
      'body{display:grid;place-items:center}#content{height:180px;overflow:auto}p{height:2000px}',
    )
    await draw(html, true)
    const content = page.frameLocator('iframe').locator('#content')
    await expect
      .poll(() => content.evaluate((el) => el.ownerDocument.documentElement.scrollHeight))
      .toBe(500)
    await content.hover()
    await page.waitForTimeout(200)
    await page.mouse.wheel(0, 100)
    await page.mouse.wheel(0, 120)
    const row = page.locator('.ds-floating-row')
    await expect.poll(() => row.getAttribute('data-visibility')).toBe('hidden')
    await page.mouse.wheel(0, -110)
    await expect.poll(() => row.getAttribute('data-visibility')).toBe('shown')
    await page.evaluate(() => {
      const old = document.querySelector('iframe')!.contentDocument!
      const remove = old.removeEventListener.bind(old)
      ;(window as any).detached = []
      old.removeEventListener = (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: EventListenerOptions | boolean,
      ) => {
        ;(window as any).detached.push(type)
        remove(type, listener, options)
      }
    })
    await draw(
      source(
        'body{display:flex;align-items:center;justify-content:center}body::after{content:none}footer{position:fixed}',
      ),
      true,
    )
    await expect.poll(() => page.evaluate(() => (window as any).detached)).toContain('wheel')
    await expect
      .poll(() =>
        page
          .frameLocator('iframe')
          .locator('html')
          .evaluate((el) => el.querySelector(':scope > [aria-hidden]') === null),
      )
      .toBe(true)
    await page
      .frameLocator('iframe')
      .locator('p')
      .evaluate((el) => {
        el.ownerDocument.getSelection()!.selectAllChildren(el)
      })
    await expect.poll(() => row.getAttribute('data-visibility')).toBe('shown')
    await draw('line\n'.repeat(200), true, true)
    const field = page.locator('textarea')
    expect(await field.evaluate((el) => el.getBoundingClientRect().width)).toBe(960)
    await field.hover()
    await page.waitForTimeout(200)
    await page.mouse.wheel(0, 130)
    await page.mouse.wheel(0, 150)
    await expect.poll(() => row.getAttribute('data-visibility')).toBe('hidden')
  })
  for (const lang of ['de', 'it']) {
    it(`fits real ${lang} sheet controls at 360px and 200% text`, async () => {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'))
      for (const name of ['find', 'hide', 'text']) {
        await page.evaluate(([lang, name]) => (window as any).showSheet(lang, name), [lang, name])
        const selector =
          name === 'find'
            ? '.web-find-row'
            : name === 'hide'
              ? '.web-hide-actions'
              : '.web-html-text-actions'
        const controls = page.locator(selector)
        await controls.first().waitFor()
        expect(await page.locator('html').getAttribute('lang')).toMatch(new RegExp('^' + lang))
        expect(
          await controls
            .locator('button.ds-btn')
            .first()
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
        ).toBe(28)
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        const sizes = await controls.evaluateAll((rows) =>
          rows.flatMap((row) =>
            [...row.querySelectorAll('button,input')].map((el) => {
              const box = el.getBoundingClientRect()
              return {
                left: box.left,
                right: box.right,
                width: box.width,
                overflow: el.scrollWidth - el.clientWidth,
              }
            }),
          ),
        )
        expect(sizes.length).toBeGreaterThan(1)
        for (const size of sizes) {
          expect(size.left).toBeGreaterThanOrEqual(0)
          expect(size.right).toBeLessThanOrEqual(360)
          expect(size.width).toBeGreaterThan(32)
          expect(size.overflow).toBeLessThanOrEqual(1)
        }
      }
    })
  }
})
