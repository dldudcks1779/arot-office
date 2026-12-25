// @vitest-environment node
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { IosKey } from './fixtures/ios-typing-chromium'

const IPAD =
  'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'

// Recorded on an iPhone (iOS 26.3): keydown, then deleteContentBackward and insertText.
const MOTHER: IosKey[] = [
  ['ㅇ', false, 'ㅇ'],
  ['ㅓ', true, '어'],
  ['ㅁ', true, '엄'],
  ['ㅓ', true, '어', '머'],
  ['ㄴ', true, '먼'],
  ['ㅣ', true, '머', '니'],
]
const HANGUL: IosKey[] = [
  ['ㅎ', false, 'ㅎ'],
  ['ㅏ', true, '하'],
  ['ㄴ', true, '한'],
  ['ㄱ', false, 'ㄱ'],
  ['ㅡ', true, '그'],
  ['ㄹ', true, '글'],
]
const chars = (text: string): IosKey[] => [...text].map((c) => [c, false, c] as const)

describe.skipIf(!existsSync(chromium.executablePath()))('Typing into a cell on iOS', () => {
  let browser: Browser
  let page: Page
  let row = -1

  async function open(userAgent?: string): Promise<Page> {
    const opened = await browser.newPage({
      viewport: { width: 820, height: 1180 },
      ...(userAgent ? { userAgent } : {}),
    })
    await opened.route('http://ios.local/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><style>html,body{margin:0}#grid{width:820px;height:900px}</style><div id="grid"></div>',
      }),
    )
    await opened.goto('http://ios.local/')
    await opened.addStyleTag({ content: css })
    await opened.addScriptTag({ content: js })
    await opened.evaluate(() => window.iosTyping.start())
    return opened
  }
  let js = ''
  let css = ''

  beforeAll(async () => {
    const bundle = await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['tests/fixtures/ios-typing-chromium.ts'],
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
    page = await open(IPAD)
  }, 120_000)
  afterAll(async () => {
    await browser?.close()
  }, 30_000)
  beforeEach(() => {
    row += 1
  })

  const select = (edit: boolean, value?: string | number) =>
    page.evaluate(([r, e, v]) => window.iosTyping.select(r, e, v), [row, edit, value] as const)
  const type = (keys: readonly IosKey[], options?: { gap?: number; reads?: boolean }) =>
    page.evaluate(([k, o]) => window.iosTyping.type(k, o), [keys, options] as const)
  const press = (key: string, code: number) =>
    page.evaluate(([k, c]) => window.iosTyping.press(k, c), [key, code] as const)
  const bar = (text: string, back: number) =>
    page.evaluate(([t, b]) => window.iosTyping.bar(t, b), [text, back] as const)
  const editorText = () => page.evaluate(() => window.iosTyping.editorText())
  const inputText = () => page.evaluate(() => window.iosTyping.inputText())
  const confirmed = () =>
    page.evaluate(async (r) => {
      await window.iosTyping.confirm()
      return window.iosTyping.value(r)
    }, row)

  it.each([
    ['in the open editor', true, {}],
    [
      'in the open editor, by a keyboard that reads the text before the caret',
      true,
      { reads: true },
    ],
    ['in the open editor, with no time between the keys', true, { gap: 0 }],
    ['over a selected cell', false, {}],
    ['over a selected cell, by a keyboard that reads', false, { reads: true }],
  ])('writes 어머니 and 한글 %s', async (_name, edit, options) => {
    await select(edit)
    await type([...MOTHER, [' ', false, ' '], ...HANGUL], options)
    expect(await editorText()).toBe('어머니 한글')
    expect(await confirmed()).toBe('어머니 한글')
    expect(await inputText()).toBe('')
  })

  it('writes over a selected cell that holds a number', async () => {
    await select(false, 1234)
    await type(MOTHER, { reads: true })
    expect(await confirmed()).toBe('어머니')
  })

  it('goes on after the text an opened cell holds', async () => {
    await select(true, '우리 ')
    await type(MOTHER)
    expect(await confirmed()).toBe('우리 어머니')
  })

  it('takes back a letter inside a syllable, a syllable, and older text', async () => {
    await select(true, '가나')
    await type(MOTHER)
    await press('Backspace', 8)
    expect(await editorText()).toBe('가나어머')
    await type(HANGUL.slice(0, 3))
    expect(await editorText()).toBe('가나어머한')
    for (let i = 0; i < 4; i += 1) await press('Backspace', 8)
    expect(await editorText()).toBe('가')
    await type(MOTHER)
    expect(await confirmed()).toBe('가어머니')
  })

  it.each([
    ['an opened cell', true],
    ['a cell that is typed over', false],
  ])('goes on inside the brackets the keyboard bar typed into %s', async (_name, edit) => {
    await select(edit)
    await type(MOTHER)
    await bar('()', 1)
    await page.waitForTimeout(80)
    await type(HANGUL)
    expect(await confirmed()).toBe('어머니(한글)')
  })

  it('writes a formula with the keyboard bar, digits and a Korean text in it', async () => {
    await select(true)
    await bar('=', 0)
    await page.waitForTimeout(80)
    await type([...chars('"'), ...MOTHER, ...chars('"&1+2')])
    expect(await editorText()).toBe('="어머니"&1+2')
    // closed, so that the next cell is not picked for the formula
    await page.evaluate(() => window.iosTyping.confirm())
  })

  it('writes English, digits and an emoji as before', async () => {
    await select(true)
    await type(chars('Ab 12'))
    await type([
      ['😀', false, '😀'],
      ['😁', false, '😁'],
    ])
    expect(await confirmed()).toBe('Ab 12😀😁')
    row += 1
    await select(false)
    await type(chars('42'))
    expect(await confirmed()).toBe(42)
  })

  it('leaves composition events, and every other system, to Univer', async () => {
    const compose = async (on: Page) => {
      const cdp = await on.context().newCDPSession(on)
      const steps = [['ㅇ'], ['어'], ['엄'], ['어', '!'], ['머'], ['먼'], ['머', '!'], ['니', '!']]
      for (const [text, commit] of steps as [string, string?][]) {
        if (commit) await cdp.send('Input.insertText', { text })
        else {
          await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
        }
        await on.waitForTimeout(40)
      }
    }
    await select(true)
    await compose(page)
    expect(await confirmed()).toBe('어머니')

    const android = await open()
    await android.evaluate(() => window.iosTyping.select(0, true))
    await compose(android)
    expect(
      await android.evaluate(async () => {
        await window.iosTyping.confirm()
        return window.iosTyping.value(0)
      }),
    ).toBe('어머니')
    await android.close()
  }, 30_000)
})
