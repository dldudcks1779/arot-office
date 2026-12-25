import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  agentPlugin,
  type AgentPluginHost,
  type AgentFormReview,
} from '../studio-plugin/agent-plugin.mjs'
import { createAgentBridge } from '../src/renderer/ai/agent-bridge'
import { withChangeNotes } from '../src/renderer/recovery-flow'

const require = createRequire(import.meta.url)
const docs: HwpDocument[] = []
beforeAll(async () => {
  await init({
    module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')),
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  docs.splice(0).forEach((doc) => doc.free())
})

function open(
  bytes = readFileSync(join(__dirname, '../src/renderer/assets/blank.hwp')) as Uint8Array,
) {
  function load(data: Uint8Array) {
    const doc = new HwpDocument(new Uint8Array(data))
    docs.push(doc)
    return doc
  }
  let doc = load(bytes)
  const events = new Map<string, (() => void)[]>()
  const emit = (name: string) => events.get(name)?.forEach((fn) => fn())
  const history: Uint8Array[] = []
  const undo = () => {
    const before = history.pop()
    if (!before) return false
    doc = load(before)
    emit('document-changed')
    return true
  }
  const moveTo = vi.fn()
  const getPageOffset = vi.fn(() => 268)
  const commands = new Map<string, (services: unknown, params?: unknown) => void>()
  const rect = { pageIndex: 0, x: 50, y: 80, height: 20 }
  const cursor = { moveTo, clearSelection: vi.fn(), setAnchor: vi.fn(), getRect: () => rect }
  const input = {
    cursor,
    virtualScroll: { getPageOffset },
    // Entering a click-here field with the regular caret refresh activates its
    // guide and the studio emits document-changed to rerender the page.
    updateCaret: vi.fn(() => emit('document-changed')),
    updateCaretNoScroll: vi.fn(),
    scrollCaretIntoView: vi.fn(),
  }
  let onEnter: (() => void) | undefined
  const transaction = vi.fn((_label: string, fn: (tx: unknown) => unknown) => {
    onEnter?.()
    const before = doc.exportHwpx()
    try {
      const result = fn({ doc: () => doc, deferPagination: () => {} })
      history.push(before)
      emit('document-changed')
      return result
    } catch (error) {
      doc = load(before)
      throw error
    }
  })
  const plugin = agentPlugin.activate({
    read: (fn: (d: HwpDocument) => unknown) => fn(doc),
    transaction,
    events: {
      on: (name: string, fn: () => void) => events.set(name, [...(events.get(name) ?? []), fn]),
    },
    automation: {
      registerCommand: (command: {
        id: string
        execute: (services: unknown, params?: unknown) => void
      }) => commands.set(command.id, command.execute),
      execute: (id: string, params?: unknown) => {
        if (id === 'edit:undo') return { ok: undo() }
        commands.get(id)?.({ getInputHandler: () => input }, params)
        return { ok: true }
      },
    },
  } as unknown as AgentPluginHost)
  const scan = (scanId = 'current') => plugin.reviewForm({ roundId: 'run', scanId, source: 'auto' })
  return {
    plugin,
    scan,
    emit,
    moveTo,
    input,
    getPageOffset,
    transaction,
    history,
    undo,
    doc: () => doc,
    beforeEdit: (f: () => void) => {
      onEnter = f
    },
  }
}

function table() {
  const form = open()
  const doc = form.doc()
  doc.insertText(0, 0, 0, '신청서')
  doc.splitParagraph(0, 0, doc.getLogicalLength(0, 0))
  doc.pasteHtml(
    0,
    1,
    0,
    '<table><tr><td>성명 (필수)</td><td></td></tr><tr><td>서명 (직접 기입)</td><td></td></tr></table>',
  )
  return form
}
function ref({ documentId, revision, scanId, roundId }: AgentFormReview) {
  return { documentId, revision, scanId, roundId }
}
function entry(review: AgentFormReview, index = 0, value = '김가람') {
  return { ...ref(review), issueId: review.issues[index].id, value }
}
const duplicate = () => open(readFileSync(join(__dirname, 'fixtures', 'duplicate-field-ids.hwpx')))

describe('reviewed form repairs', () => {
  it.each(['hwp', 'hwpx'])(
    'applies a single cell as one user step in %s, never as an AI undo',
    (format) => {
      const original = table().doc()
      const { scan, plugin, undo, history, doc } = open(
        format === 'hwp' ? original.exportHwp() : original.exportHwpx(),
      )
      const before = plugin.foreignChanges()
      const request = entry(scan())
      const receipt = plugin.applyFormRepair(request)
      expect(receipt).toEqual({ status: 'applied', revision: plugin.documentRevision() })
      expect(plugin.applyFormRepair(request)).toMatchObject({ status: 'stale' })
      expect(history).toHaveLength(1)
      expect(plugin.foreignChanges()).toBe(before + 1)
      expect(plugin.undo(1, before)).toMatchObject({ ok: false, reason: 'changed' })
      const copy = open(format === 'hwp' ? doc().exportHwp() : doc().exportHwpx())
      expect(copy.plugin.readTable(1)).toMatchObject({
        cells: [{}, { text: '김가람' }, {}, { text: '' }],
      })
      expect(undo()).toBe(true)
      expect(plugin.readTable(1)).toMatchObject({ cells: [{}, { text: '' }, {}, { text: '' }] })
      expect(history).toHaveLength(0)
    },
  )
  it('does not trust a client-modified place, eligibility, value or extra properties', () => {
    const { scan, plugin, transaction } = table()
    const review = scan()
    review.issues[1].editable = true
    review.issues[1].target = review.issues[0].target
    expect(plugin.applyFormRepair(entry(review, 1))).toMatchObject({ status: 'blocked' })
    for (const value of [' ', '\t', '\x00secret', 'a\n'.repeat(51)]) {
      expect(plugin.applyFormRepair(entry(review, 0, value))).toMatchObject({ status: 'invalid' })
    }
    expect(transaction).not.toHaveBeenCalled()
    const fake = { ...entry(review), target: { table: 1, row: 2, col: 2 }, allowMemoRemoval: true }
    expect(plugin.applyFormRepair(fake)).toEqual({
      status: 'applied',
      revision: expect.any(Number),
    })
    expect(plugin.readTable(1)).toMatchObject({ cells: [{}, { text: '김가람' }, {}, { text: '' }] })
  })
  it('checks the generation, scan, round, issue and revision before moving or editing', () => {
    const { scan, plugin, transaction, moveTo, emit } = table()
    const req = entry(scan())
    for (const patch of [
      { documentId: 'other' },
      { revision: 99 },
      { scanId: 'old' },
      { roundId: null },
      { issueId: 'missing' },
    ]) {
      expect(plugin.applyFormRepair({ ...req, ...patch })).toMatchObject({ status: 'stale' })
      expect(plugin.revealFormReview({ ...req, ...patch })).toMatchObject({ status: 'stale' })
    }
    scan('newer')
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'stale' })
    const next = entry(scan('last'))
    emit('document-changed')
    expect(plugin.applyFormRepair(next)).toMatchObject({ status: 'stale' })
    const swapped = entry(scan())
    emit('document-swapped')
    expect(plugin.revealFormReview(swapped)).toMatchObject({ status: 'stale' })
    expect(plugin.applyFormRepair(swapped)).toMatchObject({ status: 'stale' })
    expect(transaction).not.toHaveBeenCalled()
    expect(moveTo).not.toHaveBeenCalled()
  })
  it('moves to the issued issue or table change without a recovery tick or arbitrary coordinates', async () => {
    const { scan, plugin, moveTo, doc, history } = table()
    const changed = vi.fn()
    const bridge = withChangeNotes(
      createAgentBridge(() => ({
        plugins: {
          load: async () => {},
          invoke: async (_id: string, method: string, args: unknown[]) =>
            Reflect.apply(Reflect.get(plugin, method), plugin, args),
        },
      })),
      changed,
    )
    const req = entry(scan())
    expect(await bridge.revealFormReview(req)).toEqual({ status: 'shown' })
    expect(moveTo).toHaveBeenLastCalledWith(expect.objectContaining({ cellIndex: 1 }))
    const baseline = plugin.formReviewBaseline()
    doc().insertTableRow(0, 1, 0, 1, true)
    const after = plugin.reviewForm({
      roundId: null,
      scanId: 'changed',
      source: 'manual',
      baseline,
    })
    expect(await bridge.revealFormReview({ ...ref(after), changeIndex: 0 })).toEqual({
      status: 'shown',
    })
    expect(moveTo).toHaveBeenLastCalledWith(expect.objectContaining({ cellIndex: 0 }))
    expect(changed).not.toHaveBeenCalled()
    expect(history).toHaveLength(0)
    expect(await bridge.applyFormRepair(entry(after))).toEqual({
      status: 'applied',
      revision: expect.any(Number),
    })
    expect(changed).toHaveBeenCalled()
  })
  it.each(['hwp', 'hwpx'])(
    'reveals a click-here cell without activating its guide before repair in %s',
    (format) => {
      const source = table().doc()
      source.insertClickHereFieldByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }]),
        0,
        '입력하세요',
        '',
        '',
        true,
      )
      const { plugin, scan, input, moveTo, history } = open(
        format === 'hwp' ? source.exportHwp() : source.exportHwpx(),
      )
      const before = plugin.formReviewIdentity()
      const foreign = plugin.foreignChanges()
      const report = scan()
      const request = entry(report)
      expect(report.issues[0].target.kind).toBe('field')
      expect(plugin.revealFormReview(request)).toEqual({ status: 'shown' })
      expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ cellIndex: 1 }))
      expect(plugin.formReviewIdentity()).toEqual(before)
      expect(plugin.foreignChanges()).toBe(foreign)
      expect(input.updateCaret).not.toHaveBeenCalled()
      expect(input.updateCaretNoScroll).toHaveBeenCalledOnce()
      expect(input.scrollCaretIntoView).toHaveBeenCalledWith(input.cursor.getRect())
      expect(history).toHaveLength(0)
      expect(plugin.applyFormRepair(request)).toMatchObject({ status: 'applied' })
      expect(plugin.listFields()[0].value).toBe('김가람')
      expect(history).toHaveLength(1)

      // A genuine edit notification must still invalidate the latest review.
      const next = scan('second')
      expect(plugin.reveal(report.issues[0].target.place!)).toEqual({ ok: true })
      expect(input.updateCaret).toHaveBeenCalledOnce()
      expect(plugin.foreignChanges()).toBe(foreign + 2)
      expect(plugin.revealFormReview(entry(next))).toMatchObject({ status: 'stale' })
    },
  )
  it('keeps duplicate field ids distinct and refuses a second line inside one field', () => {
    const { scan, plugin } = duplicate()
    const review = scan()
    expect(plugin.applyFormRepair(entry(review, 1, '둘\n셋'))).toMatchObject({ status: 'invalid' })
    expect(plugin.applyFormRepair(entry(review, 1, '소속'))).toEqual({
      status: 'applied',
      revision: expect.any(Number),
    })
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '소속', ''])
  })
  it('uses the measured page if the caret cannot reach a clipped cell', async () => {
    const zip = await JSZip.loadAsync(
      readFileSync(join(__dirname, 'fixtures', 'generated-form-tables-hancom.hwpx')),
    )
    const part = 'Contents/section0.xml'
    const xml = await zip.file(part)!.async('string')
    zip.file(
      part,
      xml.replace(
        '<hp:t>가가가 가가</hp:t>',
        '<hp:t>' + '길게 입력한 내용 '.repeat(12) + '</hp:t>',
      ),
    )
    const { plugin, scan, getPageOffset, history } = open(
      await zip.generateAsync({ type: 'uint8array' }),
    )
    const report = scan()
    const clipped = report.issues.find((i) => i.reasons.includes('clipped'))!
    const viewport = { scrollTop: 0 }
    vi.spyOn(plugin, 'reveal').mockReturnValue({ ok: false })
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector === '#scroll-container' ? viewport : null),
    })
    expect(plugin.revealFormReview({ ...ref(report), issueId: clipped.id })).toEqual({
      status: 'shown',
    })
    expect(getPageOffset).toHaveBeenCalledWith(clipped.target.page! - 1)
    expect(viewport.scrollTop).toBe(268)
    expect(history).toHaveLength(0)
  })
  it('writes only the selected one of two fields in a cell', () => {
    const { doc, plugin, scan } = table()
    const path = JSON.stringify([{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }])
    for (const guide of ['가', '나'])
      doc().insertClickHereFieldByPath(0, 1, path, 0, guide, '', '', true)
    const review = scan()
    expect(review.issues.filter((i) => i.editable)).toHaveLength(2)
    expect(plugin.applyFormRepair(entry(review, 1))).toEqual({
      status: 'applied',
      revision: expect.any(Number),
    })
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '김가람'])
  })
  it('edits a nested cell without touching its enclosing object', () => {
    const { doc, plugin, scan } = table()
    const outer = { controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }
    const inner = JSON.parse(
      doc().createTableInCellByPath(
        0,
        1,
        JSON.stringify([outer]),
        0,
        JSON.stringify({ rows: 1, cols: 2 }),
      ),
    )
    doc().insertTextInCellByPath(
      0,
      1,
      JSON.stringify([outer, { ...outer, controlIndex: inner.controlIdx, cellIndex: 0 }]),
      0,
      '소속 (필수)',
    )
    const review = scan()
    const index = review.issues.findIndex((i) => i.target.table === 2)
    expect(plugin.applyFormRepair(entry(review, index, '본관'))).toEqual({
      status: 'applied',
      revision: expect.any(Number),
    })
    expect(plugin.readTable(2)).toMatchObject({
      cells: expect.arrayContaining([{ row: 1, col: 2, text: '본관' }]),
    })
    expect(plugin.readTable(1)).toMatchObject({ cells: [{}, { object: true }, {}, { text: '' }] })
  })
  it('rolls back a memo removed while setting a field, with no approval through the request', () => {
    const { doc, plugin, scan, history } = duplicate()
    const memo = JSON.parse(
      doc().insertMemo(0, 0, 0, 1, JSON.stringify({ author: 'test', text: 'memo' })),
    )
    expect(memo.ok).toBe(true)
    const request = { ...entry(scan(), 2), allowMemoRemoval: true }
    const set = doc().setFieldValue.bind(doc())
    vi.spyOn(doc(), 'setFieldValue').mockImplementation((id, value) => {
      const result = set(id, value)
      doc().removeMemo(memo.id)
      return result
    })
    expect(plugin.applyFormRepair(request)).toMatchObject({ status: 'blocked' })
    expect(history).toHaveLength(0)
    expect(plugin.listMemos().count).toBe(1)
  })
  it('rolls back a field write that unexpectedly alters a different field', () => {
    const { doc, plugin, scan, history } = duplicate()
    const request = entry(scan(), 2)
    const first = JSON.parse(doc().getFieldList())[0].fieldId
    const set = doc().setFieldValue.bind(doc())
    vi.spyOn(doc(), 'setFieldValue').mockImplementation((id, value) => {
      const result = set(id, value)
      set(first, '타 필드')
      return result
    })
    expect(plugin.applyFormRepair(request)).toMatchObject({ status: 'blocked' })
    expect(history).toHaveLength(0)
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '', ''])
  })
  it('honors a memo editing lock and never returns the entered text on engine failure', () => {
    const { scan, plugin, history, doc } = duplicate()
    const req = entry(scan(), 2, 'private-answer')
    plugin.setMemoLock(true)
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'blocked' })
    plugin.setMemoLock(false)
    vi.spyOn(doc(), 'setFieldValue').mockImplementation(() => {
      throw new Error(req.value)
    })
    const result = plugin.applyFormRepair(req)
    expect(result).toMatchObject({ status: 'failed' })
    expect(JSON.stringify(result)).not.toContain(req.value)
    expect(history).toHaveLength(0)
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '', ''])
  })
  it('refuses a transaction if an edit lands after the initial check', () => {
    const { scan, plugin, beforeEdit, history, emit } = table()
    const req = entry(scan())
    beforeEdit(() => emit('document-changed'))
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'stale' })
    expect(history).toHaveLength(0)
  })
  it('rechecks field contents inside the transaction even if a change event was missed', () => {
    const { scan, plugin, beforeEdit, doc, history } = duplicate()
    const req = entry(scan(), 2)
    beforeEdit(() =>
      doc().setFieldValue(JSON.parse(doc().getFieldList())[2].fieldId, '사용자 입력'),
    )
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'stale' })
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '', '사용자 입력'])
    expect(history).toHaveLength(0)
  })
  it('never offers a body field for repair when its signature label cannot be read', () => {
    const { doc, scan, plugin, history } = open()
    doc().insertText(0, 0, 0, '서명: ')
    doc().insertClickHereField(0, 0, 4, '안내', '', '이름', true)
    expect(scan().issues).toMatchObject([{ group: 'personal', editable: false }])
    vi.spyOn(doc(), 'getTextRange').mockImplementation(() => {
      throw new Error('unreadable paragraph')
    })
    const partial = scan('partial')
    expect(partial).toMatchObject({ state: 'partial', issues: [{ editable: false }] })
    expect(plugin.applyFormRepair(entry(partial))).toMatchObject({ status: 'blocked' })
    expect(history).toHaveLength(0)
    expect(plugin.listFields()[0].value).toBe('')
  })
  it('refuses an otherwise valid named field if the paragraph read fails at commit', () => {
    const { doc, scan, plugin, history, beforeEdit } = open()
    doc().insertText(0, 0, 0, '성명: ')
    doc().insertClickHereField(0, 0, 4, '안내', '', '이름', true)
    const review = scan()
    expect(review.issues).toMatchObject([{ label: '이름', editable: true }])
    beforeEdit(() => {
      vi.spyOn(doc(), 'getTextRange').mockImplementation(() => {
        throw new Error('unreadable paragraph')
      })
    })
    expect(plugin.applyFormRepair(entry(review))).toMatchObject({ status: 'blocked' })
    expect(history).toHaveLength(0)
    expect(plugin.listFields()[0].value).toBe('')
  })
  it('does not redirect a cell write when the final table lookup skips a table', () => {
    const { doc, scan, plugin, beforeEdit, history } = open()
    doc().insertText(0, 0, 0, '신청서')
    for (const [i, label] of ['성명 (필수)', '서명 (직접 기입)'].entries()) {
      doc().splitParagraph(0, i, doc().getLogicalLength(0, i))
      doc().pasteHtml(0, i + 1, 0, '<table><tr><td>' + label + '</td><td></td></tr></table>')
    }
    const review = scan()
    expect(review.issues).toMatchObject([
      { editable: true, target: { table: 1 } },
      { group: 'personal', target: { table: 2 } },
    ])
    let reads = 0
    beforeEdit(() => {
      const original = doc().getTableDimensionsByPath.bind(doc())
      vi.spyOn(doc(), 'getTableDimensionsByPath').mockImplementation((sec, para, path) => {
        // The content and layout reads succeed, only the final write plan misses the table.
        if (sec === 0 && para === 1 && JSON.parse(path).length === 1 && ++reads === 3)
          throw new Error('table skipped')
        return original(sec, para, path)
      })
    })
    expect(plugin.applyFormRepair(entry(review))).toMatchObject({ status: 'stale' })
    expect(reads).toBeGreaterThanOrEqual(3)
    expect(history).toHaveLength(0)
    for (const n of [1, 2]) expect(plugin.readTable(n)).toMatchObject({ cells: [{}, { text: '' }] })
  })
  it('rejects a field whose ordinal resolves to another field after reading the labels', () => {
    const { doc, scan, plugin, beforeEdit, history } = duplicate()
    const review = scan()
    let reorder = false
    beforeEdit(() => {
      const read = doc().getTextRange.bind(doc())
      const list = doc().getFieldList.bind(doc())
      vi.spyOn(doc(), 'getTextRange').mockImplementation((...args) => {
        reorder = true
        return read(...args)
      })
      vi.spyOn(doc(), 'getFieldList').mockImplementation(() =>
        reorder ? JSON.stringify(JSON.parse(list()).reverse()) : list(),
      )
    })
    expect(plugin.applyFormRepair(entry(review, 2))).toMatchObject({ status: 'stale' })
    expect(reorder).toBe(true)
    expect(history).toHaveLength(0)
    expect(plugin.listFields().map((f) => f.value)).toEqual(['', '', ''])
  })
  it.each(['hwp', 'hwpx'])(
    'preserves a real answer identical to its guide after reopening %s',
    (format) => {
      const original = open()
      const doc = original.doc()
      doc.insertText(0, 0, 0, '신청지 주소: ')
      doc.insertClickHereField(0, 0, 8, '서울시', '', '주소', true)
      expect(original.scan().issues).toMatchObject([{ editable: true, reasons: ['emptyField'] }])
      expect(original.plugin.fillField(1, '서울시')).toMatchObject({ ok: true })
      const reopened = open(format === 'hwp' ? doc.exportHwp() : doc.exportHwpx())
      expect(JSON.parse(reopened.doc().getFieldList())).toMatchObject([
        { value: '서울시', guide: '서울시', startCharIdx: 8, endCharIdx: 11 },
      ])
      const report = reopened.scan()
      expect(report.issues).toHaveLength(0)
      expect(
        reopened.plugin.applyFormRepair({ ...ref(report), issueId: '1', value: '부산시' }),
      ).toMatchObject({ status: 'stale' })
      expect(reopened.plugin.listFields()[0].value).toBe('서울시')
      expect(reopened.history).toHaveLength(0)
    },
  )
  it('refuses a nonempty value equal to the guide at the last field lookup', () => {
    const { doc, scan, beforeEdit, plugin, history } = open()
    doc().insertText(0, 0, 0, '주소: ')
    doc().insertClickHereField(0, 0, 4, '서울시', '', '이름', true)
    const req = entry(scan(), 0, '부산시')
    const write = vi.spyOn(doc(), 'setFieldValue')
    beforeEdit(() => {
      const list = doc().getFieldList.bind(doc())
      const read = doc().getTextRange.bind(doc())
      let late = false
      vi.spyOn(doc(), 'getTextRange').mockImplementation((...args) => {
        late = true
        return read(...args)
      })
      vi.spyOn(doc(), 'getFieldList').mockImplementation(() => {
        const current = JSON.parse(list())
        if (late) Object.assign(current[0], { value: '서울시', endCharIdx: 7 })
        return JSON.stringify(current)
      })
    })
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'stale' })
    expect(write).not.toHaveBeenCalled()
    expect(history).toHaveLength(0)
  })
  it('distinguishes a failed table read from probing a non-table control or a missing nested object', () => {
    const { doc, scan, plugin } = table()
    expect(scan().state).toBe('ready')
    const dimensions = doc().getTableDimensionsByPath.bind(doc())
    vi.spyOn(doc(), 'getTableDimensionsByPath').mockImplementation((sec, para, path) => {
      if (para === 1 && JSON.parse(path).length === 1)
        throw new Error('unexpected dimensions failure')
      return dimensions(sec, para, path)
    })
    const failed = scan('failed')
    expect(failed.state).toBe('partial')
    for (const area of ['tables', 'layout'])
      expect(failed.coverage).toContainEqual(expect.objectContaining({ area, reason: 'readError' }))
    expect(failed.issues.some((i) => i.editable)).toBe(false)
    expect(plugin.formReviewBaseline()).toMatchObject({
      structureComplete: false,
      layoutComplete: false,
    })
    expect(plugin.checkFormGuard()).toMatchObject({ ok: false })
  })
  it.each(['missing', 'duplicate', 'during cover check'])(
    'prevents repair with %s cell geometry',
    (mode) => {
      const { doc, scan, plugin } = table()
      const boxes = doc().getTableCellBboxesByPath.bind(doc())
      let reads = 0
      vi.spyOn(doc(), 'getTableCellBboxesByPath').mockImplementation((...args) => {
        const original = boxes(...args)
        if (++reads === 1 && mode === 'during cover check') return original
        const data = JSON.parse(original)
        if (mode === 'duplicate') data[1] = data[0]
        else data.splice(1, 1)
        return JSON.stringify(data)
      })
      const result = scan()
      expect(result.state).toBe('partial')
      expect(
        result.coverage.find(
          (c) => c.area === (mode === 'during cover check' ? 'tables' : 'layout'),
        )?.status,
      ).not.toBe('checked')
      expect(result.issues.some((i) => i.editable)).toBe(false)
      expect(plugin.formReviewBaseline().layoutComplete).toBe(false)
    },
  )
  it('rechecks protection inside the transaction even if a change event was missed', () => {
    const { scan, plugin, beforeEdit, doc, history } = table()
    const req = entry(scan())
    beforeEdit(() =>
      doc().setCellPropertiesByPath(
        0,
        1,
        JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]),
        1,
        JSON.stringify({ cellProtect: true }),
      ),
    )
    expect(plugin.applyFormRepair(req)).toMatchObject({ status: 'blocked' })
    expect(history).toHaveLength(0)
  })
})
