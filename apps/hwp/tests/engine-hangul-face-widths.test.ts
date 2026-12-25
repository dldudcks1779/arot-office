/**
 * vendor/rhwp-core patch 0095: Hangul takes the width of the font it is drawn in.
 *
 * The engine took every syllable of a font it has no widths for as one em wide. In a font
 * whose syllables are narrower a justified line came out too long, and the excess was taken
 * back from its digits and spaces: the 3 and the 0 of "30초" were drawn over each other
 * (reported 2026-12-20, 강원교육모두 Bold). This runs the real engine in node with the
 * canvas's answers made up; the widths are those of that font.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const FONT = 'Ieum No Such Font'
const HANGUL_EM = 0.8
const DIGIT_EM = 0.47
const SIZE_PT = 18
const SIZE_PX = (SIZE_PT * 96) / 72
/** Long enough for several justified lines, with numbers in all of them. */
const TEXT = '면이 익기 전 30초 전에 감으로 계란을 넣고 350원을 내고 20분 뒤에 저어주면 '
  .repeat(8)
  .trim()

interface Batch {
  revision: number
  requests: { key: string; cluster: string; font: string }[]
  hangulFaces?: { id: number; family: string; font: string; text: string }[]
  hangulPrepared?: boolean
}

interface Run {
  text: string
  x: number
  y: number
  charX: number[]
}

function open(text = TEXT) {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.insertText(0, 0, 0, text)
  const fontIds = Array.from({ length: 7 }, (_, lang) => doc.findOrCreateFontIdForLang(lang, FONT))
  doc.applyCharFormat(0, 0, 0, text.length, JSON.stringify({ fontIds, fontSize: SIZE_PT * 100 }))
  doc.applyParaFormat(0, 0, JSON.stringify({ alignment: 'justify' }))
  return doc
}

const collect = (doc: HwpDocument, fonts = 1) =>
  JSON.parse(doc.collectCanvasMetricRequests(1, fonts)) as Batch

/** Answers a batch as the studio does. `em` null: the PC does not have the font. */
function answer(doc: HwpDocument, batch: Batch, em: number | null, fonts = 1) {
  const faces = (batch.hangulFaces ?? []).map(({ id, text }) =>
    em === null ? { id } : { id, advances: [...text].map(() => em * 100) },
  )
  if (faces.length) doc.supplyCanvasHangulAdvances(1, fonts, batch.revision, JSON.stringify(faces))
  const replies = batch.requests.map(({ key, cluster, font }) => ({
    key,
    cluster,
    font,
    resolvedFont: font,
    measuredAdvancePx: DIGIT_EM * Number(/([\d.]+)px/.exec(font)![1]),
  }))
  doc.registerCanvasMetricReplies(1, fonts, batch.revision, JSON.stringify(replies))
  doc.selectCanvasMetrics(true)
}

const runs = (doc: HwpDocument) =>
  (JSON.parse(doc.getPageTextLayout(0)) as { runs: Run[] }).runs.filter((run) => run.text)

/** Every character's advance in em, the last line (not justified) left out. */
function advances(doc: HwpDocument) {
  const all = runs(doc)
  const last = Math.max(...all.map((run) => run.y))
  return all
    .filter((run) => run.y < last - 1)
    .flatMap((run) =>
      [...run.text].map((char, i) => ({ char, em: (run.charX[i + 1]! - run.charX[i]!) / SIZE_PX })),
    )
}

const smallest = (doc: HwpDocument, pattern: RegExp) =>
  Math.min(...advances(doc).flatMap(({ char, em }) => (pattern.test(char) ? [em] : [])))

const lines = (doc: HwpDocument) => new Set(runs(doc).map((run) => Math.round(run.y))).size

/** Stores the line breaks Hangul made with the real font, as the reported file had them. */
function savedWithTheRealFont() {
  const doc = open()
  answer(doc, collect(doc), HANGUL_EM)
  // an edit re-breaks the paragraph with the widths that are on
  doc.insertText(0, 0, 1, ' ')
  doc.deleteText(0, 0, 1, 1)
  return new HwpDocument(doc.exportHwp())
}

describe('Hangul in a font the engine has no widths for', () => {
  it('is asked for once a font, apart from the letters and digits', () => {
    const batch = collect(open())
    expect(batch.hangulFaces).toHaveLength(1)
    expect(batch.hangulFaces![0]!.family).toBe(FONT)
    expect(new Set(batch.hangulFaces![0]!.text)).toEqual(new Set(TEXT.replace(/[^가-힣]/g, '')))
    expect(batch.requests.every(({ cluster }) => !/[가-힣]/.test(cluster))).toBe(true)
  })

  it('no longer squeezes the digits of a justified line', () => {
    const before = savedWithTheRealFont()
    answer(before, collect(before), null)
    // the report: the syllables keep their em, and the digits give way to them
    expect(smallest(before, /\d/)).toBeLessThan(DIGIT_EM * 0.9)

    const after = savedWithTheRealFont()
    answer(after, collect(after), HANGUL_EM)
    expect(smallest(after, /\d/)).toBeGreaterThan(DIGIT_EM * 0.97)
    expect(smallest(after, /[가-힣]/)).toBeGreaterThan(HANGUL_EM * 0.97)
    expect(lines(after)).toBe(lines(before))
  })

  it('breaks lines by the real widths once the paragraph is edited', () => {
    const wide = open()
    const real = open()
    answer(wide, collect(wide), null)
    answer(real, collect(real), HANGUL_EM)
    for (const doc of [wide, real]) doc.insertText(0, 0, 1, '가')
    expect(lines(real)).toBeLessThan(lines(wide))
  })

  it('keeps the widths on, and asks again only when the fonts change', () => {
    const doc = open()
    answer(doc, collect(doc), HANGUL_EM)
    const again = collect(doc)
    expect(again.hangulFaces).toBeUndefined()
    expect(again.hangulPrepared).toBe(true)
    doc.insertText(0, 0, 1, '힣')
    expect(collect(doc).hangulFaces).toBeUndefined()
    expect(collect(doc, 2).hangulFaces).toHaveLength(1)
  })

  it('a missing font stays as it was, and is not asked for again', () => {
    const doc = open('가나다라')
    const portable = runs(doc).map((run) => run.charX)
    answer(doc, collect(doc), null)
    expect(runs(doc).map((run) => run.charX)).toEqual(portable)
    const again = collect(doc)
    expect(again.hangulFaces).toBeUndefined()
    expect(again.hangulPrepared).toBeUndefined()
  })

  it('a host that does not know the question still works', () => {
    const doc = open()
    const { revision, requests } = collect(doc)
    expect(() => answer(doc, { revision, requests }, HANGUL_EM)).not.toThrow()
    expect(doc.canvasMetricsActive()).toBe(true)
  })

  it('writes the same file with the widths on or off', () => {
    const plain = open()
    const measured = open()
    answer(measured, collect(measured), HANGUL_EM)
    expect(Buffer.from(measured.exportHwpx()).equals(Buffer.from(plain.exportHwpx()))).toBe(true)
    expect(Buffer.from(measured.exportHwp()).equals(Buffer.from(plain.exportHwp()))).toBe(true)
  })
})
