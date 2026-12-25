// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

/**
 * The AI composer stays fully on screen in the wide-screen dock and the phone sheet,
 * measured by Chromium's own layout (the jsdom tests cannot see clipping).
 * Set SHOTS_DIR to also save two screenshots there.
 */
// Real layout runs are slow when the whole suite shares the machine: allow more time.
describe.skipIf(!existsSync(chromium.executablePath()))(
  'AI panel composer layout',
  { timeout: 60_000 },
  () => {
    let browser: Browser
    let page: Page | undefined
    let css: string
    let js: string
    beforeAll(async () => {
      const bundle = await build({
        absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
        entryPoints: ['tests/fixtures/ai-panel-layout.tsx'],
        loader: { '.svg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
        external: ['genoffice-app://*'],
        write: false,
        outdir: 'out',
        bundle: true,
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        logLevel: 'silent',
        plugins: [
          {
            // as the app's own build does (config/tracks/ai.ts): Solar Free's proof of
            // work runs in Rust, not in PC's Node worker
            name: 'mobile-free-partner-pow',
            setup: (b) =>
              b.onResolve({ filter: /^\.\/pow$/ }, (args) =>
                /[\\/]free-partner[\\/]/.test(args.importer)
                  ? {
                      path: fileURLToPath(
                        new URL('../src/renderer/ai/net/freePartnerPow.ts', import.meta.url),
                      ),
                    }
                  : undefined,
              ),
          },
        ],
      })
      css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))!.text
      js = bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text
      browser = await chromium.launch()
    }, 120_000)
    afterEach(async () => {
      await page?.close()
      page = undefined
    }, 60_000)
    afterAll(async () => browser?.close(), 60_000)

    async function open(
      width: number,
      height: number,
      mode: 'dock' | 'sheet',
      crowded: boolean,
      keyboard = 0,
    ) {
      page = await browser.newPage({ viewport: { width, height } })
      await page.route('http://test.local/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html><body><div id="root"></div></body></html>',
        }),
      )
      await page.goto('http://test.local/')
      // no animation: the sheet's height transition would be caught half way
      await page.addStyleTag({
        content: css + '*{transition:none!important;animation:none!important}',
      })
      await page.addScriptTag({ content: js })
      await page.evaluate((kb) => {
        document.documentElement.style.setProperty('--m-kb', `${kb}px`)
      }, keyboard)
      await page.evaluate((opts) => (window as any).draw(opts), { mode, crowded })
      await page.locator('form.mobile-ai-composer').waitFor()
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      )
      return page
    }

    async function measure(p: Page, mode: 'dock' | 'sheet') {
      return p.evaluate((mode) => {
        const composer = document.querySelector('form.mobile-ai-composer') as HTMLElement
        const container = document.querySelector(
          mode === 'dock' ? 'aside.mobile-tablet-ai-dock' : 'section.mobile-sheet-surface',
        ) as HTMLElement
        const list = document.querySelector('.mobile-ai-messages') as HTMLElement
        const panel = document.querySelector('.mobile-ai-panel') as HTMLElement
        const c = composer.getBoundingClientRect()
        const box = container.getBoundingClientRect()
        const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)
        const kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m-kb'))
        return {
          composer: {
            top: c.top,
            bottom: c.bottom,
            left: c.left,
            right: c.right,
            height: c.height,
          },
          container: { top: box.top, bottom: box.bottom, left: box.left, right: box.right },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          kb,
          covered: !(hit && composer.contains(hit)),
          list: { scrollHeight: list.scrollHeight, clientHeight: list.clientHeight },
          panelScrolls: panel.scrollHeight > panel.clientHeight,
        }
      }, mode)
    }

    function expectVisible(m: Awaited<ReturnType<typeof measure>>) {
      const info = JSON.stringify(m)
      expect(m.composer.height, info).toBeGreaterThan(0)
      expect(m.composer.top, info).toBeGreaterThanOrEqual(0)
      expect(m.composer.left, info).toBeGreaterThanOrEqual(0)
      expect(m.composer.right, info).toBeLessThanOrEqual(m.viewport.width)
      expect(m.composer.bottom, info).toBeLessThanOrEqual(m.viewport.height - m.kb + 0.5)
      expect(m.composer.top, info).toBeGreaterThanOrEqual(m.container.top - 0.5)
      expect(m.composer.bottom, info).toBeLessThanOrEqual(m.container.bottom + 0.5)
      expect(m.composer.left, info).toBeGreaterThanOrEqual(m.container.left - 0.5)
      expect(m.composer.right, info).toBeLessThanOrEqual(m.container.right + 0.5)
      expect(m.covered, info).toBe(false)
    }

    it('builds a connected panel (the composer is enabled)', async () => {
      const p = await open(900, 700, 'dock', false)
      expect(await p.evaluate(() => (window as any).gateKind())).toBe('run')
      expect(await p.locator('.mobile-ai-composer-input').isEnabled()).toBe(true)
    })

    it('opens the connect prompt at its top when nothing is connected', async () => {
      const p = await open(412, 600, 'sheet', false)
      await p.evaluate(() =>
        (window as any).draw({ mode: 'sheet', crowded: false, unconnected: true }),
      )
      // closed and opened again, as the panel is each time
      await p.evaluate(() => (window as any).draw({ mode: 'dock', crowded: false }))
      await p.evaluate(() =>
        (window as any).draw({ mode: 'sheet', crowded: false, unconnected: true }),
      )
      const title = p.locator('[data-testid="ai-connect-prompt"] .ds-empty-title')
      await title.waitFor()
      const at = await p.evaluate(() => {
        const list = document.querySelector('.mobile-ai-messages') as HTMLElement
        const heading = list.querySelector('.ds-empty-title') as HTMLElement
        return {
          scrolls: list.scrollHeight > list.clientHeight,
          scrollTop: list.scrollTop,
          above: list.getBoundingClientRect().top - heading.getBoundingClientRect().top,
        }
      })
      expect(at.scrolls, 'a list shorter than the prompt').toBe(true)
      expect(at.scrollTop).toBe(0)
      expect(at.above).toBeLessThanOrEqual(0)
    })

    for (const { talk, keyboard } of [
      { talk: 'working', keyboard: 0 },
      { talk: 'done', keyboard: 0 },
      { talk: 'done', keyboard: 300 },
    ] as const) {
      it(`an answer (${talk}, keyboard ${keyboard}px) gets the panel's whole width and reads from its start`, async () => {
        const p = await open(360, 780, 'sheet', false, keyboard)
        await p.evaluate((o) => (window as any).draw({ mode: 'sheet', crowded: false, ...o }), {
          talk,
          folded: keyboard > 0,
        })
        await p.locator('.mobile-ai-assistant').first().waitFor()
        const at = await p.evaluate(() => {
          const box = (selector: string) =>
            (document.querySelector(selector) as HTMLElement).getBoundingClientRect()
          const list = document.querySelector('.mobile-ai-messages') as HTMLElement
          return {
            list: list.clientHeight,
            width: list.clientWidth,
            answer: box('.mobile-ai-assistant').width,
            question: box('.mobile-ai-user').top - list.getBoundingClientRect().top,
            overflow: list.scrollWidth - list.clientWidth,
          }
        })
        const shots = process.env.SHOTS_DIR
        if (shots) {
          mkdirSync(shots, { recursive: true })
          await p.screenshot({ path: join(shots, `ai-talk-${talk}-${keyboard}.png`) })
        }
        const info = JSON.stringify(at)
        expect(at.answer, info).toBeGreaterThan(at.width - 1)
        expect(at.overflow, info).toBeLessThanOrEqual(0)
        expect(at.question, info).toBeGreaterThanOrEqual(-1)
        // on a phone's medium sheet the answer had three lines; with the keyboard up, one
        expect(at.list, info).toBeGreaterThanOrEqual(keyboard === 0 ? 300 : 200)
        expectVisible(await measure(p, 'sheet'))
      })
    }

    const cases = [
      { mode: 'dock', width: 900, height: 700 },
      { mode: 'dock', width: 1200, height: 800 },
      { mode: 'sheet', width: 412, height: 867 },
      { mode: 'sheet', width: 412, height: 600 },
    ] as const
    for (const { mode, width, height } of cases) {
      for (const keyboard of [0, 300]) {
        for (const crowded of [false, true]) {
          it(`${mode} ${width}x${height}, keyboard ${keyboard}px, ${crowded ? 'crowded' : 'empty'}`, async () => {
            const p = await open(width, height, mode, crowded, keyboard)
            const m = await measure(p, mode)
            expectVisible(m)
            // the overflow goes into the message list (or the panel), never past the composer
            if (crowded)
              expect(m.list.scrollHeight, JSON.stringify(m)).toBeGreaterThan(m.list.clientHeight)
            const shots = process.env.SHOTS_DIR
            if (shots && keyboard === 0 && !crowded) {
              const name =
                mode === 'dock' && width === 900
                  ? 'ai-dock-900.png'
                  : mode === 'sheet' && height === 867
                    ? 'ai-sheet-412.png'
                    : null
              if (name) {
                mkdirSync(shots, { recursive: true })
                await p.screenshot({ path: join(shots, name) })
              }
            }
          })
        }
      }
    }

    // The message list keeps a usable height when notices crowd the panel: the panel itself
    // scrolls instead, and the composer stays pinned and fully visible. Keep in step with
    // --m-ai-messages-min-height in styles/m-ai.css.
    const MESSAGES_MIN_HEIGHT = 96
    for (const { mode, width, height } of cases) {
      for (const keyboard of [0, 300]) {
        it(`${mode} ${width}x${height}, keyboard ${keyboard}px: crowded message list keeps room`, async () => {
          const p = await open(width, height, mode, true, keyboard)
          const m = await measure(p, mode)
          expectVisible(m)
          expect(m.list.clientHeight, JSON.stringify(m)).toBeGreaterThanOrEqual(MESSAGES_MIN_HEIGHT)
        })
      }
    }
  },
)
