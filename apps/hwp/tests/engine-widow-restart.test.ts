import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const step = 2200
const charsPerLine = 43
const lastLine = 14 * charsPerLine
const savedLastLine = lastLine - 5
const savedPageStart = savedLastLine - charsPerLine
const citation = '2028: '
const shiftedBody =
  '나'.repeat(savedPageStart - 1) +
  ' ' +
  citation +
  '다'.repeat(charsPerLine - citation.length - 1) +
  ' ' +
  '라'.repeat(28)
type Variant =
  | 'plain'
  | 'converted'
  | 'keepLines'
  | 'forced'
  | 'shifted'
  | 'overflow'
  | 'single'
  | 'continuous'
  | 'stale'
  | 'changedGrid'
  | 'noRestart'

/**
 * A 12-line lead normally leaves room for 14 of 15 lines. The default writer
 * sent two lines to the next page and started the paragraph slightly above
 * the current flow, so the exact-anchor rule cannot decide where to split it.
 */
async function fixture(protect: boolean, variant: Variant = 'plain') {
  const blank = HwpDocument.createEmpty()
  blank.createBlankDocument()
  const paragraphs = [
    '가'.repeat(12 * charsPerLine - 12),
    '나'.repeat(15 * charsPerLine - 14),
    '다'.repeat(4 * charsPerLine - 10),
  ]
  for (const [index, text] of paragraphs.entries()) {
    if (index) blank.splitParagraph(0, index - 1, blank.getParagraphLength(0, index - 1))
    blank.insertText(0, index, 0, text)
  }
  const zip = await JSZip.loadAsync(blank.exportHwpx())
  blank.free()
  // A blank HWP exported as HWPX retains HWP5 layout rules unless this marker is removed.
  if (variant !== 'converted') zip.remove('META-INF/rhwp-hwp5-origin')
  const header = await zip.file('Contents/header.xml')!.async('string')
  const spacing = variant === 'changedGrid' ? 160 : 220
  zip.file(
    'Contents/header.xml',
    header
      .replaceAll('widowOrphan="0"', `widowOrphan="${Number(protect)}"`)
      .replaceAll('keepLines="0"', `keepLines="${Number(variant === 'keepLines')}"`)
      .replaceAll('type="PERCENT" value="160"', `type="PERCENT" value="${spacing}"`),
  )
  let section = await zip.file('Contents/section0.xml')!.async('string')
  if (variant === 'shifted' || variant === 'overflow') {
    // Simulate a writer whose font metrics put the last two lines slightly earlier.
    section = section
      .replace(paragraphs[1]!, shiftedBody + (variant === 'overflow' ? '라'.repeat(60) : ''))
      .replace(`textpos="${lastLine - charsPerLine}"`, `textpos="${savedPageStart}"`)
      .replace(`textpos="${lastLine}"`, `textpos="${savedLastLine}"`)
  }
  const fitsOnePage = variant === 'continuous' || variant === 'stale'
  const height = (fitsOnePage ? 72000 : 56500) + 5668 + 3 * 4252
  let line = 0
  zip.file(
    'Contents/section0.xml',
    section
      .replace('height="84186"', `height="${height}"`)
      .replace(/<hp:lineseg [^>]+\/>/g, (row) => {
        let vpos = (line % 25) * step - (line >= 12 && line < 25 ? 1300 : 0)
        if (variant === 'single' || variant === 'stale' || variant === 'changedGrid')
          vpos = (line % 26) * step
        if (variant === 'continuous' || variant === 'noRestart') vpos = line * step
        if (variant === 'forced' && line === 26) {
          row = row.replace(/flags="(\d+)"/, (_, flags) => `flags="${Number(flags) | 1}"`)
        }
        line++
        return row
          .replace(/vertpos="\d+"/, `vertpos="${vpos}"`)
          .replace('spacing="600"', 'spacing="1200"')
      }),
  )
  expect(line).toBe(31)
  return new HwpDocument(await zip.generateAsync({ type: 'uint8array' }))
}

function secondPageStart(doc: HwpDocument) {
  expect(doc.pageCount()).toBe(2)
  return JSON.parse(doc.getPageCaretStarts())[1]
}

function positions(doc: HwpDocument, para: number): number[] {
  return JSON.parse(doc.getParagraphLineSegs(0, para)).map((row: { vpos: number }) => row.vpos)
}

function lineStarts(doc: HwpDocument): number[] {
  return JSON.parse(doc.getParagraphLineSegs(0, 1)).map(
    (row: { textStart: number }) => row.textStart,
  )
}

function pageText(doc: HwpDocument, page: number): string {
  const runs: { text: string }[] = JSON.parse(doc.getPageTextLayout(page)).runs
  return runs.map((run) => run.text).join('')
}

async function savedPositions(bytes: Uint8Array): Promise<number[]> {
  const zip = await JSZip.loadAsync(bytes)
  const section = await zip.file('Contents/section0.xml')!.async('string')
  return Array.from(section.matchAll(/<hp:lineseg [^>]*vertpos="(\d+)"/g), (m) => Number(m[1]))
}

describe('HWPX body paragraph with widowOrphan turned off', () => {
  it('keeps a one-line continuation at the page origin through edit, export and reopen', async () => {
    const doc = await fixture(false, 'single')
    expect(secondPageStart(doc)).toMatchObject({ para: 1, pos: lastLine })
    expect(positions(doc, 1).slice(-2)).toEqual([25 * step, 0])
    expect(positions(doc, 2)[0]).toBe(step)
    doc.replaceText(0, 1, lastLine, 1, '달')
    const bytes = doc.exportHwpx()
    const saved = await savedPositions(bytes)
    expect(saved.slice(25, 28)).toEqual([25 * step, 0, step])
    const reopened = new HwpDocument(bytes)
    for (const state of [doc, reopened]) {
      expect(secondPageStart(state)).toMatchObject({ para: 1, pos: lastLine })
      expect(pageText(state, 1)).toMatch(/^달/)
      expect(positions(state, 1).slice(-2)).toEqual([25 * step, 0])
      expect(positions(state, 2)[0]).toBe(step)
      state.free()
    }
  })

  it.each(['continuous', 'stale'] as const)(
    'uses a continuous grid when all lines fit even with %s stored positions',
    async (variant) => {
      const doc = await fixture(false, variant)
      expect(positions(doc, 1).at(-1)).toBe(variant === 'stale' ? 0 : 26 * step)
      doc.replaceText(0, 1, lastLine, 1, '달')
      const reopened = new HwpDocument(doc.exportHwpx())
      for (const state of [doc, reopened]) {
        expect(state.pageCount()).toBe(1)
        expect(positions(state, 1).slice(-2)).toEqual([25 * step, 26 * step])
        expect(positions(state, 2)[0]).toBe(27 * step)
        state.free()
      }
    },
  )

  it('moves the following paragraph down when a one-line continuation grows to three lines', async () => {
    const doc = await fixture(false, 'single')
    const rows = lineStarts(doc).length
    const replacement = '달'.repeat(100)
    doc.replaceText(0, 1, lastLine, 1, replacement)
    const bytes = doc.exportHwpx()
    const saved = await savedPositions(bytes)
    expect(saved.slice(26, 30)).toEqual([0, step, 2 * step, 3 * step])
    const reopened = new HwpDocument(bytes)
    for (const state of [doc, reopened]) {
      expect(lineStarts(state).length).toBeGreaterThan(rows)
      expect(positions(state, 2)[0]).toBeGreaterThan(step)
      expect(state.getTextRange(0, 1, lastLine, replacement.length)).toBe(replacement)
      expect(secondPageStart(state)).toMatchObject({ para: 1, pos: lastLine })
      expect(positions(state, 1).slice(-3)).toEqual([0, step, 2 * step])
      expect(positions(state, 2)[0]).toBe(3 * step)
      state.free()
    }
  })

  it('updates an already saved continuation when editing on page two and shrinking back to one line', async () => {
    const doc = await fixture(false, 'single')
    doc.replaceText(0, 1, lastLine, 1, '달'.repeat(100))
    const expanded = new HwpDocument(doc.exportHwpx())
    doc.free()
    expanded.replaceText(0, 1, lastLine + 80, 1, '별')
    const edited = new HwpDocument(expanded.exportHwpx())
    for (const state of [expanded, edited]) {
      expect(state.getTextRange(0, 1, lastLine + 80, 1)).toBe('별')
      expect(positions(state, 1).slice(-3)).toEqual([0, step, 2 * step])
      expect(positions(state, 2)[0]).toBe(3 * step)
    }
    expanded.free()
    edited.replaceText(0, 1, lastLine, 100, '봄')
    const shrunk = new HwpDocument(edited.exportHwpx())
    const beforeDelete = shrunk.getParagraphLength(0, 1)
    expect(positions(shrunk, 2)[0]).toBe(step)
    shrunk.replaceText(0, 1, lastLine + 1, 1, '')
    const deleted = new HwpDocument(shrunk.exportHwpx())
    for (const state of [edited, shrunk, deleted]) {
      expect(state.getParagraphLength(0, 1)).toBe(
        state === edited ? beforeDelete : beforeDelete - 1,
      )
      expect(secondPageStart(state)).toMatchObject({ para: 1, pos: lastLine })
      expect(pageText(state, 1)).toMatch(/^봄/)
      expect(positions(state, 1).slice(-2)).toEqual([25 * step, 0])
      expect(positions(state, 2)[0]).toBe(step)
      state.free()
    }
  })

  it('lets a replacement flow onto a third page if a single continuation cannot contain it', async () => {
    const doc = await fixture(false, 'single')
    const ordinary = await fixture(false, 'noRestart')
    const replacement = '달'.repeat(1300)
    doc.replaceText(0, 1, lastLine, 1, replacement)
    ordinary.replaceText(0, 1, lastLine, 1, replacement)
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      expect(state.pageCount()).toBe(3)
      expect(pageText(state, 2)).toContain('달')
      expect(state.getTextRange(0, 1, lastLine, replacement.length)).toBe(replacement)
      expect(positions(state, 1)).toEqual(positions(ordinary, 1))
      expect(positions(state, 2)).toEqual(positions(ordinary, 2))
      state.free()
    }
    ordinary.free()
  })

  it('discards the saved page origin if the current line spacing no longer matches', async () => {
    const doc = await fixture(false, 'changedGrid')
    expect(positions(doc, 1).at(-1)).toBe(0)
    doc.replaceText(0, 1, lastLine, 1, '달')
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      const tail = positions(state, 1).slice(-2)
      expect(tail[1]! - tail[0]!).toBe(1600)
      expect(positions(state, 2)[0]).toBe(tail[1]! + 1600)
      expect(pageText(state, 0)).toContain('달')
      state.free()
    }
  })
})

describe('HWPX body paragraph with a stored two-line continuation', () => {
  it('keeps the preceding citation on its saved page when replacing the first character of the last line', async () => {
    const doc = await fixture(true, 'shifted')
    const starts = lineStarts(doc)
    expect(starts.slice(-2)).toEqual([savedPageStart, savedLastLine])
    expect(pageText(doc, 1)).toContain(citation)
    doc.replaceText(0, 1, savedLastLine, 1, '마')
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      expect(state.getTextRange(0, 1, savedLastLine, 1)).toBe('마')
      expect(lineStarts(state)).toEqual(starts)
      expect(secondPageStart(state)).toMatchObject({ para: 1, pos: savedPageStart })
      expect(pageText(state, 0)).not.toContain(citation)
      expect(pageText(state, 1)).toContain(citation)
      state.free()
    }
  })

  it('wraps a longer replacement that no longer fits on the last line', async () => {
    const doc = await fixture(true, 'shifted')
    const originalLines = lineStarts(doc).length
    const replacement = '마'.repeat(100)
    const expected =
      shiftedBody.slice(0, savedLastLine) + replacement + shiftedBody.slice(savedLastLine + 1)
    doc.replaceText(0, 1, savedLastLine, 1, replacement)
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      expect(lineStarts(state).length).toBeGreaterThan(originalLines)
      expect(state.getTextRange(0, 1, 0, state.getParagraphLength(0, 1))).toBe(expected)
      state.free()
    }
  })

  it('reflows even an equal-length replacement if the stored last line cannot fit', async () => {
    const doc = await fixture(true, 'overflow')
    const before = lineStarts(doc)
    expect(before.at(-1)).toBe(savedLastLine)
    doc.replaceText(0, 1, savedLastLine, 1, '마')
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      expect(lineStarts(state).length).toBeGreaterThan(before.length)
      expect(state.getTextRange(0, 1, savedLastLine, 88)).toBe('마' + '라'.repeat(87))
      state.free()
    }
  })

  it.each([false, true])(
    'starts the second page at the right line for widowOrphan=%s',
    async (protect) => {
      const doc = await fixture(protect)
      expect(positions(doc, 1).slice(-2)).toEqual([0, step])
      expect(secondPageStart(doc)).toMatchObject({
        para: 1,
        pos: protect ? lastLine - charsPerLine : lastLine,
      })
      doc.free()
    },
  )

  it.each(['converted', 'keepLines', 'forced'] as const)(
    'keeps the existing break policy for %s paragraphs',
    async (variant) => {
      const doc = await fixture(true, variant)
      expect(secondPageStart(doc)).toMatchObject({ para: 1, pos: lastLine })
      doc.replaceText(0, 1, lastLine, 1, '라')
      const reopened = new HwpDocument(doc.exportHwpx())
      for (const state of [doc, reopened]) {
        expect(secondPageStart(state)).toMatchObject({ para: 1, pos: lastLine })
        state.free()
      }
    },
  )

  it('preserves the page origin and the following paragraph on edit and reopen', async () => {
    const doc = await fixture(true)
    expect(positions(doc, 2)[0]).toBe(2 * step)
    doc.replaceText(0, 1, lastLine, 1, '라')
    const reopened = new HwpDocument(doc.exportHwpx())
    for (const state of [doc, reopened]) {
      expect(state.getTextRange(0, 1, lastLine, 1)).toBe('라')
      expect(positions(state, 1).slice(-2)).toEqual([0, step])
      expect(positions(state, 2)[0]).toBe(2 * step)
      expect(secondPageStart(state)).toMatchObject({ para: 1, pos: lastLine - charsPerLine })
      state.free()
    }
  })
})
