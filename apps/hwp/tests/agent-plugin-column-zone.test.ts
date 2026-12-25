/**
 * Columns from a paragraph on (Hangul's 다단 설정 나누기): the head of a quiz stays one
 * column wide and the questions run in two under it. Built the way the AI builds a sheet
 * (text, head table, columns, look, answer box, answer page) in an opened HWP file whose
 * changes the editor lays out in one go, and checked against a save and a reopen.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { agentPlugin, type AgentPluginHost } from '../studio-plugin/agent-plugin.mjs'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

function open() {
  const blank = HwpDocument.createEmpty()
  blank.createBlankDocument()
  // as the editor has it: a file opened from disk, changes laid out once per call
  const doc = new HwpDocument(blank.exportHwp())
  const host = {
    read: (fn: (d: never) => unknown) => fn(doc as never),
    transaction: (_label: string, fn: (tx: never) => unknown) => {
      let deferred = false
      const result = fn({
        doc: () => doc,
        deferPagination: () => {
          if (deferred) return
          deferred = true
          doc.beginDeferredPagination()
        },
      } as never)
      if (deferred) doc.flushDeferredPagination()
      return result
    },
    events: { on: () => 0 },
    automation: { registerCommand: () => {}, execute: () => ({ ok: false }) },
  } as unknown as AgentPluginHost
  return { plugin: agentPlugin.activate(host), doc: () => doc }
}

/** Page, and left or right column, of the first line of each body paragraph. */
function places(doc: HwpDocument): string[] {
  const middle = 297.6 // half the width of an A4 page, in px
  return Array.from({ length: doc.getParagraphCount(0) }, (_, para) => {
    const rect = JSON.parse(doc.getCursorRect(0, para, 0)) as { pageIndex: number; x: number }
    return `${rect.pageIndex}${rect.x > middle + 20 ? 'R' : 'L'}`
  })
}

type Seg = { textStart: number; vpos: number; lineHeight: number; lineSpacing: number }

/** Stored lines (LINE_SEG) of every body paragraph. */
function ladder(doc: HwpDocument): Seg[][] {
  return Array.from(
    { length: doc.getParagraphCount(0) },
    (_, para) => JSON.parse(doc.getParagraphLineSegs(0, para)) as Seg[],
  )
}

const QUESTIONS = Array.from({ length: 6 }, (_, n) => [
  `${n + 1}. 저항이 일정한 도체에서 전압과 전류의 관계로 옳은 것을 고르시오.`,
  '① 전압이 커지면 전류는 작아진다.',
  '② 전압이 커지면 전류도 커진다.',
  '③ 전압이 변해도 전류는 변하지 않는다.',
  '④ 전압이 커지면 저항이 커진다.',
]).flat()

function quiz() {
  const editor = open()
  const { plugin } = editor
  plugin.setPageSetup({ paper: 'A4', margins: { left: 20, right: 20 } })
  plugin.insertParagraphs('', null, 'end', [...QUESTIONS, '- 끝 -'])
  plugin.insertTable(QUESTIONS[0]!, null, 'before', [
    ['', '', '', ''],
    ['과목', '과학', '이름', ''],
    ['학습 목표', '', '', ''],
  ])
  plugin.mergeCells(1, { row: 1, col: 1 }, { row: 1, col: 4 })
  plugin.mergeCells(1, { row: 3, col: 2 }, { row: 3, col: 4 })
  plugin.fillCells(
    1,
    [
      { row: 1, col: 1, text: '옴의 법칙 형성평가' },
      { row: 3, col: 2, text: '• 전압과 전류의 관계를 설명할 수 있다.\n• 전류를 구할 수 있다.' },
    ],
    true,
  )
  return editor
}

describe('columns from the first question on', () => {
  it('keeps the head in one column and runs the questions in two', () => {
    const { plugin, doc } = quiz()
    const result = plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    expect(result).toMatchObject({ ok: true, count: 2, gapMm: 8 })
    plugin.styleParagraphs({
      styles: [
        { name: '문항', format: { size: 10.5, spaceBefore: 12 } },
        { name: '선지', format: { size: 10.5, marginLeft: 5 } },
      ],
      apply: [
        { style: '문항', numbered: '1.' },
        { style: '선지', numbered: '①' },
      ],
    })
    const live = places(doc())
    // the head table's paragraph and the first question start the page in the left column
    expect(live[0]).toBe('0L')
    // the questions fill the left column and go on in the right one, on one page
    expect(doc().pageCount()).toBe(1)
    expect(live.some((place) => place === '0R')).toBe(true)
    const again = new HwpDocument(doc().exportHwp())
    expect(again.pageCount()).toBe(doc().pageCount())
    expect(places(again)).toEqual(live)
  })

  it('starts the columns where they were after a .hwpx save and reopen', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    const live = places(doc())
    // the left column is full to its last question but one, as Hangul 2024 lays it out
    expect(live.filter((place) => place === '0R')).toHaveLength(1)
    // the save leaves out the lines the engine made, so the reopen lays every paragraph
    // out again: the zone still starts under the head table, not a line spacing lower
    const again = new HwpDocument(doc().exportHwpx())
    expect(JSON.parse(again.getParagraphLineSegs(0, 1))).toEqual([])
    expect(places(again)).toEqual(live)
    const top = (d: HwpDocument) => (JSON.parse(d.getCursorRect(0, 1, 0)) as { y: number }).y
    expect(top(again)).toBeCloseTo(top(doc()), 0)
  })

  it('lays out text written after the columns as a reopen does', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.insertParagraphs('3. 저항이', null, 'before', [
      '(보충) 전압과 전류의 관계를 그래프로 나타내면 원점을 지나는 직선이다.',
    ])
    plugin.insertTable('6. 저항이', null, 'after', [['']])
    const again = new HwpDocument(doc().exportHwp())
    expect(again.pageCount()).toBe(doc().pageCount())
    expect(places(again)).toEqual(places(doc()))
  })

  it('wraps the questions at the width of a column, live and after a reopen', () => {
    const { plugin, doc } = quiz()
    const first = 1 // after the head table's paragraph
    const question = (d: HwpDocument) =>
      JSON.parse(d.getLineInfo(0, first, d.getParagraphLength(0, first) - 1)) as {
        lineCount: number
      }
    expect(doc().getTextRange(0, first, 0, 2)).toBe('1.')
    // one line across the page before the columns
    expect(question(doc()).lineCount).toBe(1)
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    // the zone's lines are wrapped again at its own width, not the page's
    expect(question(doc()).lineCount).toBe(2)
    expect(question(new HwpDocument(doc().exportHwp())).lineCount).toBe(2)
  })

  it('puts a tab stop at the right edge of the column the paragraph is in', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.insertParagraphs('- 끝 -', null, 'before', ['답:\t'])
    expect(
      plugin.formatParagraph('답:', null, { tabs: [{ align: 'right', leader: 'line' }] }),
    ).toMatchObject({ ok: true })
    const para = Array.from({ length: doc().getParagraphCount(0) }, (_, p) => p).find(
      (p) => doc().getTextRange(0, p, 0, 2) === '답:',
    )!
    const stops = (
      JSON.parse(doc().getParaPropertiesAt(0, para)) as {
        tabStops: { position: number }[]
      }
    ).tabStops
    // stored doubled; a column of the 170 mm text is 81 mm, about 22,960 units
    const atMm = (stops[0]!.position / 2 / 7200) * 25.4
    expect(atMm).toBeGreaterThan(78)
    expect(atMm).toBeLessThan(82)
  })

  it('keeps the lines of restyled paragraphs in one ladder, so a reopen runs no column past its foot', () => {
    const { plugin, doc } = open()
    plugin.setPageSetup({ paper: 'A4', margins: { left: 20, right: 20 } })
    const lines = Array.from({ length: 7 }, (_, n) => [
      `${n + 1}. 저항이 ${n + 1}0 Ω인 니크롬선에 6 V의 전압을 걸었을 때 흐르는 전류의 세기는?`,
      '① 0.3 A	② 3.3 A	③ 14 A',
      '④ 26 A	⑤ 120 A',
      '답:	',
    ]).flat()
    plugin.insertParagraphs('', null, 'end', [...lines, '- 끝 -'])
    plugin.insertTable('1. 저항이', null, 'before', [['형성평가'], ['이름']])
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.styleParagraphs({
      styles: [
        { name: '문항', format: { size: 10.5, spacingBefore: 12 } },
        {
          name: '선지',
          format: {
            size: 10.5,
            marginLeft: 5,
            tabs: [
              { atMm: 30, align: 'left' },
              { atMm: 55, align: 'left' },
            ],
          },
        },
      ],
      apply: [
        { style: '문항', numbered: '1.' },
        { style: '선지', numbered: '①' },
      ],
    })
    // as the AI did: a style changed after it was given, which lays all its paragraphs again
    expect(plugin.editStyle('선지', { format: { marginLeft: 6 } })).toMatchObject({ ok: true })
    const again = new HwpDocument(doc().exportHwp())
    // the foot of the text: A4 less the bottom margin and the footer, in px
    const foot = ((297 - 15 - 15) / 25.4) * 96
    for (let para = 0; para < again.getParagraphCount(0); para++) {
      const length = again.getParagraphLength(0, para)
      const end = JSON.parse(again.getCursorRect(0, para, length)) as { y: number; height: number }
      expect(end.y + end.height).toBeLessThanOrEqual(foot + 1)
    }
  })

  it('restyles paragraphs without dropping their lines back to the top of the column', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.styleParagraphs({
      styles: [{ name: '선지', format: { size: 10.5, marginLeft: 5 } }],
      apply: [{ style: '선지', numbered: '①' }],
    })
    expect(plugin.editStyle('선지', { format: { marginLeft: 6 } })).toMatchObject({ ok: true })
    const live = places(doc())
    const segs = ladder(doc())
    // within the left column every paragraph starts below the one before it
    for (let para = 2; para < segs.length && live[para] === '0L'; para++) {
      const before = segs[para - 1]!.at(-1)!
      expect(segs[para]![0]!.vpos).toBeGreaterThan(before.vpos)
    }
  })

  it('saves the first line of the right column at the top of that column', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    const live = places(doc())
    const right = live.indexOf('0R')
    expect(right).toBeGreaterThan(1)
    const segs = ladder(new HwpDocument(doc().exportHwp()))
    // the stored ladder starts again where the column does, as Hangul writes it
    expect(segs[right]![0]!.vpos).toBeLessThan(segs[right - 1]![0]!.vpos)
  })

  it('keeps the lines of a paragraph with a tab, whose width the save writes', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.insertParagraphs('- 끝 -', null, 'before', ['답:	'])
    const para = Array.from({ length: doc().getParagraphCount(0) }, (_, p) => p).find(
      (p) => doc().getTextRange(0, p, 0, 2) === '답:',
    )!
    const lines = (d: HwpDocument) => ladder(d)[para]!.length
    expect(lines(new HwpDocument(doc().exportHwp()))).toBe(1)
    // a document no save measures keeps the engine's rule: such a tab has no width, so its
    // paragraph is written without lines, and Hangul lays it out again
    const bare = new HwpDocument(doc().exportHwp())
    bare.insertText(0, para, 2, '	')
    bare.setTabWidthsFilledAfterSave(false)
    expect(lines(new HwpDocument(bare.exportHwp()))).toBe(0)
  })

  it('puts the answers on a page of their own in one column', () => {
    const { plugin, doc } = quiz()
    plugin.setColumns({ count: 2, gapMm: 8, line: 'solid', from: '1. 저항이' })
    plugin.insertParagraphs('- 끝 -', null, 'after', ['정답 및 해설'])
    expect(plugin.insertBreak('정답 및 해설', null, 'section')).toMatchObject({
      ok: true,
      kind: 'section',
      columns: 2,
      place: { sec: 1, para: 0 },
    })
    expect(plugin.setColumns({ count: 1, from: '정답 및 해설' })).toMatchObject({
      ok: true,
      count: 1,
      from: { sec: 1, para: 0 },
    })
    const check = (d: HwpDocument) => {
      expect(d.getSectionCount()).toBe(2)
      expect(JSON.parse(d.getColumnDefAt(1, 0))).toMatchObject({ columnCount: 1 })
      // the questions keep their two columns
      expect(JSON.parse(d.getColumnDefAt(0, 2))).toMatchObject({ columnCount: 2 })
      expect(JSON.parse(d.getCursorRect(1, 0, 0))).toMatchObject({ pageIndex: 1 })
    }
    check(doc())
    check(new HwpDocument(doc().exportHwp()))
  })

  it('refuses the first paragraph and text it cannot find', () => {
    const { plugin } = quiz()
    expect(plugin.setColumns({ count: 2, from: '없는 글' })).toMatchObject({
      ok: false,
      reason: 'not_found',
    })
    expect(plugin.setColumns({ count: 2, from: '저항이 일정한' })).toMatchObject({
      ok: false,
      reason: 'ambiguous',
      count: 6,
    })
  })
})
