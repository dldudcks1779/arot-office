/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiSettings } from '@genoffice/ai-provider/browser'
import type { ChangePlan } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { useAiInlineQuestions, type AiInlineQuestions } from '@genoffice/ui'
import {
  confirmNonEmptySheetDeletes,
  findNonEmptyDeleteTargets,
  type DeleteSheetConfirmRequest,
  type NonEmptySheetDeleteTarget,
} from '../src/renderer/ai/sheet-delete-guard'
import { DeleteSheetConfirmCard } from '../src/renderer/ai/DeleteSheetConfirmCard'
import { AiChatPanel, type AiPanelSubscription } from '../src/renderer/ai/AiChatPanel'
import {
  executeWorkbookTool,
  isFormattingOnlyBatch,
  type ActiveSheetInfo,
  type SheetsSkillDeps,
} from '../src/renderer/ai/tools'
import { createWorkbookSkill } from '../src/renderer/ai/workbook-skill'

function call(name: string, input: Record<string, unknown>) {
  return { id: 'call-1', name, input }
}

const SAMPLE_PLAN: ChangePlan = {
  transactionId: 'agent-1',
  baseRevision: 0,
  cellChanges: [],
  sheetRenames: [],
  structuralChanges: [
    {
      op: { op: 'delete_sheet', sheetId: 'sheet-2' },
      label: 'Delete sheet Summary',
    },
  ],
  formatChanges: [],
  warnings: [],
}

function fakeDeps(overrides: Partial<SheetsSkillDeps> = {}): SheetsSkillDeps {
  const info: ActiveSheetInfo = {
    mode: 'demo',
    sheetId: 'sheet-1',
    sheetName: 'Sheet1',
    revision: 0,
    knownAddresses: ['A1'],
    sheets: [
      { id: 'sheet-1', name: 'Sheet1' },
      { id: 'sheet-2', name: 'Summary' },
      { id: 'sheet-3', name: 'EmptySheet' },
    ],
  }
  return {
    getActiveSheetInfo: () => info,
    readCells: () => ({}),
    readFormats: () => ({}),
    readSheetFeatures: () => 'Feature state',
    findCells: () => ({ matches: [], truncated: false, incompleteSheets: [] }),
    selectRange: () => ({ ok: true, sheetName: 'Sheet1' }),
    tracePrecedents: () => ({ refs: [] }),
    traceDependents: () => ({ dependents: [], truncated: false, incompleteSheets: [] }),
    proposeOperations: vi.fn().mockReturnValue({ ok: true, plan: SAMPLE_PLAN }),
    ...overrides,
  }
}

const subscription: AiPanelSubscription = {
  settings: null as AiSettings | null,
  statuses: {},
  connectChoice: null,
  connectAttention: 0,
  noticeDue: false,
  admitQueued: () => true,
  busy: false,
  actions: {
    onInstall: vi.fn(),
    onLogin: vi.fn(),
    onRecheck: vi.fn(),
    onAcceptMetered: vi.fn(),
    onOpenInstallHelp: vi.fn(),
  },
  refresh: vi.fn(),
  usage: [],
  inputTruncated: false,
  onDismissTruncated: vi.fn(),
  onAcknowledgeNotice: vi.fn(),
  onContinueWith: vi.fn(),
}

describe('findNonEmptyDeleteTargets', () => {
  it('passes through when batch has no delete_sheet ops or only empty sheets', () => {
    const inspect = vi.fn((sheetId: string) =>
      sheetId === 'sheet-3' ? { sheetName: 'EmptySheet', cellCount: 0, visualCount: 0 } : null,
    )
    expect(
      findNonEmptyDeleteTargets(
        [{ op: 'set_cell', sheetId: 'sheet-1', address: 'A1', value: 1 }],
        inspect,
      ),
    ).toEqual([])
    expect(
      findNonEmptyDeleteTargets([{ op: 'delete_sheet', sheetId: 'sheet-3' }], inspect),
    ).toEqual([])
  })

  it('flags sheets with non-empty cells or visual objects and deduplicates sheetIds', () => {
    const inspect = (sheetId: string) => {
      if (sheetId === 'sheet-1') return { sheetName: 'Data', cellCount: 12, visualCount: 0 }
      if (sheetId === 'sheet-2') return { sheetName: 'ChartOnly', cellCount: 0, visualCount: 2 }
      if (sheetId === 'sheet-3') return { sheetName: 'Blank', cellCount: 0, visualCount: 0 }
      return null
    }
    const targets = findNonEmptyDeleteTargets(
      [
        { op: 'delete_sheet', sheetId: 'sheet-1' },
        { op: 'delete_sheet', sheetId: 'sheet-1' },
        { op: 'delete_sheet', sheetId: 'sheet-2' },
        { op: 'delete_sheet', sheetId: 'sheet-3' },
        { op: 'delete_sheet', sheetId: 'missing' },
      ],
      inspect,
    )
    expect(targets).toEqual([
      { sheetId: 'sheet-1', sheetName: 'Data', cellCount: 12, visualCount: 0 },
      { sheetId: 'sheet-2', sheetName: 'ChartOnly', cellCount: 0, visualCount: 2 },
    ])
  })
})

describe('confirmNonEmptySheetDeletes', () => {
  const TARGETS: readonly NonEmptySheetDeleteTarget[] = [
    { sheetId: 'sheet-2', sheetName: 'Summary', cellCount: 5, visualCount: 1 },
  ]

  it('approves immediately without asking when there are no targets', async () => {
    const askConfirm = vi.fn().mockResolvedValue(false)
    await expect(confirmNonEmptySheetDeletes([], askConfirm)).resolves.toBe(true)
    expect(askConfirm).not.toHaveBeenCalled()
  })

  it('declines immediately when signal is already aborted or aborts mid-wait', async () => {
    const preAborted = new AbortController()
    preAborted.abort()
    const askNeverCalled = vi.fn().mockResolvedValue(true)
    await expect(
      confirmNonEmptySheetDeletes(TARGETS, askNeverCalled, preAborted.signal),
    ).resolves.toBe(false)
    expect(askNeverCalled).not.toHaveBeenCalled()

    const midRun = new AbortController()
    const pendingAsk = vi.fn(() => new Promise<boolean>(() => {}))
    const promise = confirmNonEmptySheetDeletes(TARGETS, pendingAsk, midRun.signal)
    midRun.abort()
    await expect(promise).resolves.toBe(false)
    expect(pendingAsk).toHaveBeenCalledOnce()
  })
})

describe('propose_operations delete_sheet guard', () => {
  it('applies empty sheet deletion without requesting confirmation', () => {
    const proposeOperations = vi.fn().mockReturnValue({ ok: true, plan: SAMPLE_PLAN })
    const confirmSheetDelete = vi.fn().mockResolvedValue(false)
    const deps = fakeDeps({
      proposeOperations,
      inspectSheetForDelete: () => ({ sheetName: 'EmptySheet', cellCount: 0, visualCount: 0 }),
      confirmSheetDelete,
    })
    const result = executeWorkbookTool(
      call('propose_operations', {
        operations: [{ op: 'delete_sheet', sheetId: 'sheet-3' }],
        summary: 'Delete empty sheet',
      }),
      deps,
    )
    expect(result).not.toBeInstanceOf(Promise)
    expect(confirmSheetDelete).not.toHaveBeenCalled()
    expect(proposeOperations).toHaveBeenCalledOnce()
  })

  it('rejects the whole batch when the user declines deleting a non-empty sheet', async () => {
    const proposeOperations = vi.fn().mockReturnValue({ ok: true, plan: SAMPLE_PLAN })
    const confirmSheetDelete = vi.fn().mockResolvedValue(false)
    const deps = fakeDeps({
      proposeOperations,
      inspectSheetForDelete: (id) =>
        id === 'sheet-2' ? { sheetName: 'Summary', cellCount: 25, visualCount: 1 } : null,
      confirmSheetDelete,
    })
    const result = await executeWorkbookTool(
      call('propose_operations', {
        operations: [{ op: 'delete_sheet', sheetId: 'sheet-2' }],
        summary: 'Remove Summary',
      }),
      deps,
    )
    expect(confirmSheetDelete).toHaveBeenCalledWith(
      [{ sheetId: 'sheet-2', sheetName: 'Summary', cellCount: 25, visualCount: 1 }],
      undefined,
    )
    expect(proposeOperations).not.toHaveBeenCalled()
    expect(result.isError).toBe(true)
    expect(result.mutated).toBe(false)
    expect(result.output).toBe(
      "User declined deleting non-empty sheet 'Summary'. Batch rejected; keep the sheet and re-plan without deleting it.",
    )
  })

  it('applies the batch when the user approves deleting a non-empty sheet', async () => {
    const proposeOperations = vi.fn().mockReturnValue({ ok: true, plan: SAMPLE_PLAN })
    const confirmSheetDelete = vi.fn().mockResolvedValue(true)
    const deps = fakeDeps({
      proposeOperations,
      inspectSheetForDelete: () => ({ sheetName: 'Summary', cellCount: 25, visualCount: 0 }),
      confirmSheetDelete,
    })
    const result = await executeWorkbookTool(
      call('propose_operations', {
        operations: [{ op: 'delete_sheet', sheetId: 'sheet-2' }],
        summary: 'Remove Summary',
      }),
      deps,
    )
    expect(proposeOperations).toHaveBeenCalledOnce()
    expect(result.isError).toBeUndefined()
    expect(result.mutated).toBe(true)
    expect(result.substantive).toBe(true)
  })

  it('forwards AbortSignal through createWorkbookSkill and rejects on stop', async () => {
    const controller = new AbortController()
    const proposeOperations = vi.fn().mockReturnValue({ ok: true, plan: SAMPLE_PLAN })
    const skill = createWorkbookSkill(
      fakeDeps({
        proposeOperations,
        inspectSheetForDelete: () => ({ sheetName: 'Summary', cellCount: 3, visualCount: 0 }),
        confirmSheetDelete: () => new Promise<boolean>(() => {}),
      }),
    )
    const pending = skill.executeTool(
      call('propose_operations', {
        operations: [{ op: 'delete_sheet', sheetId: 'sheet-2' }],
        summary: 'Remove Summary',
      }),
      controller.signal,
    )
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(proposeOperations).not.toHaveBeenCalled()
  })
})

describe('find_cells anti-fabrication warning and substantive batch classification', () => {
  it('warns against fabricating data when find_cells returns 0 matches', () => {
    const result = executeWorkbookTool(call('find_cells', { query: 'missing-key' }), fakeDeps())
    expect(result).not.toBeInstanceOf(Promise)
    if (result instanceof Promise) return
    expect(result.isError).toBeUndefined()
    expect(result.output).toContain(
      'No matching cells found. Do NOT fabricate placeholder or assumed data — check other sheets with get_workbook_context or ask the user via ask_questions.',
    )
  })

  it('preserves the scan-budget message on truncated 0-match searches while still warning', () => {
    const result = executeWorkbookTool(
      call('find_cells', { query: 'missing-key' }),
      fakeDeps({
        findCells: () => ({ matches: [], truncated: true, incompleteSheets: [] }),
      }),
    )
    expect(result).not.toBeInstanceOf(Promise)
    if (result instanceof Promise) return
    expect(result.output).toContain('stopped at the scan budget')
    expect(result.output).toContain('Do NOT fabricate placeholder or assumed data')
  })

  it('marks formatting-only batches substantive: false and content batches substantive: true', () => {
    expect(
      isFormattingOnlyBatch([
        { op: 'format_range', sheetId: 'sheet-1', range: 'A1:B2', format: { bold: true } },
        { op: 'set_col_width', sheetId: 'sheet-1', column: 'A', count: 1, widthPx: 140 },
        { op: 'set_row_height', sheetId: 'sheet-1', row: 1, count: 1, heightPoints: 28 },
        { op: 'set_freeze', sheetId: 'sheet-1', rows: 1, columns: 0 },
        { op: 'set_page_setup', sheetId: 'sheet-1', orientation: 'landscape' },
      ]),
    ).toBe(true)

    expect(
      isFormattingOnlyBatch([
        { op: 'format_range', sheetId: 'sheet-1', range: 'A1:B2', format: { bold: true } },
        { op: 'set_cell', sheetId: 'sheet-1', address: 'A1', value: 'Header' },
      ]),
    ).toBe(false)

    const formatResult = executeWorkbookTool(
      call('propose_operations', {
        operations: [
          { op: 'format_range', sheetId: 'sheet-1', range: 'A1:B2', format: { bold: true } },
          { op: 'set_col_width', sheetId: 'sheet-1', column: 'A', widthPx: 120 },
        ],
        summary: 'Format headers',
      }),
      fakeDeps(),
    )
    expect(formatResult).not.toBeInstanceOf(Promise)
    if (!(formatResult instanceof Promise)) {
      expect(formatResult.mutated).toBe(true)
      expect(formatResult.substantive).toBe(false)
    }

    const dataResult = executeWorkbookTool(
      call('propose_operations', {
        operations: [{ op: 'set_cell', sheetId: 'sheet-1', address: 'A1', value: 42 }],
        summary: 'Set A1',
      }),
      fakeDeps(),
    )
    expect(dataResult).not.toBeInstanceOf(Promise)
    if (!(dataResult instanceof Promise)) {
      expect(dataResult.mutated).toBe(true)
      expect(dataResult.substantive).toBe(true)
    }
  })
})

describe('DeleteSheetConfirmCard and AiChatPanel integration', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    Element.prototype.scrollTo = () => undefined
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('renders localized delete confirmation copy and resolves on Approve, Cancel, or Escape', () => {
    const onResolve = vi.fn()
    const request: DeleteSheetConfirmRequest = {
      targets: [
        { sheetId: 'sheet-2', sheetName: 'Sales', cellCount: 40, visualCount: 2 },
        { sheetId: 'sheet-3', sheetName: 'Charts', cellCount: 0, visualCount: 3 },
      ],
    }
    act(() =>
      root.render(createElement(DeleteSheetConfirmCard, { lang: 'ko', request, onResolve })),
    )
    const card = host.querySelector<HTMLElement>('[data-testid="ai-delete-sheet-confirm-card"]')!
    expect(card).not.toBeNull()
    expect(card.textContent).toContain('시트 삭제 확인')
    expect(card.textContent).toContain('Sales, Charts')
    expect(card.textContent).toContain('40')
    expect(card.textContent).toContain('5')

    act(() => card.querySelector<HTMLButtonElement>('[data-action="approve"]')!.click())
    expect(onResolve).toHaveBeenLastCalledWith(true)

    act(() => card.querySelector<HTMLButtonElement>('[data-action="cancel"]')!.click())
    expect(onResolve).toHaveBeenLastCalledWith(false)

    act(() => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onResolve).toHaveBeenCalledTimes(3)
    expect(onResolve).toHaveBeenLastCalledWith(false)
  })

  it('renders in AiChatPanel independently even after ask_questions used its 1-per-run quota', async () => {
    let questionsApi: AiInlineQuestions | null = null
    const onResolveDeleteConfirm = vi.fn()
    const pendingDeleteConfirm: DeleteSheetConfirmRequest = {
      targets: [{ sheetId: 'sheet-2', sheetName: 'Summary', cellCount: 10, visualCount: 1 }],
    }

    function Harness() {
      const inlineQuestions = useAiInlineQuestions()
      questionsApi = inlineQuestions
      return createElement(AiChatPanel, {
        isOpen: true,
        hasContent: true,
        chat: [{ role: 'assistant', text: '', tools: [], streaming: true }],
        attachments: [],
        attachNotice: null,
        onPickAttachments: () => undefined,
        onAddAttachmentPaths: () => undefined,
        onAddPastedImage: () => undefined,
        onRemoveAttachment: () => undefined,
        prompt: '',
        preview: null,
        aiBusy: true,
        subscription,
        onPromptChange: () => undefined,
        onSend: () => undefined,
        onStop: () => undefined,
        onNewChat: () => undefined,
        onRevertChanges: async () => undefined,
        onClearMarks: () => undefined,
        scopeRange: null,
        scopeColumns: null,
        scopeLocked: false,
        onScopeDismiss: () => undefined,
        onCitation: () => undefined,
        onExpand: () => undefined,
        onCollapse: () => undefined,
        inlineQuestions,
        pendingDeleteConfirm,
        onResolveDeleteConfirm,
      })
    }

    act(() => root.render(createElement(Harness)))

    // Exhaust ask_questions' 1-per-run limit first
    let q1: ReturnType<AiInlineQuestions['askQuestionsSkill']['executeTool']>
    act(() => {
      q1 = questionsApi!.askQuestionsSkill.executeTool({
        id: 'q-1',
        name: 'ask_questions',
        input: {
          version: '1.0',
          createSurface: {
            surfaceId: 's1',
            catalogId: 'ieumoffice.com:question-card/v1',
            components: [
              { id: 'root', component: 'Column', children: ['c'] },
              {
                id: 'c',
                component: 'ChoicePicker',
                label: 'Pick',
                variant: 'mutuallyExclusive',
                options: [{ label: 'A', value: 'a' }],
                value: { '@path': '/c' },
              },
            ],
            dataModel: { c: [] },
          },
        },
      })
    })
    act(() => questionsApi!.skipToolCard())
    await q1!

    // A second ask_questions in the same run is rejected by the 1-per-run quota
    const q2 = await questionsApi!.askQuestionsSkill.executeTool({
      id: 'q-2',
      name: 'ask_questions',
      input: {
        version: '1.0',
        createSurface: {
          surfaceId: 's2',
          catalogId: 'ieumoffice.com:question-card/v1',
          components: [],
        },
      },
    })
    expect(q2.isError).toBe(true)

    // Meanwhile the dedicated delete confirmation card is still visible and interactive
    const deleteCard = host.querySelector<HTMLElement>(
      '[data-testid="ai-delete-sheet-confirm-card"]',
    )
    expect(deleteCard).not.toBeNull()
    act(() => deleteCard!.querySelector<HTMLButtonElement>('[data-action="approve"]')!.click())
    expect(onResolveDeleteConfirm).toHaveBeenCalledExactlyOnceWith(true)
  })
})
