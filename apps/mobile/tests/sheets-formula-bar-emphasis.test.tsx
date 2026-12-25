// The formula bar grows while a cell is edited (spec B4): the grid host carries
// the emphasis marker only while the keyboard bar is up, and the formula bar
// editor document shows its text at the body size through its document style.
// That size is display only: it must not reach the cell's value or style, nor
// the editor body that becomes the cell's text.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CommandType,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type DocumentDataModel,
  type IDocumentData,
} from '@univerjs/core'
import { RichTextEditingMutation } from '@univerjs/docs'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import sheetsEnUS from '@univerjs/sheets/locale/en-US'
import '@univerjs/sheets/facade'
import { FormulaKeyboardBar } from '../src/renderer/editors/sheets/grid/FormulaKeyboardBar'
import {
  FORMULA_BAR_EMPHASIS_ATTR,
  bodyTextPoints,
  emphasizeFormulaBar,
} from '../src/renderer/editors/sheets/grid/formulaBarEmphasis'
import type { MobileGrid } from '../src/renderer/editors/sheets/grid/mobileGrid'

const disposers: Array<() => void> = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  document.body.innerHTML = ''
})

/** A real core + sheets Univer with the formula bar editor document, no canvas. */
function bootFormulaBar() {
  const univer = new Univer({
    logLevel: LogLevel.SILENT,
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: sheetsEnUS },
  })
  univer.registerPlugin(UniverSheetsPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const workbook = univerAPI.createWorkbook({
    sheetOrder: ['s1'],
    sheets: { s1: { id: 's1', cellData: { 0: { 0: { v: 'hello', s: { fs: 10 } } } } } },
  })
  const sheet = workbook.getActiveSheet()
  const formulaDoc: IDocumentData = {
    id: DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
    body: {
      dataStream: 'hello\r\n',
      textRuns: [{ st: 0, ed: 5, ts: { fs: 10 } }],
      paragraphs: [{ startIndex: 5 }],
    },
    documentStyle: { pageSize: { width: 300, height: Infinity } },
  }
  univer.createUnit(UniverInstanceType.UNIVER_DOC, formulaDoc)
  const injector = univer.__getInjector()
  const commands = injector.get(ICommandService)
  // The docs plugin owns this mutation; a stand-in fires the same command id.
  commands.registerCommand({
    id: RichTextEditingMutation.id,
    type: CommandType.MUTATION,
    handler: () => true,
  })
  const element = document.createElement('div')
  element.className = 'm-sheets-grid-host'
  document.body.appendChild(element)
  const grid = {
    element,
    runtime: { univer, univerAPI },
    typing: () => false,
  } as unknown as MobileGrid
  const doc = () =>
    injector
      .get(IUniverInstanceService)
      .getUnit<DocumentDataModel>(
        DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
        UniverInstanceType.UNIVER_DOC,
      )!
  disposers.push(() => univer.dispose())
  return { univer, grid, element, sheet, commands, doc }
}

describe('bodyTextPoints', () => {
  it('turns the body text token into points and falls back to 16 px', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    expect(bodyTextPoints(host)).toBe(12)
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockReturnValue({ fontSize: '20px' } as CSSStyleDeclaration)
    try {
      expect(bodyTextPoints(host)).toBe(15)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('emphasizeFormulaBar', () => {
  it('marks the grid host and sets the body size on the formula bar document only while on', () => {
    const { grid, element, doc } = bootFormulaBar()
    expect(element.hasAttribute(FORMULA_BAR_EMPHASIS_ATTR)).toBe(false)

    const emphasis = emphasizeFormulaBar(grid)
    expect(element.hasAttribute(FORMULA_BAR_EMPHASIS_ATTR)).toBe(true)
    expect(doc().getSnapshot().documentStyle.textStyle?.fs).toBe(12)

    emphasis.dispose()
    expect(element.hasAttribute(FORMULA_BAR_EMPHASIS_ATTR)).toBe(false)
    expect(doc().getSnapshot().documentStyle.textStyle).toBeUndefined()
  })

  it('puts the size back when the editor sync swaps in its shared style, and takes it off again', () => {
    const { grid, commands, doc } = bootFormulaBar()
    const emphasis = emphasizeFormulaBar(grid)
    // What the sheets editor sync does on every formula bar edit: the shared style object comes back.
    const shared: Record<string, unknown> = { marginTop: 5, marginBottom: 5 }
    doc().getSnapshot().documentStyle = shared as never
    commands.syncExecuteCommand(RichTextEditingMutation.id, {
      unitId: DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
    })
    expect(doc().getSnapshot().documentStyle).toBe(shared)
    expect((shared.textStyle as { fs?: number } | undefined)?.fs).toBe(12)

    emphasis.dispose()
    expect(shared.textStyle).toBeUndefined()
    expect(shared).toEqual({ marginTop: 5, marginBottom: 5 })
  })

  it('ignores edits of other documents', () => {
    const { grid, commands, doc } = bootFormulaBar()
    const emphasis = emphasizeFormulaBar(grid)
    const shared: Record<string, unknown> = {}
    doc().getSnapshot().documentStyle = shared as never
    commands.syncExecuteCommand(RichTextEditingMutation.id, { unitId: 'some-other-doc' })
    expect(shared.textStyle).toBeUndefined()
    emphasis.dispose()
  })

  it('leaves the cell value, the cell style and the editor body as they were', () => {
    const { grid, sheet, commands, doc } = bootFormulaBar()
    const cellBefore = structuredClone(sheet.getRange('A1').getCellData())
    const bodyBefore = structuredClone(doc().getBody())

    const emphasis = emphasizeFormulaBar(grid)
    commands.syncExecuteCommand(RichTextEditingMutation.id, {
      unitId: DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
    })
    expect(doc().getBody()).toEqual(bodyBefore)
    expect(sheet.getRange('A1').getCellData()).toEqual(cellBefore)
    expect(sheet.getRange('A1').getValue()).toBe('hello')
    emphasis.dispose()

    expect(doc().getBody()).toEqual(bodyBefore)
    expect(sheet.getRange('A1').getCellData()).toEqual(cellBefore)
  })

  it('stops listening after it is disposed', () => {
    const { grid, commands, doc } = bootFormulaBar()
    emphasizeFormulaBar(grid).dispose()
    const shared: Record<string, unknown> = {}
    doc().getSnapshot().documentStyle = shared as never
    commands.syncExecuteCommand(RichTextEditingMutation.id, {
      unitId: DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
    })
    expect(shared.textStyle).toBeUndefined()
  })
})

describe('the keyboard bar and the emphasis', () => {
  let root: Root | null = null

  it('marks the grid host while it is up and unmarks it after confirm or cancel closes it', () => {
    const { grid, element, doc } = bootFormulaBar()
    const host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    disposers.push(() => act(() => root?.unmount()))

    // The grid view mounts the bar when the cell editor opens ...
    act(() => root!.render(<FormulaKeyboardBar grid={grid} lang="ko" />))
    expect(element.hasAttribute(FORMULA_BAR_EMPHASIS_ATTR)).toBe(true)
    expect(doc().getSnapshot().documentStyle.textStyle?.fs).toBe(12)

    // ... and drops it when editing ends (confirm, cancel or another cell).
    act(() => root!.render(<></>))
    expect(element.hasAttribute(FORMULA_BAR_EMPHASIS_ATTR)).toBe(false)
    expect(doc().getSnapshot().documentStyle.textStyle).toBeUndefined()
  })
})
