import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  agentPlugin,
  type AgentPluginHost,
  type AgentPluginSurface,
} from '../studio-plugin/agent-plugin.mjs'
import { reviewForm } from '../studio-plugin/form-review.mjs'
import { withChangeNotes } from '../src/renderer/recovery-flow'

const require = createRequire(import.meta.url)
const blank = () => readFileSync(join(__dirname, '../src/renderer/assets/blank.hwp'))
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name))
const live: HwpDocument[] = []
beforeAll(async () => {
  await init({
    module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')),
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  live.splice(0).forEach((doc) => doc.free())
})
function open(bytes: Uint8Array = blank()) {
  const doc = new HwpDocument(new Uint8Array(bytes))
  live.push(doc)
  const events = new Map<string, () => void>()
  const transaction = vi.fn((_label: string, fn: (tx: unknown) => unknown) =>
    fn({ doc: () => doc, deferPagination: () => {} }),
  )
  const plugin = agentPlugin.activate({
    read: (fn: (doc: HwpDocument) => unknown) => fn(doc),
    transaction,
    events: { on: (key: string, fn: () => void) => events.set(key, fn) },
    automation: { execute: () => null },
  } as unknown as AgentPluginHost)
  return { doc, plugin, transaction, events }
}
const options = { source: 'manual', scanId: 'scan-1', roundId: null } as const
const scan = (p: AgentPluginSurface) => p.reviewForm(options)
function table(
  html = '<tr><td>성명 (필수)</td><td></td></tr><tr><td>서명 (직접 기입)</td><td></td></tr>',
) {
  const form = open()
  const { doc } = form
  doc.insertText(0, 0, 0, '신청서')
  doc.splitParagraph(0, 0, doc.getLogicalLength(0, 0))
  doc.pasteHtml(0, 1, 0, '<table>' + html + '</table>')
  return form
}
describe('form review', () => {
  it.each([
    ['*는 필수입니다.', 'priority'],
    ['＊ 는 필수 항목입니다.', 'priority'],
    ['* 표시는 필수 항목입니다.', 'priority'],
    ['*는 선택입니다.', 'candidate'],
    ['*는 필수가 아닙니다.', 'candidate'],
    ['* 표시가 필수 아님', 'candidate'],
    ['이 문서는 필수입니다.', 'candidate'],
    ['', 'candidate'],
  ])('only treats stars as required when the form defines them: %s', (legend, group) => {
    const { doc, plugin } = table('<tr><td>성명 *</td><td></td></tr>')
    if (legend) doc.insertText(0, 0, 0, legend + ' ')
    expect(scan(plugin).issues).toMatchObject([{ group, target: { col: 2 } }])
  })
  it.each([
    ['first', [true, false], 'readError'],
    ['last', [false, true], 'readError'],
    ['none', [false, false], 'limit'],
  ] as const)(
    'keeps the more specific layout failure across partial batches (%s)',
    (_name, errors, reason) => {
      const { doc } = open()
      const layout = vi.fn((_table: number, row: number) => ({
        measured: 1,
        cells: [],
        partial: true,
        readError: errors[row - 1],
        next: row === 1 ? { table: 1, row: 2 } : undefined,
      }))
      const review = reviewForm(
        doc,
        { tablesOf: () => ({ tables: [], partial: false }), layout },
        { documentId: 'test', revision: 0 },
        options,
      )
      expect(layout).toHaveBeenCalledTimes(2)
      expect(review.coverage).toContainEqual({ area: 'layout', status: 'partial', reason })
    },
  )

  it.each(['서명 (필수)', '날인', '결재', '보호자서명'])(
    'does not repair a field under a personal column (%s) even beside a named row',
    (heading) => {
      const { doc, plugin, transaction } = table(
        '<tr><td>구분</td><td>' + heading + '</td></tr><tr><td>신청인</td><td></td></tr>',
      )
      doc.insertClickHereFieldByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }]),
        0,
        '이곳을 마우스로 누르고 내용을 입력하세요.',
        '',
        '',
        true,
      )
      const review = scan(plugin)
      const issue = review.issues.find((i) => i.target.field === 1)!
      expect(
        plugin.applyFormRepair({
          ...options,
          documentId: review.documentId,
          revision: review.revision,
          issueId: issue.id,
          value: '테스트',
        }),
      ).toMatchObject({ status: 'blocked' })
      expect(issue).toMatchObject({ group: 'personal', editable: false, label: heading })
      expect(plugin.listFields()[0].value).toBe('')
      expect(transaction).not.toHaveBeenCalled()
    },
  )
  it('gives signing instructions priority in both table directions, including cells without fields', () => {
    const { plugin } = table(
      '<tr><td>구분</td><td>서명 (필수)</td><td>성명 (필수)</td></tr><tr><td>신청인</td><td></td><td>보호자</td></tr><tr><td>결재</td><td colspan="2"></td></tr>',
    )
    expect(scan(plugin).issues).toMatchObject([
      { group: 'personal', editable: false, target: { row: 2, col: 2 } },
      { group: 'personal', editable: false, target: { row: 3, col: 2 } },
    ])
  })
  it.each(['부서명', '문서명'])(
    'recognises %s as a name, not a signature, in ordinary label and answer rows',
    (label) => {
      const { doc, plugin } = table(
        '<tr><td>서명 (필수)</td><td></td></tr><tr><td>' + label + ' (필수)</td><td></td></tr>',
      )
      expect(scan(plugin).issues).toMatchObject([
        { group: 'personal', editable: false, target: { row: 1, col: 2 } },
        { group: 'priority', reasons: ['required'], editable: true, target: { row: 2, col: 2 } },
      ])
      doc.insertClickHereFieldByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }]),
        0,
        label,
        '',
        '',
        true,
      )
      const review = scan(plugin)
      const field = review.issues.find((i) => i.target.field === 1)!
      expect(field).toMatchObject({
        group: 'priority',
        editable: true,
        reasons: expect.arrayContaining(['required', 'emptyField']),
      })
      expect(
        plugin.applyFormRepair({
          ...options,
          documentId: review.documentId,
          revision: review.revision,
          issueId: field.id,
          value: '시험',
        }),
      ).toMatchObject({ status: 'applied' })
    },
  )

  it('does not equate an address reused by a new first table with the original table', () => {
    const { doc, plugin } = table()
    const baseline = plugin.formReviewBaseline()
    doc.pasteHtml(0, 1, 0, '<table><tr><td>새 표</td></tr></table>')
    const after = plugin.formReviewBaseline()
    expect(after.tables.map((t) => t.rows)).toEqual([1, 2])
    expect(after.tables[0].key).toBe(baseline.tables[0].key)
    const review = plugin.reviewForm({ ...options, baseline })
    expect(review).toMatchObject({
      comparison: 'partial',
      changes: [{ kind: 'tableCount', before: 1, after: 2 }],
    })
    expect(review.coverage).toContainEqual({
      area: 'structure',
      status: 'partial',
      reason: 'ambiguous',
    })
    const original = table().plugin
    const deletion = original.reviewForm({
      ...options,
      baseline: { ...after, ...original.formReviewIdentity() },
    })
    expect(deletion).toMatchObject({
      comparison: 'partial',
      changes: [{ kind: 'tableCount', before: 2, after: 1 }],
    })
  })
  it('flags an unreadable layout even when a previous scan saw the clipped cells', async () => {
    const { doc, plugin } = await clippedTable()
    const baseline = plugin.formReviewBaseline()
    expect(baseline.clips.length).toBeGreaterThan(0)
    vi.spyOn(doc, 'getPageTextLayout').mockImplementation(() => {
      throw new Error('unreadable page')
    })
    expect(plugin.formReviewBaseline().layoutComplete).toBe(false)
    const result = plugin.reviewForm({ ...options, baseline })
    expect(result).toMatchObject({ state: 'partial', comparison: 'partial' })
    expect(result.coverage).toContainEqual(
      expect.objectContaining({ area: 'layout', reason: 'readError' }),
    )
  })
  it('marks missing tables below the traversal depth without losing earlier results', () => {
    const { doc, plugin } = table()
    const path = [{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }]
    for (let k = 0; k < 3; k++) {
      const inner = JSON.parse(
        doc.createTableInCellByPath(
          0,
          1,
          JSON.stringify(path),
          0,
          JSON.stringify({ rows: 1, cols: 2 }),
        ),
      )
      expect(inner.ok).toBe(true)
      path.push({ controlIndex: inner.controlIdx, cellIndex: 0, cellParaIndex: 0 })
    }
    doc.insertTextInCellByPath(0, 1, JSON.stringify(path), 0, '성명 (필수)')
    expect(plugin.formReviewBaseline().structureComplete).toBe(false)
    expect(plugin.checkFormGuard().coverage).toContainEqual({
      area: 'tables',
      status: 'partial',
      reason: 'limit',
    })
    expect(scan(plugin)).toMatchObject({
      state: 'partial',
      coverage: expect.arrayContaining([
        expect.objectContaining({ area: 'tables', status: 'partial', reason: 'limit' }),
      ]),
    })
  })
  it('uses just the adjacent label for each of two body fields', () => {
    const { doc, plugin } = open()
    const text = '서명:  / 성명(필수): '
    doc.insertText(0, 0, 0, text)
    doc.insertClickHereField(0, 0, text.length, '둘째', '', '', true)
    doc.insertClickHereField(0, 0, 4, '첫째', '', '', true)
    expect(scan(plugin).issues).toMatchObject([
      { group: 'personal', editable: false, target: { field: 1 } },
      {
        group: 'priority',
        reasons: expect.arrayContaining(['required', 'emptyField']),
        editable: true,
        label: '성명(필수):',
        target: { field: 2 },
      },
    ])
  })
  it('retains separate ranges in one cell and merges reasons only at one address', () => {
    const { plugin } = table('<tr><td>신청인 ○○○ / 소속 ○○○</td></tr>')
    const items = plugin.reviewForm({ ...options, forbidWords: ['○○○'] }).issues
    expect(items.map((i) => i.target.place?.offset)).toEqual([4, 13])
    expect(
      items.every((i) => i.reasons.includes('placeholder') && i.reasons.includes('forbidden')),
    ).toBe(true)
  })

  it('identifies added and removed tables but does not attribute an ambiguous move', () => {
    const { plugin } = table()
    const baseline = plugin.formReviewBaseline()
    const prior = { ...baseline, tables: [] }
    expect(plugin.reviewForm({ ...options, baseline: prior }).changes.map((c) => c.kind)).toEqual([
      'tableCount',
      'tableAdded',
    ])
    const { plugin: empty } = open()
    const removed = empty.reviewForm({
      ...options,
      baseline: { ...baseline, ...empty.formReviewIdentity() },
    })
    expect(removed.changes.map((c) => c.kind)).toEqual(['tableCount', 'tableRemoved'])
    expect(removed.changes[1].target?.place).toBeNull()
    baseline.tables[0].key = 'moved'
    expect(plugin.reviewForm({ ...options, baseline })).toMatchObject({
      comparison: 'partial',
      changes: [],
    })
  })
  it('checks distinct fields in the same cell without inventing a third answer', () => {
    const { doc, plugin } = table()
    const path = JSON.stringify([{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }])
    for (const guide of ['가', '나'])
      doc.insertClickHereFieldByPath(0, 1, path, 0, guide, '', '', true)
    expect(
      scan(plugin)
        .issues.filter((i) => i.group === 'priority')
        .map((i) => i.target.field),
    ).toEqual([1, 2])
  })
  it('reports total read failure and never treats a missing baseline as the source of the failure', () => {
    const { doc, plugin } = table()
    const unavailable = () => {
      throw new Error('read error')
    }
    vi.spyOn(doc, 'getFieldList').mockImplementation(unavailable)
    vi.spyOn(doc, 'getSectionCount').mockImplementation(unavailable)
    expect(scan(plugin)).toMatchObject({ state: 'failed', comparison: 'none', issues: [] })
  })
  it('links fields and answer slots to distinct nested paths, excluding the outer object', () => {
    const { doc, plugin } = table()
    const outer = { controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }
    const inner = JSON.parse(
      doc.createTableInCellByPath(
        0,
        1,
        JSON.stringify([outer]),
        0,
        JSON.stringify({ rows: 1, cols: 2 }),
      ),
    )
    expect(inner.ok).toBe(true)
    const path = [outer, { controlIndex: inner.controlIdx, cellIndex: 0, cellParaIndex: 0 }]
    doc.insertTextInCellByPath(0, 1, JSON.stringify(path), 0, '소속 (필수)')
    const review = scan(plugin)
    const priority = review.issues.filter((i) => i.group === 'priority')
    expect(priority).toMatchObject([
      {
        editable: true,
        target: { table: 2, row: 1, col: 2, place: { path: [{ cellIndex: 1 }, { cellIndex: 1 }] } },
      },
    ])
  })
  it.each([true, false])(
    'does not flag a blank covered by a floating seal (named: %s)',
    (named) => {
      const { doc, plugin } = table()
      if (named)
        doc.setCellPropertiesByPath(
          0,
          1,
          JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]),
          1,
          JSON.stringify({ fieldName: '성명' }),
        )
      const png = Uint8Array.from(
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64',
        ),
      )
      doc.insertPictureEx(
        JSON.stringify({
          sectionIdx: 0,
          paraIdx: 1,
          charOffset: 0,
          cellPath: JSON.stringify([{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }]),
          width: 2000,
          height: 600,
          naturalWidthPx: 20,
          naturalHeightPx: 6,
          extension: 'png',
        }),
        png,
      )
      const read = plugin.readTable(1)
      expect(read.ok && read.cells[1].object).toBe(true)
      expect(scan(plugin).issues.some((i) => i.target.row === 1 && i.target.col === 2)).toBe(false)
    },
  )
  it('distinguishes a marked column header from a value and keeps a protected cell read-only', () => {
    const { doc, plugin } = table(
      '<tr><td>성명 *</td><td>비고</td></tr><tr><td></td><td></td></tr>',
    )
    doc.insertText(0, 0, 0, '* 표시는 필수 항목입니다. ')
    const path = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
    doc.setCellPropertiesByPath(0, 1, path, 2, JSON.stringify({ cellProtect: true }))
    expect(scan(plugin).issues).toMatchObject([
      { group: 'priority', editable: false, target: { row: 2, col: 1 } },
      { group: 'candidate', target: { row: 2, col: 2 } },
    ])
  })
  it('blocks repairs of both fields and plain cells if the page layout was not read', () => {
    const { doc, plugin, transaction } = table(
      '<tr><td>성명 (필수)</td><td></td></tr><tr><td>주소 (필수)</td><td></td></tr>',
    )
    doc.insertClickHereFieldByPath(
      0,
      1,
      JSON.stringify([{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }]),
      0,
      '주소',
      '',
      '',
      true,
    )
    expect(scan(plugin).issues.map((issue) => issue.editable)).toEqual([true, true])
    vi.spyOn(doc, 'getPageTextLayout').mockImplementation(() => {
      throw new Error('unreadable page')
    })
    const review = scan(plugin)
    expect(review.issues).toMatchObject([
      { editable: false, target: { kind: 'cell' } },
      { editable: false, target: { kind: 'field' } },
    ])
    for (const issue of review.issues) {
      expect(
        plugin.applyFormRepair({
          ...options,
          documentId: review.documentId,
          revision: review.revision,
          issueId: issue.id,
          value: '시험',
        }),
      ).toMatchObject({ status: 'blocked' })
    }
    expect(transaction).not.toHaveBeenCalled()
  })
  it('labels unmeasured tables and never offers to write under an unseen object', () => {
    const { doc, plugin } = table()
    vi.spyOn(doc, 'getTableCellBboxesByPath').mockImplementation(() => {
      throw new Error('no layout')
    })
    const review = scan(plugin)
    expect(review.state).toBe('partial')
    expect(review.coverage).toContainEqual(
      expect.objectContaining({ area: 'layout', status: 'unavailable' }),
    )
    expect(review.issues.some((i) => i.editable)).toBe(false)
  })
  it('reports all affected body positions while the legacy guard discloses its limit', () => {
    const { doc, plugin } = open()
    doc.insertText(0, 0, 0, '신청인 ○○ '.repeat(101))
    expect(scan(plugin).issues).toHaveLength(101)
    const guard = plugin.checkFormGuard()
    expect(guard.residues).toHaveLength(100)
    expect(guard.coverage).toContainEqual({ area: 'body', status: 'partial', reason: 'limit' })
  })
  it('shows only explicit unanswered lines and does not infer an answer from ordinary prose', () => {
    const { doc, plugin } = open()
    doc.insertText(0, 0, 0, '신청인 (필수): ')
    doc.splitParagraph(0, 0, doc.getLogicalLength(0, 0))
    doc.insertText(0, 1, 0, '보호자 서명: ')
    doc.splitParagraph(0, 1, doc.getLogicalLength(0, 1))
    doc.insertText(0, 2, 0, '이 안내문을 필수로 읽으세요.')
    expect(scan(plugin).issues).toMatchObject([
      {
        group: 'priority',
        reasons: ['required'],
        editable: false,
        target: { kind: 'text', place: { para: 0 } },
      },
      { group: 'personal', editable: false, target: { kind: 'text', place: { para: 1 } } },
    ])
  })

  it('distinguishes required, personal, candidate, options and padding, without any edit', () => {
    const { doc, plugin, transaction, events } = table(
      '<tr><td>성명 (필수)</td><td></td></tr><tr><td>서명 (필수)</td><td></td></tr><tr><td>연락처</td><td></td></tr><tr><td>□ A □ B</td><td></td></tr><tr><td></td><td></td></tr>',
    )
    const onChange = vi.fn()
    const p = withChangeNotes(plugin, onChange)
    const before = p.formReviewIdentity()
    const text = plugin.readText()
    const saved = p.formReviewBaseline()
    const result = scan(p)
    expect(result).toMatchObject({
      ...options,
      ...before,
      state: 'ready',
      comparison: 'none',
      pages: { before: null, after: 1 },
    })
    expect(result.issues).toMatchObject([
      {
        group: 'priority',
        reasons: ['required'],
        editable: true,
        target: { row: 1, col: 2, kind: 'cell', place: { path: [{ cellIndex: 1 }] } },
      },
      { group: 'personal', editable: false, target: { row: 2, col: 2 } },
      { group: 'candidate', target: { row: 3, col: 2 } },
    ])
    expect(new Set(result.issues.map((i) => i.id))).toHaveLength(3)
    expect(p.formReviewIdentity()).toEqual(before)
    expect(plugin.readText()).toEqual(text)
    expect(transaction).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(doc.pageCount()).toBe(1)
    events.get('document-swapped')!()
    expect(p.formReviewIdentity().documentId).not.toEqual(before.documentId)
    expect(p.reviewForm({ ...options, baseline: saved }).comparison).toBe('none')
  })
  it('compares dimensions and merges independently of placeholders, including saved copies', () => {
    const { doc, plugin } = table()
    const baseline = plugin.formReviewBaseline()
    doc.insertTableRow(0, 1, 0, 1, true)
    for (const p of [plugin, open(doc.exportHwp()).plugin, open(doc.exportHwpx()).plugin]) {
      const saved = p.reviewForm({
        ...options,
        baseline: { ...baseline, ...p.formReviewIdentity() },
      })
      expect(saved.changes).toContainEqual(
        expect.objectContaining({
          kind: 'dimensions',
          before: { rows: 2, cols: 2 },
          after: { rows: 3, cols: 2 },
        }),
      )
    }
    const beforeMerge = plugin.formReviewBaseline()
    expect(plugin.mergeCells(1, { row: 1, col: 2 }, { row: 2, col: 2 }).ok).toBe(true)
    const merged = plugin.reviewForm({ ...options, baseline: beforeMerge })
    expect(merged.changes).toContainEqual(expect.objectContaining({ kind: 'merges' }))
    expect(merged.issues.filter((i) => i.target.col === 2)).toHaveLength(1)
  })
  it('preserves document field order for twin IDs and emits one field hit, not a second body hit', () => {
    const { plugin } = open(fixture('duplicate-field-ids.hwpx'))
    expect(scan(plugin).issues.map((i) => i.target.field)).toEqual([1, 2, 3])
    plugin.fillField(2, '구기관명')
    const result = plugin.reviewForm({ ...options, forbidWords: ['구기관명'] })
    expect(result.issues.map((i) => i.target.field)).toEqual([1, 2, 3])
    expect(result.issues[1]).toMatchObject({
      editable: false,
      reasons: ['forbidden'],
      target: { kind: 'field', place: { para: 1 } },
    })
    expect(plugin.checkFormGuard({ forbidWords: ['구기관명'] }).residues).toMatchObject([
      { where: 'field', field: 2 },
    ])
  })
  it('uses one location when a field is also a required cell, and excludes a signature field', () => {
    const { doc, plugin } = table()
    for (const cell of [1, 3])
      doc.insertClickHereFieldByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: cell, cellParaIndex: 0 }]),
        0,
        '이곳을 마우스로 누르고 내용을 입력하세요.',
        '',
        '',
        true,
      )
    expect(scan(plugin).issues).toMatchObject([
      {
        group: 'priority',
        editable: true,
        reasons: expect.arrayContaining(['required', 'emptyField']),
        target: { kind: 'field', field: 1, table: 1, row: 1 },
      },
      { group: 'personal', editable: false, target: { kind: 'field', field: 2, table: 1, row: 2 } },
    ])
  })
  it('reports separate ranges on one line and unavailable title metadata accurately', async () => {
    const { doc } = open()
    doc.insertText(0, 0, 0, '📌 신청인 ○○○ / 소속 ○○○')
    const zip = await JSZip.loadAsync(doc.exportHwpx())
    const name = 'Contents/content.hpf'
    const xml = await zip.file(name)!.async('string')
    zip.file(
      name,
      xml.replace(
        /<opf:title\b[^>]*?\/>|<opf:title\b[^>]*>[^<]*<\/opf:title>/,
        '<opf:title>FORMTEST98765</opf:title>',
      ),
    )
    expect(await zip.file(name)!.async('string')).toContain('FORMTEST98765')
    const { plugin } = open(await zip.generateAsync({ type: 'uint8array' }))
    const result = plugin.reviewForm({ ...options, forbidWords: ['FORMTEST98765'] })
    expect(result.issues.map((i) => i.target.place?.offset)).toEqual([6, 15])
    expect(result.coverage).toContainEqual({
      area: 'metadata',
      status: 'excluded',
      reason: 'unsupported',
    })
    expect(plugin.checkFormGuard({ forbidWords: ['FORMTEST98765'] }).coverage).toContainEqual({
      area: 'metadata',
      status: 'excluded',
      reason: 'unsupported',
    })
  })
  it('compares page count, and reports partial reads rather than clean results', () => {
    const { doc, plugin } = open()
    const baseline = plugin.formReviewBaseline()
    for (let k = 0; k < 85; k++) {
      doc.insertText(0, k, 0, 'Checking page flow ' + k)
      doc.splitParagraph(0, k, doc.getLogicalLength(0, k))
    }
    expect(plugin.reviewForm({ ...options, baseline }).pages).toEqual({ before: 1, after: 3 })
    vi.spyOn(doc, 'getFieldList').mockImplementation(() => {
      throw new Error('unavailable')
    })
    expect(scan(plugin)).toMatchObject({
      state: 'partial',
      coverage: expect.arrayContaining([
        expect.objectContaining({ area: 'fields', status: 'unavailable' }),
      ]),
    })
  })
  async function clippedTable() {
    const zip = await JSZip.loadAsync(fixture('generated-form-tables-hancom.hwpx'))
    const name = 'Contents/section0.xml'
    const xml = await zip.file(name)!.async('string')
    zip.file(
      name,
      xml.replace(
        '<hp:t>가가가 가가</hp:t>',
        '<hp:t>' + '길게 입력한 내용 '.repeat(12) + '</hp:t>',
      ),
    )
    return open(await zip.generateAsync({ type: 'uint8array' }))
  }
  it('distinguishes new clipping from an equal number of previous clips', async () => {
    const { plugin } = await clippedTable()
    const baseline = plugin.formReviewBaseline()
    expect(baseline.clips.length).toBeGreaterThan(0)
    const origins = () =>
      plugin
        .reviewForm({ ...options, baseline })
        .issues.filter((i) => i.reasons.includes('clipped'))
        .map((i) => i.clipOrigin)
    expect(origins()).toContain('existing')
    baseline.clips = baseline.clips.map((c) => ({ ...c, col: c.col + 100 }))
    expect(origins()).toContain('new')
    baseline.tables[0].key = 'no-longer-at-this-address'
    expect(origins()).toContain('unknown')
  })
})
