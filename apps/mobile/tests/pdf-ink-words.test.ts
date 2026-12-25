// The handwriting words of every screen language: a pen slot is not called by the name of one of
// its two pens (it would read "Ballpoint 1: Fountain pen"), and the help names buttons as they are
// written on them. Also the bar's windows, which scroll on a screen lower than they are.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { MOBILE_DICTS } from '../src/renderer/i18n'

describe('handwriting words', () => {
  it.each([...LANGS])('are told apart and match the help (%s)', (lang) => {
    const d = MOBILE_DICTS[lang]
    const slot = d.pdfInkPreset.replace('{n}', '').trim().toLowerCase()
    expect([d.pdfInkFountain.toLowerCase(), d.pdfInkBallpoint.toLowerCase()]).not.toContain(slot)
    const help = Object.entries(d)
      .filter(([key]) => key.startsWith('homeHelpInkBody'))
      .map(([, text]) => text)
      .join('\n')
    for (const name of [
      d.pdfInkPenMenu,
      d.pdfInkFountain,
      d.pdfInkBallpoint,
      d.pdfInkEraserFilterPen,
      d.pdfInkEraserFilterHighlighter,
      d.pdfInkFingerTap,
    ])
      expect(help).toContain(`[${name}]`)
  })
})

describe('the windows of the handwriting bar', () => {
  it('stay on the screen and scroll', () => {
    const css = readFileSync(
      resolve(__dirname, '../src/renderer/editors/pdf/features/ink/ink.css'),
      'utf8',
    )
    const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`)).split('\n}')[0]!
    const base = rule('.m-pdf-ink-window')
    expect(base).toMatch(/max-block-size: calc\(\s*100dvh/)
    expect(base).toContain('- 100%')
    expect(base).toContain('overflow-y: auto;')
    const top = rule(".m-pdf-ink-dock[data-layout='top'] .m-pdf-ink-window")
    expect(top).toMatch(/max-block-size: calc\(\s*100dvh/)
    expect(top).toContain('var(--m-safe-bottom)')
  })
})
