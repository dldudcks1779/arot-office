// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const css = [
  'styles/m-tokens.css',
  'shell/shell.css',
  'shell/hwp-sheets.css',
  'editors/HwpTableSheet.css',
]
  .map((path) => readFileSync(new URL('../src/renderer/' + path, import.meta.url), 'utf8'))
  .join('\n')

describe.skipIf(!existsSync(chromium.executablePath()))(
  'HWP flow and stage-row layout in Chromium',
  () => {
    const server = createServer((_request, response) => {
      response.setHeader('Content-Type', 'text/html')
      response.end(`<!doctype html><style>* {box-sizing:border-box} body {margin:0} ${css}
        .test-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
      </style>
      <div class="test-shell">
        <main class="mobile-editor-stage" id="stage">
          <div class="mobile-hwp-flow" id="flow">
            <div class="mobile-hwp-flow-frame" id="flow-frame">Flow content</div>
          </div>
          <div class="mobile-hwp-stage-row" id="stage-row" data-hidden="true">
            <div class="mobile-hwp-layer" id="page-layer" data-hidden="true">Page editor</div>
          </div>
        </main>
      </div>`)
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

    it.each([
      [390, 640],
      [900, 700],
    ])(
      'gives flow view the full stage height when the page stage-row is hidden at %ix%i',
      async (width, height) => {
        await page.setViewportSize({ width, height })
        const metrics = await page.evaluate(() => {
          const stage = document.getElementById('stage')!
          const flow = document.getElementById('flow')!
          const stageRow = document.getElementById('stage-row')!
          const style = getComputedStyle(stageRow)
          return {
            stageHeight: stage.getBoundingClientRect().height,
            flowHeight: flow.getBoundingClientRect().height,
            stageRowVisibility: style.visibility,
            stageRowPointerEvents: style.pointerEvents,
            stageRowPosition: style.position,
          }
        })
        expect(metrics.flowHeight).toBe(metrics.stageHeight)
        expect(metrics.stageRowPosition).toBe('absolute')
        expect(metrics.stageRowVisibility).toBe('hidden')
        expect(metrics.stageRowPointerEvents).toBe('none')
      },
    )
  },
)
