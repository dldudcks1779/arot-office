/**
 * A press on a table in a header or footer, with the engine the app ships
 * (studio-plugin/header-footer-cells.mjs). The engine's own answer names the table by its place
 * in the header as if that were the body: typing failed there and the studio locked the document.
 *
 * Fixture: `header-footer-paper-tables.hwpx`, one page with a 1×1 table in front of the text in
 * the header (top left) and in the footer (bottom right), and three short body lines.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  bodyOrHeaderFooterHit,
  leadsThroughHeaderFooter,
  linksForDeletion,
  pressesHeaderFooterCell,
} from '../studio-plugin/header-footer-cells.mjs'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const open = (name: string) =>
  new HwpDocument(new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url))))

const TABLES = 'header-footer-paper-tables.hwpx'
const HEADER = { x: 200, y: 12 }
const FOOTER = { x: 450, y: 918 }
const EMPTY_PAPER = { x: 396, y: 561 }
const BODY = { x: 200, y: 130 }

type At = { x: number; y: number }
const engineHit = (doc: HwpDocument, { x, y }: At) => JSON.parse(doc.hitTest(0, x, y))
const press = (doc: HwpDocument, at: At) =>
  bodyOrHeaderFooterHit(doc, 0, at.x, at.y, engineHit(doc, at))
const controls = (hit: { cellPath: { controlIndex: number }[] }) =>
  hit.cellPath.map((step) => step.controlIndex)

/** The part of the studio's bridge the module calls. */
const bridge = (doc: HwpDocument) => ({
  getHeaderFooterList: (sec: number, isHeader: boolean, applyTo: number) =>
    JSON.parse(doc.getHeaderFooterList(sec, isHeader, applyTo)),
  getHeaderFooter: (sec: number, isHeader: boolean, applyTo: number) =>
    doc.getHeaderFooter(sec, isHeader, applyTo),
  hitTestInHeaderFooterTarget: (...args: [number, number, boolean, number, number, number]) =>
    JSON.parse(doc.hitTestInHeaderFooterTarget(...args)),
})

/** Every file part but the previews, which the engine does not write here. */
async function parts(bytes: Uint8Array) {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(bytes)
  const out: Record<string, string> = {}
  for (const name of Object.keys(zip.files)) out[name] = await zip.file(name)!.async('string')
  return out
}

describe('a press on a table in a header or footer', () => {
  it('gets an address the engine can write to, and the text is in the saved file', async () => {
    for (const [at, control, text] of [
      [HEADER, 2, 'HEADER C'],
      [FOOTER, 3, 'FOOTER C'],
    ] as const) {
      const doc = open(TABLES)
      // the engine answers for the body alone: without the module the caret goes to a body line
      expect(engineHit(doc, at).cellPath).toBeUndefined()

      const hit = press(doc, at)
      expect(controls(hit)).toEqual([control, 0])
      expect(hit.controlIndex).toBe(control)
      const before = await parts(doc.exportHwpx())
      const path = JSON.stringify(hit.cellPath)
      doc.insertTextInCellByPath(0, hit.parentParaIndex, path, text.length, 'ab')

      const saved = doc.exportHwpx()
      const after = await parts(saved)
      const changed = Object.keys(after).filter((name) => after[name] !== before[name])
      expect(changed.filter((name) => !name.startsWith('Preview/'))).toEqual([
        'Contents/section0.xml',
      ])
      const reopened = new HwpDocument(saved)
      expect(reopened.getTextInCellByPath(0, hit.parentParaIndex, path, 0, 20)).toBe(`${text}ab`)
      expect(reopened.getTextRange(0, 0, 0, 40)).toBe('Body line one of probe C.')
    }
  })

  it('is not taken for a body table with the same numbers', () => {
    // the letters used to go into that body table without a word
    const doc = open(TABLES)
    doc.splitParagraphInHeaderFooter(0, false, 0, 0, 0)
    doc.splitParagraph(0, 0, 25)
    const made = JSON.parse(doc.createTable(0, 1, 0, 1, 1))
    // the footer's own number for its table is the body table's too
    expect([made.paraIdx, made.controlIdx]).toEqual([1, 0])
    const hit = press(doc, FOOTER)
    expect(controls(hit)).toEqual([3, 0])
    const path = JSON.stringify(hit.cellPath)
    expect(doc.getTextInCellByPath(0, hit.parentParaIndex, path, 0, 20)).toBe('FOOTER C')
  })

  it('goes to the last body line from empty paper, not into the footer table', () => {
    const doc = open(TABLES)
    const hit = press(doc, EMPTY_PAPER)
    expect(hit.cellPath).toBeUndefined()
    expect(hit.paragraphIndex).toBe(2)
    expect(hit.charOffset).toBe('Body line three.'.length)
  })

  it('leaves a press in the body, and in a body table, as the engine answered it', () => {
    const doc = open(TABLES)
    expect(press(doc, BODY)).toEqual(engineHit(doc, BODY))
    const made = JSON.parse(doc.createTable(0, 2, 0, 2, 2))
    const cell = JSON.parse(doc.getCursorRectInCell(0, made.paraIdx, made.controlIdx, 3, 0, 0))
    const at = { x: cell.x + 4, y: cell.y + 4 }
    expect(engineHit(doc, at)).toMatchObject({ parentParaIndex: made.paraIdx, cellIndex: 3 })
    expect(press(doc, at)).toEqual(engineHit(doc, at))
  })

  it('never hands out a header text box as a place in the body', () => {
    const doc = open('header-footer-paper-shapes.hwpx')
    const page = JSON.parse(doc.getPageInfo(0))
    for (let y = 4; y < page.height; y += 40) {
      for (let x = 20; x < page.width; x += 120) {
        let hit
        try {
          hit = press(doc, { x, y })
        } catch {
          continue // no text here: the caret stays
        }
        if (!hit.cellPath) continue
        const path = JSON.stringify(hit.cellPath)
        expect(() =>
          doc.insertTextInCellByPath(0, hit.parentParaIndex, path, hit.charOffset, ''),
        ).not.toThrow()
      }
    }
  })

  it('leaves the body to the body where a header table is drawn over the whole page', () => {
    // a frame around the page kept in the header: its cell is under every press
    const doc = open(TABLES)
    const cell = { controlIndex: 2, cellIndex: 0, cellParaIndex: 0 }
    const { height } = JSON.parse(doc.getPageInfo(0))
    const framed = {
      hitTestHeaderFooter: () =>
        JSON.stringify({ hit: true, isHeader: true, sectionIndex: 0, applyTo: 0 }),
      hitTestInHeaderFooterTarget: () =>
        JSON.stringify({
          hit: true,
          sectionIndex: 0,
          paraIndex: 0,
          charOffset: 0,
          parentParaIndex: 0,
          cellPath: [cell, { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }],
          cursorRect: { pageIndex: 0, x: 40, y: 20, height: 12 },
        }),
    } as unknown as HwpDocument
    for (const at of [BODY, EMPTY_PAPER, { x: 200, y: height - 40 }]) {
      const hit = engineHit(doc, at)
      expect(bodyOrHeaderFooterHit(framed, 0, at.x, at.y, hit)).toBe(hit)
    }
    const inHeader = bodyOrHeaderFooterHit(framed, 0, 60, 24, engineHit(doc, { x: 60, y: 24 }))
    expect(controls(inHeader)).toEqual([2, 0])
  })

  it('changes nothing in a document that is only pressed', () => {
    const untouched = open(TABLES).exportHwpx()
    const doc = open(TABLES)
    for (const at of [HEADER, FOOTER, EMPTY_PAPER, BODY]) press(doc, at)
    expect(Buffer.from(doc.exportHwpx()).equals(Buffer.from(untouched))).toBe(true)
  })

  it('is told from a press beside the table while the header is edited', () => {
    const doc = open(TABLES)
    const target = JSON.parse(doc.hitTestHeaderFooter(0, FOOTER.x, FOOTER.y))
    expect(target).toMatchObject({ hit: true, isHeader: false })
    const wasm = bridge(doc)
    expect(pressesHeaderFooterCell(wasm, 0, FOOTER.x, FOOTER.y, target)).toBe(true)
    expect(pressesHeaderFooterCell(wasm, 0, 120, 960, target)).toBe(false)
    expect(pressesHeaderFooterCell(wasm, 0, 396, 561, { hit: false })).toBe(false)
  })
})

describe('an address through a header or footer', () => {
  const step = (controlIndex: number) => ({ controlIndex, cellIndex: 0, cellParaIndex: 0 })

  it('is told by its first control, not by its depth', () => {
    const wasm = bridge(open(TABLES))
    const at = (ppi: number, ...path: number[]) => ({ sec: 0, ppi, cellPath: path.map(step) })
    expect(leadsThroughHeaderFooter(wasm, at(0, 2, 0))).toBe(true)
    expect(leadsThroughHeaderFooter(wasm, at(0, 3, 0))).toBe(true)
    // a table inside a body table, and a paragraph that holds no header
    expect(leadsThroughHeaderFooter(wasm, at(0, 0, 0))).toBe(false)
    expect(leadsThroughHeaderFooter(wasm, at(1, 2, 0))).toBe(false)
    expect(leadsThroughHeaderFooter(wasm, at(0, 0))).toBe(false)
    expect(leadsThroughHeaderFooter({}, at(0, 2, 0))).toBe(false)
  })

  it('lets Backspace through, and asks for the whole paragraph where a field is touched', () => {
    const doc = open(TABLES)
    const getHyperlinkContext = vi.fn((target: unknown) =>
      JSON.parse(doc.getHyperlinkContext(JSON.stringify(target))),
    )
    let field: object = { inField: false }
    const wasm = { ...bridge(doc), getHyperlinkContext, getFieldInfoAt: () => field }
    const position = {
      sectionIndex: 0,
      parentParaIndex: 0,
      charOffset: 7,
      cellPath: [step(3), step(0)],
    }
    const target = {
      section: 0,
      para: 0,
      cellPath: [
        [3, 0, 0],
        [0, 0, 0],
      ],
    }
    // the engine's link reader refuses the address
    expect(() => getHyperlinkContext(target)).toThrow()
    expect(linksForDeletion(wasm, target, position, 1).links).toEqual([])
    field = { inField: true, startCharIdx: 5, endCharIdx: 8 }
    expect(linksForDeletion(wasm, target, position, 1).links).toContainEqual({ start: 5, end: 8 })

    // a body paragraph still has its links read by the engine
    getHyperlinkContext.mockClear()
    const body = { section: 0, para: 1, cellPath: [] }
    linksForDeletion(wasm, body, { sectionIndex: 0, paragraphIndex: 1, charOffset: 0 }, 1)
    expect(getHyperlinkContext).toHaveBeenCalledWith(body)
  })
})
