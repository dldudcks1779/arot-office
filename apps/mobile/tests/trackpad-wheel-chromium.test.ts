// @vitest-environment node
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

describe.skipIf(!existsSync(chromium.executablePath()))(
  'Mobile trackpad vs mouse wheel in Chromium',
  () => {
    let browser: Browser
    let page: Page
    let js: string
    let css: string

    beforeAll(async () => {
      const bundle = await build({
        absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
        entryPoints: ['tests/fixtures/trackpad-wheel-chromium.ts'],
        bundle: true,
        write: false,
        outdir: 'out',
        format: 'iife',
        loader: { '.svg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.ttf': 'dataurl' },
        define: { 'process.env.NODE_ENV': '"production"' },
      })
      js = bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text
      css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
      browser = await chromium.launch()
      page = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 })
      await page.route('http://trackpad.local/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><html><head><style>
            html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}
            #dom-grid{display:grid;grid-template-columns:repeat(4,240px);gap:8px;padding:8px}
            .box{width:240px;height:320px;overflow:auto;position:relative;border:1px solid #ccc}
            .tall{height:5000px}
            #html-wrap{position:relative;width:240px;height:320px}
            #html-scroller{width:240px;height:320px;overflow:auto}
            #html-hit{position:absolute;inset:0;touch-action:none}
            #univer-host,#mindmap-host{position:fixed;inset:0;width:1024px;height:768px;display:none}
          </style></head><body>
            <div id="dom-grid">
              <div id="hwp-before" class="box"><div class="tall">hwp-before</div></div>
              <div id="hwp-after" class="box"><div class="tall">hwp-after</div></div>
              <div id="native-box" class="box"><div class="tall">native</div></div>
              <div id="word-zoom" class="box"><div style="zoom:0.5;height:10000px">zoom</div></div>
              <div id="html-wrap">
                <div id="html-scroller"><div class="tall">html</div></div>
                <div id="html-hit"></div>
              </div>
              <div id="epub-stage" class="box" style="overflow:hidden">epub</div>
              <div id="ppt-stage" class="box" style="overflow:hidden">ppt</div>
            </div>
            <div id="univer-host"></div>
            <div id="mindmap-host"></div>
          </body></html>`,
        }),
      )
      await page.goto('http://trackpad.local/')
      if (css) await page.addStyleTag({ content: css })
      await page.addScriptTag({ content: js })
      await page.evaluate(() => window.setupDomFixtures())
    }, 60_000)

    afterAll(async () => {
      await browser?.close()
    }, 30_000)

    async function wheelBurst(selector: string, count: number, dy: number, gapMs = 16) {
      const box = (await page.locator(selector).boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      for (let i = 0; i < count; i++) {
        await page.mouse.wheel(0, dy)
        if (count > 1 && gapMs > 0) await page.waitForTimeout(gapMs)
      }
      await page.waitForTimeout(60)
    }

    it('restores native sub-pixel and full trackpad scrolling on HWP #scroll-container while preserving Ctrl+wheel zoom', async () => {
      // Sub-pixel trackpad burst (60 x 0.4 px = 24 px): rhwp-studio before fix truncates to 0!
      await wheelBurst('#hwp-before', 60, 0.4, 4)
      await wheelBurst('#hwp-after', 60, 0.4, 4)
      const sub = await page.evaluate(() => window.readHwpStats())
      expect(sub.beforeScroll).toBe(0)
      expect(sub.afterScroll).toBe(24)
      expect(sub.afterPrevented).toBe(0)

      // Standard trackpad burst (60 x 3 px = 180 px) + mouse wheel (1 x 100 px)
      await page.evaluate(() => {
        document.getElementById('hwp-after')!.scrollTop = 0
        document.getElementById('native-box')!.scrollTop = 0
        document.getElementById('word-zoom')!.scrollTop = 0
      })
      await wheelBurst('#hwp-after', 60, 3, 16)
      await wheelBurst('#native-box', 60, 3, 16)
      await wheelBurst('#word-zoom', 60, 3, 16)
      const afterTrackpad = await page.evaluate(() => ({
        hwp: document.getElementById('hwp-after')!.scrollTop,
        native: document.getElementById('native-box')!.scrollTop,
        wordZoom: document.getElementById('word-zoom')!.scrollTop,
      }))
      expect(afterTrackpad.hwp).toBe(180)
      expect(afterTrackpad.native).toBe(180)
      expect(afterTrackpad.wordZoom).toBe(180)

      // Mouse wheel 100 px stays 1:1
      await wheelBurst('#hwp-after', 1, 100, 0)
      expect(await page.evaluate(() => document.getElementById('hwp-after')!.scrollTop)).toBe(280)

      // Ctrl+wheel zoom still reaches rhwp-studio
      await page.evaluate(() => {
        document
          .getElementById('hwp-after')!
          .dispatchEvent(new WheelEvent('wheel', { deltaY: -10, ctrlKey: true, cancelable: true }))
      })
      expect((await page.evaluate(() => window.readHwpStats())).afterZoomHits).toBe(1)
    }, 30_000)

    it('forwards trackpad and mouse wheel through the HTML edit hit-layer and turns EPUB/PPT pages', async () => {
      // HTML hit-layer: sub-pixel (24 px) + trackpad (180 px) + mouse (100 px) = 304 px
      await wheelBurst('#html-hit', 60, 0.4, 4)
      expect(await page.evaluate(() => document.getElementById('html-scroller')!.scrollTop)).toBe(
        24,
      )
      await wheelBurst('#html-hit', 60, 3, 16)
      expect(await page.evaluate(() => document.getElementById('html-scroller')!.scrollTop)).toBe(
        204,
      )
      await wheelBurst('#html-hit', 1, 100, 0)
      expect(await page.evaluate(() => document.getElementById('html-scroller')!.scrollTop)).toBe(
        304,
      )

      // EPUB paged and PPT stage: one continuous 960 ms trackpad burst turns EXACTLY once
      // (sliding inertia cooldown prevents extra turns), then after a quiet pause a mouse
      // wheel notch turns the next page.
      await wheelBurst('#epub-stage', 60, 3, 16)
      await wheelBurst('#ppt-stage', 60, 3, 16)
      const afterTrackpad = await page.evaluate(() => window.readTurnCounts())
      expect(afterTrackpad.epub).toBe(1)
      expect(afterTrackpad.ppt).toBe(1)

      await page.waitForTimeout(320)
      await wheelBurst('#epub-stage', 1, 100, 0)
      await wheelBurst('#ppt-stage', 1, 100, 0)
      const afterMouse = await page.evaluate(() => window.readTurnCounts())
      expect(afterMouse.epub).toBe(2)
      expect(afterMouse.ppt).toBe(2)
    }, 30_000)

    it('scrolls Univer mobile grid on trackpad, mouse, and line-mode wheels even when FOCUSING_SHEET is false', async () => {
      await page.evaluate(() => {
        document.getElementById('dom-grid')!.style.display = 'none'
        document.getElementById('univer-host')!.style.display = 'block'
      })
      await page.evaluate(() => window.mountUniverFixed())
      // Explicitly simulate unfocused sheet (the failure mode in Univer's desktop listener)
      await page.evaluate(() => window.setUniverFocusSheet(false))

      const s0 = await page.evaluate(() => window.readUniverScroll())
      await wheelBurst('#univer-host', 60, 3, 16)
      const s1 = await page.evaluate(() => window.readUniverScroll())
      // Univer's SheetScrollManagerService loses ~1 px per row-boundary round-trip through
      // getOffsetRelativeToRowCol (~171 px for 180 px across 9 rows; 0 px before fix).
      expect(s1.y - s0.y).toBeGreaterThanOrEqual(165)
      expect(s1.y - s0.y).toBeLessThanOrEqual(180)

      await wheelBurst('#univer-host', 1, 100, 0)
      const s2 = await page.evaluate(() => window.readUniverScroll())
      expect(s2.y - s1.y).toBeCloseTo(100, 0)

      // Line-mode wheel (deltaMode = 1, deltaY = 3 -> 120 px)
      await page.evaluate(() => {
        const canvas = document.elementFromPoint(512, 384)!
        canvas.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true }),
        )
      })
      await page.waitForTimeout(60)
      const s3 = await page.evaluate(() => window.readUniverScroll())
      expect(s3.y - s2.y).toBeCloseTo(120, 0)
    }, 45_000)

    it('pans Mindmap 1:1 on trackpad and mouse wheel and normalizes line-mode wheel', async () => {
      await page.evaluate(() => {
        document.getElementById('univer-host')!.style.display = 'none'
        document.getElementById('mindmap-host')!.style.display = 'block'
        window.mountMindmapFixed()
      })
      await page.waitForTimeout(100)

      const m0 = await page.evaluate(() => window.readMindmapPos())
      await wheelBurst('#mindmap-host', 60, 3, 16)
      const m1 = await page.evaluate(() => window.readMindmapPos())
      expect(m0.y - m1.y).toBeCloseTo(180, 0)

      await wheelBurst('#mindmap-host', 1, 100, 0)
      const m2 = await page.evaluate(() => window.readMindmapPos())
      expect(m1.y - m2.y).toBeCloseTo(100, 0)

      await page.evaluate(() => {
        const container = document.querySelector('#mindmap-host .map-container')!
        container.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true }),
        )
      })
      await page.waitForTimeout(60)
      const m3 = await page.evaluate(() => window.readMindmapPos())
      expect(m2.y - m3.y).toBeCloseTo(120, 0)
    }, 30_000)
  },
)
