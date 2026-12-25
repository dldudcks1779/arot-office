import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import JSZip from 'jszip'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { findMatches, findMatchDetails, replaceFindMatches } from '../studio-plugin/find.mjs'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

function nestedCell(section: number, text: string, anchors: number[]) {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.splitParagraph(0, 0, 0)
  if (section === 1) {
    doc.splitSection(0, 1, 0)
    doc.splitParagraph(1, 0, 0)
  }
  doc.pasteHtml(section, 1, 0, '<table><tr><td>abc</td></tr></table>')
  const outer = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
  const table = JSON.parse(
    doc.createTableInCellByPath(section, 1, outer, 3, JSON.stringify({ rowCount: 1, colCount: 1 })),
  )
  const path = JSON.stringify(table.cellPath)
  doc.insertTextInCellByPath(section, 1, path, 0, text)
  for (const at of anchors) {
    doc.insertCharOverlapByPath(
      section,
      1,
      path,
      at,
      JSON.stringify({ text: '1', shape: 1, innerSize: 0, overlap: true }),
    )
  }
  return { doc, path }
}

function innerCellStops(doc: HwpDocument) {
  const lists: { listId: number; hostListId: number }[] = JSON.parse(doc.getCursorModel()).lists
  const cell = lists.find((entry) => entry.hostListId > 0)!
  return JSON.parse(doc.getCaretStops(cell.listId, 0))
}

describe.each([0, 1])('inline object guards in section %i', (section) => {
  const query = 'ABCDE'
  const text = '01234567ABCDEklmnop'

  it.each([
    { anchors: [3, 3, 9], blocked: true },
    { anchors: [8, 13], blocked: false },
    { anchors: [0, 1, 2, 3, 4], blocked: false },
    { anchors: [0, 1, 2, 3, 4, 10], blocked: true },
    { anchors: [8, 8, 8, 8, 8, 8], blocked: false },
  ])('checks only controls strictly inside a match ($anchors)', ({ anchors, blocked }) => {
    const { doc, path } = nestedCell(section, text, anchors)
    const loaded = new HwpDocument(doc.exportHwpx())
    doc.free()
    const before = innerCellStops(loaded)
    const found = findMatches(loaded, { query })
    expect(found.ok && found.matches.length).toBe(1)
    expect(found.ok && Boolean(found.matches[0]?.spansObject)).toBe(blocked)
    expect(replaceFindMatches(loaded, { query }, 'NEW')).toMatchObject({
      ok: true,
      replaced: blocked ? 0 : 1,
      skippedObjects: blocked ? 1 : 0,
    })
    const saved = new HwpDocument(loaded.exportHwpx())
    loaded.free()
    if (blocked) expect(innerCellStops(saved)).toEqual(before)
    const length = saved.getCellParagraphLengthByPath(section, 1, path)
    expect(saved.getTextInCellByPath(section, 1, path, 0, length)).toBe(
      blocked ? text : text.replace(query, 'NEW'),
    )
    for (let i = 0; i < anchors.length; i++) {
      expect(JSON.parse(saved.getComposeControlByPath(section, 1, path, i)).kind).toBe('overlap')
    }
    saved.free()
  })

  it('distinguishes tabs and supplementary characters from objects', () => {
    const needle = 'A\t𠮷BC'
    const { doc } = nestedCell(section, '𠮷\t' + needle + needle, [0, 2, 7, 9])
    const found = findMatches(doc, { query: needle })
    expect(found.ok && found.matches.map((m) => Boolean(m.spansObject))).toEqual([false, true])
    doc.free()
  })

  it('replaces text next to an emoji in a cell that also holds an object', () => {
    // the caret map gives an emoji two places since rhwp v0.9.3; it is still one letter
    const { doc, path } = nestedCell(section, '가 A😀B 나', [0])
    expect(replaceFindMatches(doc, { query: 'A😀B' }, '다')).toMatchObject({
      ok: true,
      replaced: 1,
    })
    const length = doc.getCellParagraphLengthByPath(section, 1, path)
    expect(doc.getTextInCellByPath(section, 1, path, 0, length)).toBe('가 다 나')
    doc.free()
  })
})

it('checks only displayed table rows and guards even a replacement made before display', () => {
  const { doc } = nestedCell(1, 'AXAXAX', [1, 5])
  const stops = vi.spyOn(doc, 'getCellCaretStopsByPath')
  const query = { query: 'AX' }
  const found = findMatches(doc, query, true)
  expect(found).toMatchObject({ ok: true, total: 3 })
  if (!found.ok) throw new Error('expected a valid search')
  expect(stops).not.toHaveBeenCalled()
  const cache = {}
  expect(findMatchDetails(doc, found.matches.slice(2), cache)[0].spansObject).toBe(true)
  expect(findMatchDetails(doc, found.matches.slice(1, 2), cache)[0].spansObject).toBeUndefined()
  expect(stops).toHaveBeenCalledTimes(1)
  expect(replaceFindMatches(doc, query, 'NEW', { targets: [found.matches[0]] })).toMatchObject({
    replaced: 0,
    skippedObjects: 1,
  })
  expect(stops).toHaveBeenCalledTimes(2)
  expect(replaceFindMatches(doc, query, 'NEW', { indices: [1] })).toMatchObject({
    replaced: 1,
    skippedObjects: 0,
  })
  doc.free()
})

it('reads one caret map for all matches in a long nested cell', () => {
  const { doc } = nestedCell(1, 'AX'.repeat(800), [55, 420, 999, 1401])
  const stops = vi.spyOn(doc, 'getCellCaretStopsByPath')
  const listLookup = vi.spyOn(doc, 'getCaretStops')
  const positions = vi.spyOn(doc, 'getCharIndexAtStreamPos')
  const found = findMatches(doc, { query: 'AX' })
  expect(found.ok && found.total).toBe(800)
  expect(found.ok && found.matches.filter((m) => m.spansObject).map((m) => m.offset)).toEqual([
    54, 998, 1400,
  ])
  expect(stops).toHaveBeenCalledTimes(1)
  expect(listLookup).not.toHaveBeenCalled()
  expect(positions).not.toHaveBeenCalled()
  doc.free()
})

it('accounts for extra field stops without treating a tab as an object', () => {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.splitParagraph(0, 0, 0)
  doc.pasteHtml(0, 1, 0, '<table><tr><td>x</td></tr></table>')
  const path = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
  doc.insertTextInCellByPath(0, 1, path, 0, 'A\tB and A\tB')
  doc.insertClickHereFieldInCell(0, 1, 0, 0, 0, 10, false, 'guide', '', 'field', true)
  const found = findMatches(doc, { query: 'A\tB' })
  expect(found.ok && found.matches.map((m) => Boolean(m.spansObject))).toEqual([false, true])
  doc.free()
})

it('refuses to replace an unverified nested match when the caret map is missing', () => {
  const { doc } = nestedCell(1, 'abcdef', [2])
  vi.spyOn(doc, 'getCellCaretStopsByPath').mockReturnValue(new Uint32Array())
  expect(replaceFindMatches(doc, { query: 'abcdef' }, 'changed')).toMatchObject({
    ok: true,
    replaced: 0,
    skippedObjects: 1,
  })
  doc.free()
})

it('reads the same stops by path and by list and guards matches on older engines', () => {
  const { doc, path } = nestedCell(1, 'AB\t𠮷CDEF', [0, 1, 4, 5])
  expect(Array.from(doc.getCellCaretStopsByPath(1, 1, path))).toEqual(innerCellStops(doc))
  const current = findMatches(doc, { query: 'CDEF' })
  Object.defineProperty(doc, 'getCellCaretStopsByPath', { value: undefined })
  const stops = vi.spyOn(doc, 'getCaretStops')
  expect(findMatches(doc, { query: 'CDEF' })).toEqual(current)
  expect(stops).toHaveBeenCalledTimes(1)
  stops.mockReturnValue('[]')
  expect(replaceFindMatches(doc, { query: 'CDEF' }, 'new')).toMatchObject({
    replaced: 0,
    skippedObjects: 1,
  })
  doc.free()
})

it('guards an unlisted inline control in a top-level cell of a later section', () => {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.splitParagraph(0, 0, 0)
  doc.splitSection(0, 1, 0)
  doc.splitParagraph(1, 0, 0)
  doc.pasteHtml(1, 1, 0, '<table><tr><td>ABCDEF</td></tr></table>')
  const path = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
  doc.insertCharOverlapByPath(
    1,
    1,
    path,
    3,
    JSON.stringify({ text: '1', shape: 1, innerSize: 0, overlap: true }),
  )
  const loaded = new HwpDocument(doc.exportHwpx())
  doc.free()
  expect(findMatches(loaded, { query: 'ABCDEF' })).toMatchObject({
    matches: [{ sec: 1, spansObject: true }],
  })
  expect(replaceFindMatches(loaded, { query: 'ABCDEF' }, 'NEW')).toMatchObject({
    replaced: 0,
    skippedObjects: 1,
  })
  expect(loaded.getTextInCellByPath(1, 1, path, 0, 6)).toBe('ABCDEF')
  loaded.free()
})

it('protects the outer cell when only the cursor model reports a nested table', async () => {
  const { doc } = nestedCell(0, 'inside', [])
  const zip = await JSZip.loadAsync(doc.exportHwpx())
  doc.free()
  const section = await zip.file('Contents/section0.xml')!.async('string')
  // The insertion API places a table in its own paragraph. A file can have
  // text on both sides of that same table within one paragraph.
  const start = section.indexOf('<hp:tbl ', section.indexOf('<hp:tbl ') + 1)
  const end = section.indexOf('</hp:tbl>', start) + '</hp:tbl>'.length
  expect(start).toBeGreaterThan(0)
  zip.file(
    'Contents/section0.xml',
    section.slice(0, start) +
      '<hp:t>ABC</hp:t>' +
      section.slice(start, end) +
      '<hp:t>DEF</hp:t>' +
      section.slice(end),
  )
  const loaded = new HwpDocument(await zip.generateAsync({ type: 'uint8array' }))
  const bodyOnly = JSON.parse(loaded.getControls()).filter((c: { list: number }) => c.list === 0)
  vi.spyOn(loaded, 'getControls').mockReturnValue(JSON.stringify(bodyOnly))
  expect(findMatches(loaded, { query: 'ABCDEF' })).toMatchObject({
    matches: [{ kind: 'table', spansObject: true }],
  })
  expect(replaceFindMatches(loaded, { query: 'ABCDEF' }, 'NEW')).toMatchObject({
    replaced: 0,
    skippedObjects: 1,
  })
  expect(findMatches(loaded, { query: 'inside' })).toMatchObject({ total: 1 })
  loaded.free()
})
