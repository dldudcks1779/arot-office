import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { agentPlugin, type AgentPluginHost } from '../studio-plugin/agent-plugin.mjs'
import { describe, expect, it, vi } from 'vitest'
import { createHwpSkill } from '../src/renderer/ai/hwp-skill'
import { createFormReviewSession } from '../src/renderer/check/form-review-session'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import type { AgentFormReviewOptions } from '../studio-plugin/agent-plugin.mjs'

function setup(initial = '신청인 ○○○') {
  const doc = { documentId: 'first', revision: 0, foreign: 0, text: initial }
  const identity = () => ({ documentId: doc.documentId, revision: doc.revision })
  const baseline = vi.fn(async () => ({
    ...identity(),
    pageCount: 1,
    tables: [],
    clips: [],
    structureComplete: true,
    layoutComplete: true,
  }))
  const read = vi.fn(async (q: AgentFormReviewOptions) => ({
    ...identity(),
    source: q.source,
    scanId: q.scanId,
    roundId: q.roundId,
    interrupted: q.interrupted,
    mixedEdits: q.mixedEdits,
    state: 'ready',
    issues: [],
    changes: [],
    coverage: [],
    pages: { before: q.baseline?.pageCount ?? null, after: 2 },
  }))
  function write(text: string) {
    doc.text = text
    doc.revision++
    return {
      ok: true,
      place: { sec: 0, para: 0, offset: 0, length: 1 },
      count: 1,
      name: '소속',
      table: 1,
      inTable: false,
    }
  }
  const bridge = {
    formReviewIdentity: vi.fn(async () => identity()),
    formReviewBaseline: baseline,
    reviewForm: read,
    foreignChanges: vi.fn(async () => doc.foreign),
    documentDigest: vi.fn(async () => doc.text),
    readText: vi.fn(async () => doc.text),
    cutCells: vi.fn<AgentBridge['cutCells']>(async () => []),
    pageCount: vi.fn(async () => (doc.revision ? 2 : 1)),
    replaceText: vi.fn(async (find: string, value: string) => write(doc.text.replace(find, value))),
    replaceAllText: vi.fn(async (find: string, value: string) =>
      write(doc.text.replaceAll(find, value)),
    ),
    replaceSelection: vi.fn(async (segments: { text: string }[], paragraphs: string[]) => ({
      ...write(doc.text.replace(segments[0].text, paragraphs.join('\n'))),
      segments: paragraphs.map((text, para) => ({
        text,
        para,
        sec: 0,
        offset: 0,
        length: text.length,
      })),
    })),
    fillField: vi.fn(async (_field: number, value: string) => write(value)),
    checkBoxes: vi.fn(async () => write('☑')),
    fillCells: vi.fn(async (_table: number, cells: { text: string }[]) => write(cells[0].text)),
    insertParagraphs: vi.fn(
      async (_anchor: string, _occ: unknown, _where: unknown, lines: string[]) =>
        write(doc.text + '\n' + lines.join('\n')),
    ),
  }
  const port = bridge as unknown as AgentBridge
  const session = createFormReviewSession(port)
  const { beginRun, skill, setSelection } = createHwpSkill({
    bridge: port,
    formReview: session,
    label: (key) => key,
    onChange: vi.fn(),
    confirmMemoRemoval: vi.fn(),
  })
  const call = (name: string, input: Record<string, unknown>) =>
    skill.executeTool({ name, id: 'test', input })
  return {
    session,
    doc,
    read,
    bridge,
    baseline,
    call,
    begin: () => beginRun()!,
    skill,
    setSelection,
  }
}

async function setupEngine() {
  const core = dirname(createRequire(import.meta.url).resolve('@rhwp/core'))
  await init({ module_or_path: readFileSync(join(core, 'rhwp_bg.wasm')) })
  const doc = new HwpDocument(readFileSync(join(__dirname, '../src/renderer/assets/blank.hwp')))
  const plugin = agentPlugin.activate({
    read: (fn: (d: HwpDocument) => unknown) => fn(doc),
    transaction: (_label: string, fn: (tx: unknown) => unknown) =>
      fn({ doc: () => doc, deferPagination: () => {} }),
    events: { on: () => {} },
    automation: { execute: () => null },
  } as unknown as AgentPluginHost)
  const bridge = new Proxy({} as AgentBridge, {
    get:
      (_, key: keyof AgentBridge) =>
      async (...args: unknown[]) =>
        (plugin[key] as (...values: unknown[]) => unknown)(...args),
  })
  const session = createFormReviewSession(bridge)
  const app = createHwpSkill({
    bridge,
    formReview: session,
    label: (key) => key,
    onChange: () => {},
    confirmMemoRemoval: vi.fn(),
  })
  return { doc, plugin, app, session }
}
describe('one form review per writing request', () => {
  describe.each([false, true])(
    'paragraph changes after a body answer (interrupted %s)',
    (interrupted) => {
      it.each([
        ['insert before', true],
        ['delete before', true],
        ['delete answer', false],
        ['restore moved answer', false],
      ] as const)('%s', async (action, keep) => {
        const { doc, plugin, app, session } = await setupEngine()
        try {
          for (const [para, text] of ['문서', '안내', '신청인 ○○○', '처리 절차 안내'].entries()) {
            if (para) doc.splitParagraph(0, para - 1, doc.getLogicalLength(0, para - 1))
            doc.insertText(0, para, 0, text)
          }
          const run = app.beginRun()!
          const edit = async (name: string, input: Record<string, unknown>) => {
            expect((await app.skill.executeTool({ id: name, name, input })).mutated).toBe(true)
          }
          await edit('replace_text', { find: '○○○', replace: '김가람' })
          if (action === 'insert before' || action === 'restore moved answer') {
            await edit('insert_paragraphs', {
              anchor: '신청인',
              where: 'before',
              paragraphs: action === 'insert before' ? [''] : ['접수 자료', '작성일'],
            })
            if (action === 'restore moved answer')
              await edit('replace_text', { find: '김가람', replace: '○○○' })
          } else
            await edit('delete_paragraph', {
              find: action === 'delete before' ? '안내' : '신청인',
              occurrence: 1,
            })
          expect(plugin.readText().includes('신청인 김가람')).toBe(keep)
          await run.finish(interrupted)
          if (keep)
            expect(session.getSnapshot().review).toMatchObject({ roundId: run.id, interrupted })
          else expect(session.getSnapshot().review).toBeNull()
        } finally {
          doc.free()
        }
      })
    },
  )
  it('sees a changed answer past the table preview without exposing the tail to the tool', async () => {
    const { doc, plugin, app, session } = await setupEngine()
    try {
      const prefix = '문서 내용'.repeat(65)
      doc.pasteHtml(0, 0, 0, '<table><tr><td>비고</td><td>' + prefix + '이전값</td></tr></table>')
      const read = () =>
        app.skill.executeTool({ name: 'read_table', id: 'list', input: { table: 1 } })
      const digest = () => plugin.formCellDigests(1, [{ row: 1, col: 2 }], false)?.[0]
      const original = digest()
      expect(original).toMatch(/^[0-9a-f]+:\d+$/)
      const before = await read()
      expect(before.output).toContain('문서 내용')
      expect(before.output).not.toContain('이전값')
      const run = app.beginRun()!
      const done = await app.skill.executeTool({
        name: 'fill_cells',
        id: 'fill',
        input: { table: 1, overwrite: true, cells: [{ row: 1, col: 2, text: prefix + '바뀐값' }] },
      })
      expect(done.mutated).toBe(true)
      expect(plugin.readText()).toContain('바뀐값')
      expect(digest()).toMatch(/^[0-9a-f]+:\d+$/)
      expect(digest()).not.toBe(original)
      const after = await read()
      expect(after.output).toBe(before.output)
      expect(after.output).not.toContain('바뀐값')
      expect(after.output).not.toContain(digest())
      await run.finish(false)
      expect(session.getSnapshot().review?.roundId).toBe(run.id)
    } finally {
      doc.free()
    }
  })
  it('reads merged addresses, blanks and missing locations in request order without edits', async () => {
    const { doc, plugin } = await setupEngine()
    try {
      doc.pasteHtml(0, 0, 0, '<table><tr><td colspan="2">이름</td><td></td></tr></table>')
      const before = plugin.documentDigest()
      const result = plugin.formCellDigests(
        1,
        [2, 3, 1, 4].map((col) => ({ row: 1, col })),
        false,
      )
      expect(result).toEqual([expect.any(String), '', expect.any(String), null])
      expect(result?.[0]).toBe(result?.[2])
      expect(plugin.documentDigest()).toBe(before)
    } finally {
      doc.free()
    }
  })
  it('reads an actual HWP body before and after the replacement and keeps the local review out of tool output', async () => {
    const { doc, app, session } = await setupEngine()
    try {
      doc.insertText(0, 0, 0, '신청인 ○○○ / 담당자(필수):')
      const run = app.beginRun()!
      const done = await app.skill.executeTool({
        name: 'replace_text',
        id: '1',
        input: { find: '○○○', replace: '김가람' },
      })
      expect(done.mutated).toBe(true)
      await run.finish(false)
      expect(session.getSnapshot().review).toMatchObject({
        state: 'ready',
        pages: { before: 1, after: 1 },
        roundId: run.id,
      })
      expect(done.output).not.toContain('scanId')
      expect(app.skill.buildContext?.()).not.toContain('scanId')
    } finally {
      doc.free()
    }
  })
  it('does not retarget an active run to a replacement document and invalidates during a late read', async () => {
    const { read, session, call, begin, doc } = setup()
    const run = begin()
    await call('fill_field', { field: 1, value: '대리' })
    doc.documentId = 'next'
    await run.finish()
    expect(read).not.toHaveBeenCalled()
    expect(session.getSnapshot()).toMatchObject({ review: null, running: false })
    await session.scan()
    doc.revision++
    await session.checkRevision()
    expect(session.getSnapshot().review).toMatchObject({ state: 'stale', issues: [], changes: [] })
  })
  it('does not measure read-only requests, shares the initial clipping read, keeps per-edit feedback and checks after the last tool', async () => {
    const { session, bridge, baseline, read, call, begin, skill } = setup()
    const first = begin()
    await call('read_document', {})
    await first.finish(false)
    expect(baseline).not.toHaveBeenCalled()
    const run = begin()
    const changed = await call('replace_text', { find: '신청인', replace: '요청인' })
    expect(changed.output).toContain('Pages 1 -> 2.')
    await call('fill_field', { field: 1, value: '김가람' })
    await call('fill_cells', { table: 1, cells: [{ row: 1, col: 2, text: '홍보부' }] })
    expect(baseline).toHaveBeenCalledTimes(1)
    expect(bridge.cutCells).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    await skill.verifyResponse!('done', [{ name: 'fill_field', ok: true }])
    expect(bridge.cutCells).toHaveBeenCalledTimes(1)
    await Promise.all([run.finish(false), run.finish(true)])
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0][0]).toMatchObject({
      source: 'auto',
      roundId: run.id,
      baseline: { revision: 0 },
      interrupted: false,
    })
    expect(session.getSnapshot().review).toMatchObject({ state: 'ready', roundId: run.id })
  })
  it.each([
    ['신청인 ○○○', '○○○', '김가람', true],
    ['신청인 ○○○', '신청인 ○○○', '신청인 김가람', true],
    ['○ ', '○ ', '○ 활동 내용', true],
    ['소속 (예시) 홍보부', '(예시) 홍보부', '행정실', true],
    ['성명 홍길동', '홍길동', '김가람', true],
    ['주인공 홍길동은', '홍길동', '김가람', false],
    ['기간 YYYY년', 'YYYY', '2026', true],
    ['담당자 OOO', 'OOO', 'XXX', true],
    ['가정통신문', '가정', '학교', false],
    ['신청인 ○○○', '신청인 ○○○', '요청인 ○○○', false],
    ['신청인 ○○○', '신청인 ○○○', '신청인', false],
    ['신청인 ○○○', '○○○', '□□', false],
    ['신청인 ○○○', '○○○', '   ', false],
    ['신청인 ○○○', '○○○', '-', false],
    ['일시:\n  ', '  ', '10시', true],
    ['주제\n  ', '  ', '말하기', false],
    ['협조 요청 문서 제목', '제목', '제목을', false],
    ['지원서 성명 ○○○', '성명 ○○○', '이름 □□', false],
    ['담당자: ○○○ / 기관: □□', '담당자: ○○○ / 기관: □□', '담당자: 김가람 / 기관: □□', true],
    ['담당자: ○○○ / 기관: □□', '담당자: ○○○ / 기관: □□', '신청자: ○○○ / 소속: □□', false],
    ['성명: (예시) 홍길동', '홍길동', '홍가람', true],
    ['신청인 ○○○', '○○', '김가람', true],
  ])('actual response in %s replacing %s with %s', async (initial, find, replace, expected) => {
    const { read, call, begin } = setup(initial)
    const run = begin()
    expect((await call('replace_text', { find, replace })).mutated).toBe(true)
    await run.finish(false)
    expect(read).toHaveBeenCalledTimes(expected ? 1 : 0)
  })
  it('recognizes replace_all with a form example after ordinary uses of the same name', async () => {
    const { read, call, begin } = setup('홍길동의 모험\n성명: 홍길동')
    const run = begin()
    await call('replace_all', { find: '홍길동', replace: '가람' })
    await run.finish(false)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it.each(['', '□□', ' - ', '   '])(
    'does not mistake existing words between repeated marks for an answer when replacing all with %s',
    async (replace) => {
      const { call, read, begin } = setup('작성자 ○○○ 님과 ○○○ 님')
      const run = begin()
      await call('replace_all', { find: '○○○', replace })
      await run.finish()
      expect(read).not.toHaveBeenCalled()
    },
  )
  it.each([
    ['담당자 ○○○ / 부서 ○○○ / 주소 ○○○', '담당자 김가람 / 부서 ○○○ / 주소 서울', 1],
    ['작성자 ○○○ 님과 ○○○ 님', '작성자  님과  님', 0],
    ['작성자 ○○○ 님과 ○○○ 님', '작성자 □□ 님과 □□ 님', 0],
  ])(
    'isolates the individual answer positions in a long replacement %s',
    async (find, replace, count) => {
      const { call, read, begin } = setup(find)
      const run = begin()
      await call('replace_text', { find, replace })
      await run.finish()
      expect(read).toHaveBeenCalledTimes(count)
    },
  )
  it.each([
    ['기존 문장', ['첫 문장', '둘째 문장'], 0],
    ['이름 ○○○', ['이름 김가람', '둘째 문장'], 1],
  ])(
    'only checks the selected paragraphs, not a shifted paragraph after %s',
    async (text, paragraphs, count) => {
      const { setSelection, begin, call, read } = setup(text + '\n성명 ○○○')
      setSelection({
        segments: [{ sec: 0, para: 0, offset: 0, length: text.length, text }],
        inTable: false,
        contiguous: true,
      })
      const run = begin()
      expect((await call('replace_selection', { paragraphs })).mutated).toBe(true)
      await run.finish()
      expect(read).toHaveBeenCalledTimes(count)
    },
  )
  it('detects a response past the summary limit and ignores a placeholder outside the changed text', async () => {
    const prefix = '행사 안내'.repeat(2000)
    const { read, call, begin } = setup(prefix + '\n주소 ○○')
    const ordinary = begin()
    await call('replace_text', { find: '행사 안내', replace: '안내 사항' })
    await ordinary.finish(false)
    expect(read).not.toHaveBeenCalled()
    const filling = begin()
    await call('replace_text', { find: '주소 ○○', replace: '주소 어울림길' })
    await filling.finish(false)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('does not carry the previous tab document into the next run at the same revision', async () => {
    const { read, call, begin, session, doc } = setup()
    const first = begin()
    await call('fill_field', { field: 1, value: '첫 번째' })
    await first.finish()
    doc.documentId = 'second'
    const second = begin()
    await call('fill_field', { field: 1, value: '두 번째' })
    await second.finish()
    expect(read.mock.calls[1][0].baseline?.documentId).toBe('second')
    expect(session.getSnapshot().review?.roundId).toBe(second.id)
  })
  it('discards a before-image when a rejected call is followed by an intervening user change', async () => {
    const { read, call, begin, bridge, doc } = setup()
    const run = begin()
    bridge.fillField.mockRejectedValueOnce(new Error('protected'))
    await call('fill_field', { field: 1, value: '이름' })
    doc.revision++
    doc.foreign++
    await call('fill_field', { field: 1, value: '이름' })
    await run.finish()
    expect(read.mock.calls[0][0].baseline?.revision).toBe(1)
  })
  it('does not infer a form from ordinary paragraph insertion or removing a field value', async () => {
    const { read, call, begin } = setup('제목')
    const run = begin()
    await call('insert_paragraphs', { anchor: '제목', where: 'after', paragraphs: ['내용'] })
    await call('fill_field', { field: 1, value: '' })
    await run.finish(false)
    expect(read).not.toHaveBeenCalled()
  })
  it('checks successful changes on stop and records interleaving, not the text of local edits', async () => {
    const { read, doc, call, begin } = setup()
    const run = begin()
    await call('check_boxes', { table: 1, cells: [{ row: 1, col: 1 }] })
    doc.foreign++
    doc.revision++
    await run.finish(true)
    expect(read.mock.calls[0][0]).toMatchObject({ mixedEdits: true, interrupted: true })
    expect(JSON.stringify(read.mock.calls)).not.toContain(doc.text)
  })
  it('retains the active baseline through ordinary editing, no-op, rejected writes, manual and local checks', async () => {
    const { session, read, call, begin, bridge } = setup()
    const run = begin()
    await call('fill_field', { field: 1, value: '가람' })
    await run.finish(false)
    const second = begin()
    await call('replace_text', { find: '가람', replace: '하늘' })
    expect(session.getSnapshot().review?.state).toBe('stale')
    await call('fill_field', { field: 1, value: '하늘' })
    bridge.fillField.mockRejectedValueOnce(new Error('locked'))
    await call('fill_field', { field: 1, value: '바람' })
    await second.finish(true)
    expect(read).toHaveBeenCalledTimes(1)
    await session.scan('manual')
    await session.scan('repair')
    expect(read.mock.calls[2][0]).toMatchObject({
      roundId: run.id,
      source: 'repair',
      baseline: { revision: 0 },
    })
    const third = begin()
    await call('fill_field', { field: 1, value: '대리' })
    await third.finish(false)
    expect(read.mock.calls[3][0]).toMatchObject({ roundId: third.id, baseline: { revision: 3 } })
  })
  it('does not synthesize a new original on baseline failure or review an undone partial write', async () => {
    const { doc, baseline, call, read, begin } = setup('성명')
    baseline.mockRejectedValueOnce(new Error('unavailable'))
    const run = begin()
    expect((await call('fill_field', { field: 1, value: '가람' })).mutated).toBe(true)
    await run.finish(false)
    expect(read.mock.calls[0][0].baseline).toBeNull()
    const second = begin()
    await call('fill_field', { field: 1, value: '하늘' })
    doc.text = '가람'
    doc.revision++
    await second.finish(true)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('does not promote an unchanged answer next to a removed answer into a fresh round', async () => {
    const { bridge, doc, call, begin, read } = setup('가람/서울')
    Object.assign(bridge, {
      formCellDigests: async (_table: number, cells: { col: number }[]) =>
        cells.map((c) => doc.text.split('/')[c.col - 1]),
    })
    bridge.fillCells.mockImplementationOnce(async (table, cells) => {
      doc.text = cells.map((c) => c.text).join('/')
      doc.revision++
      return {
        ok: true,
        count: 2,
        table,
        name: '',
        inTable: true,
        place: { sec: 0, para: 0, offset: 0, length: 1 },
      }
    })
    const run = begin()
    await call('fill_cells', {
      table: 1,
      overwrite: true,
      cells: [
        { row: 1, col: 1, text: '가람' },
        { row: 1, col: 2, text: '' },
      ],
    })
    await run.finish()
    expect(read).not.toHaveBeenCalled()
  })
  it.each([true, false])(
    'does not review reverted answers even though a spelling correction remains on the same line (interrupted %s)',
    async (interrupted) => {
      const { call, begin, read } = setup('교정전 / 신청인 ○○○')
      const run = begin()
      await call('replace_text', { find: '교정전', replace: '교정 후' })
      await call('replace_text', { find: '신청인 ○○○', replace: '신청인 가람' })
      await call('replace_text', { find: '신청인 가람', replace: '신청인 ○○○' })
      await run.finish(interrupted)
      expect(read).not.toHaveBeenCalled()
    },
  )
  it('retains the active round after an interrupted field edit gets restored, with unrelated edits still present', async () => {
    const { call, begin, bridge, doc, session, read } = setup('어제')
    const first = begin()
    await call('fill_field', { field: 1, value: '이전 값' })
    await first.finish()
    Object.assign(bridge, { listFields: async () => [{ field: 1, value: doc.text }] })
    const run = begin()
    await call('replace_text', { find: '이전 값', replace: '교정 후' })
    await call('fill_field', { field: 1, value: '대리' })
    await call('fill_field', { field: 1, value: '교정 후' })
    await run.finish(true)
    expect(read).toHaveBeenCalledTimes(1)
    await session.scan()
    expect(read.mock.calls[1][0].roundId).toBe(first.id)
  })
  it('keeps the independent clipping check for a partial layout and never reuses a stale completed result', async () => {
    const { bridge, call, session, read, begin, baseline, skill } = setup()
    const snap = await baseline.getMockImplementation()!()
    baseline.mockResolvedValueOnce({ ...snap, layoutComplete: false })
    const run = begin()
    await call('fill_cells', { table: 1, cells: [{ row: 1, col: 1, text: '길게 적은 내용' }] })
    expect(bridge.cutCells).toHaveBeenCalledTimes(1)
    bridge.cutCells.mockResolvedValueOnce([{ table: 1, row: 1, col: 1 }])
    expect(await skill.verifyResponse!('done', [{ name: 'fill_cells', ok: true }])).toContain(
      '(0 -> 1)',
    )
    await run.finish(false)
    const previous = session.getSnapshot().review!
    const native = read.getMockImplementation()!
    read.mockImplementationOnce(async (q) => ({ ...(await native(q)), scanId: previous.scanId }))
    await session.scan()
    expect(session.getSnapshot().review?.state).toBe('stale')
  })
  it('drops results racing a later scan, an edit, a document replacement or tab disposal', async () => {
    const { session, read, doc } = setup()
    const nativeRead = read.getMockImplementation()!
    let release!: () => void
    const delayed = () => {
      const block = new Promise<void>((resolve) => {
        release = resolve
      })
      read.mockImplementationOnce(async (q) => {
        const result = await nativeRead(q)
        await block
        return result
      })
      return session.scan('manual')
    }
    const first = delayed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await session.scan('manual')
    const latest = session.getSnapshot().review
    release()
    await first
    expect(session.getSnapshot().review).toBe(latest)
    expect(latest).toMatchObject({ roundId: null, source: 'manual' })
    const second = delayed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3))
    doc.revision++
    release()
    await second
    expect(session.getSnapshot().review?.state).toBe('stale')
    await session.scan('manual')
    const third = delayed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(5))
    doc.documentId = 'different'
    release()
    await third
    expect(session.getSnapshot().review).toBeNull()
    const last = delayed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(6))
    session.reset()
    release()
    await last
    expect(session.getSnapshot().review).toBeNull()
  })
  it('retains an interrupted edit whose completion arrives during the stop callback', async () => {
    const { bridge, begin, read, call } = setup()
    let release!: () => void
    const block = new Promise<void>((resolve) => {
      release = resolve
    })
    const write = bridge.fillField.getMockImplementation()!
    bridge.fillField.mockImplementationOnce(async (...args) => {
      await block
      return write(...args)
    })
    const run = begin()
    const pending = call('fill_field', { field: 1, value: '가람' })
    await vi.waitFor(() => expect(bridge.fillField).toHaveBeenCalled())
    const finishing = run.finish(true)
    release()
    await Promise.all([pending, finishing])
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0][0].interrupted).toBe(true)
  })
  it('reports scan failure separately and retires the old summary on document replacement', async () => {
    const { session, read, doc, call, begin } = setup()
    read.mockRejectedValueOnce(new Error('private'))
    const run = begin()
    await call('fill_field', { field: 1, value: '가람' })
    await run.finish(false)
    expect(session.getSnapshot().review).toMatchObject({ state: 'failed', roundId: run.id })
    expect(JSON.stringify(session.getSnapshot())).not.toContain('private')
    doc.documentId = 'other'
    await session.checkRevision()
    expect(session.getSnapshot().review).toBeNull()
    await session.scan('manual')
    expect(read.mock.calls[1][0]).toMatchObject({ roundId: null, baseline: null })
  })
})
