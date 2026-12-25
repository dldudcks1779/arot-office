/**
 * The studio's own table commands on a table inside a cell or a text box, through the services
 * nestedTableCommand hands them, on the real engine. Since rhwp-studio v0.9.3 those commands name
 * the inner table by its path (upstream #9146) while the app's own still name it by the outer
 * numbers, and both settle the caret in one place (settleCaret in hancom-keys.mjs): the caret has
 * to end in the right cell whichever way the command went, and the tables above stay as they are.
 *
 * Runs only where a build has fetched the studio: its table.ts and cursor.ts are used as built,
 * patches included. The dialogs are stand-ins.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'
import * as hancomKeys from '../studio-plugin/hancom-keys.mjs'
import * as headerFooterCells from '../studio-plugin/header-footer-cells.mjs'
import * as textboxEdit from '../studio-plugin/textbox-edit.mjs'

const require = createRequire(import.meta.url)
const CORE = dirname(require.resolve('@rhwp/core'))
const { rhwp } = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'))
const SRC = join(
  __dirname,
  '..',
  'node_modules',
  '.cache',
  'rhwp-studio',
  rhwp.tag,
  'rhwp-studio',
  'src',
)

interface Step {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}
interface Position {
  sectionIndex: number
  parentParaIndex?: number
  cellIndex?: number
  cellPath?: Step[]
  isTextBox?: boolean
}
interface Cursor {
  moveTo(pos: object): void
  getPosition(): Position
  enterCellSelectionMode(): boolean
  advanceCellSelectionPhase(): void
  expandCellSelection(rows: number, cols: number): void
}
interface Command {
  id: string
  execute(services: unknown): void
}

const step = (controlIndex: number, cellIndex = 0, cellParaIndex = 0): Step => ({
  controlIndex,
  cellIndex,
  cellParaIndex,
})

/** What the split dialog answers when the command opens it. */
let splitInto: [rows: number, cols: number] = [1, 2]
let studio: {
  commands: Map<string, Command>
  CursorState: new (wasm: unknown) => Cursor
}

/** The studio's modules the table commands and the caret need, patched as the build does. */
function loadStudio(): typeof studio {
  const modules: Record<string, unknown> = {
    [hancomKeys.HANCOM_KEYS_MODULE]: hancomKeys,
    [headerFooterCells.HEADER_FOOTER_CELLS_MODULE]: headerFooterCells,
    [textboxEdit.TEXTBOX_EDIT_MODULE]: textboxEdit,
    i18n: { t: (key: string) => key, getLocale: () => 'en' },
    'cell-split-dialog': {
      CellSplitDialog: class {
        onApply?: (rows: number, cols: number, equal: boolean, merge: boolean) => void
        show() {
          this.onApply?.(...splitInto, false, false)
        }
      },
    },
  }
  const keyOf = (id: string) =>
    id.includes('i18n') ? 'i18n' : id.startsWith('@ieum') ? id : id.split('/').at(-1)!
  const load = (name: string) => {
    const file = join(SRC, `${name}.ts`)
    const source = STUDIO_PATCHES.filter((patch) => patchTargets(patch, file)).reduce(
      (code, patch) => applyPatch(patch, code),
      readFileSync(file, 'utf8'),
    )
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText
    const exports: Record<string, unknown> = {}
    runInNewContext(js, {
      exports,
      console,
      // what is not loaded here is a dialog or a type
      require: (id: string) => modules[keyOf(id).replace(/\.ts$/, '')] ?? modules[keyOf(id)] ?? {},
    })
    modules[name.split('/').at(-1)!] = exports
    return exports
  }
  load('engine/cell-block-format')
  load('engine/table-cell-clamp')
  load('engine/table-bbox-cache')
  load('engine/command')
  const { CursorState } = load('engine/cursor')
  const { tableCommands } = load('command/commands/table') as { tableCommands: Command[] }
  return {
    commands: new Map(tableCommands.map((command) => [command.id, command])),
    CursorState: CursorState as typeof studio.CursorState,
  }
}

/** The studio's bridge over the engine: paths and objects go in as JSON, JSON answers come parsed. */
function bridgeOf(doc: HwpDocument) {
  const engine = doc as unknown as Record<string, (...args: unknown[]) => unknown>
  return new Proxy({} as Record<string, (...args: unknown[]) => any>, {
    get(_, prop: string) {
      if (prop === 'runInBatch') return (run: () => unknown) => run()
      if (typeof engine[prop] !== 'function') return undefined
      return (...args: unknown[]) => {
        const list = args.map((arg) =>
          arg !== null && typeof arg === 'object' ? JSON.stringify(arg) : arg,
        )
        const answer = engine[prop].apply(doc, list)
        return typeof answer === 'string' && /^[[{]/.test(answer) ? JSON.parse(answer) : answer
      }
    },
  })
}

function editorAt(doc: HwpDocument, para: number, cellPath: Step[], textBox = false) {
  const wasm = bridgeOf(doc)
  const cursor = new studio.CursorState(wasm) as Cursor & Record<string, () => unknown>
  cursor.moveTo({
    sectionIndex: 0,
    paragraphIndex: 0,
    charOffset: 0,
    parentParaIndex: para,
    ...cellPath[0],
    cellPath,
    ...(textBox ? { isTextBox: true } : {}),
  })
  const ih = {
    cursor,
    wasm,
    getCursorPosition: () => cursor.getPosition(),
    getSelectedTableRef: () => cursor.getSelectedTableRef(),
    getCellTableContext: () => cursor.getCellTableContext(),
    getSelectedCellRange: () => cursor.getSelectedCellRange(),
    getResolvedCellSelection: () => cursor.getResolvedCellSelection(),
    hasExcludedCellSelection: () => false,
    isInCellSelectionMode: () => cursor.isInCellSelectionMode(),
    exitCellSelectionMode: () => cursor.exitCellSelectionMode(),
    executeOperation(desc: { operation(bridge: unknown): object | null }) {
      const next = desc.operation(wasm)
      if (next) cursor.moveTo(next)
    },
    updateCellSelection: () => {},
    focus: () => {},
  }
  const services = { wasm, getInputHandler: () => ih }
  const run = (id: string) => {
    const scoped = hancomKeys.nestedTableCommand(id, services)
    expect(scoped, id).not.toBe(false)
    studio.commands.get(id)!.execute(scoped ?? services)
  }
  /** Row and column of the inner table's cell the caret is in. */
  const caretCell = () => {
    const at = cursor.getPosition()
    // the studio's shape of a nested caret: the flat numbers are the outermost step's
    expect(at.cellPath).toHaveLength(cellPath.length)
    const { row, col } = JSON.parse(doc.getCellInfoByPath(0, para, JSON.stringify(at.cellPath)))
    return [row, col]
  }
  return { cursor, run, caretCell }
}

const TARGETS = [
  { name: 'a table in a form cell', file: 'nested-form.hwp', para: 2, head: [step(0, 9, 11)] },
  { name: 'a table two levels down', file: 'nested-depth2.hwp', para: 1, head: [step(0), step(0)] },
  { name: 'a table in a text box', file: 'textbox-table.hwp', para: 0, head: [step(2)], box: true },
]

describe.skipIf(!existsSync(SRC)).each(TARGETS)('the studio’s commands on $name', (target) => {
  const { para, head } = target
  const inner = [...head, step(0)]
  let doc: HwpDocument
  let outer: unknown

  beforeAll(async () => {
    await init({ module_or_path: readFileSync(join(CORE, 'rhwp_bg.wasm')) })
    hancomKeys.hancomCommands('en', { showToast: vi.fn() })
    studio ??= loadStudio()
  })

  const dims = (path = inner) =>
    JSON.parse(doc.getTableDimensionsByPath(0, para, JSON.stringify(path)))
  const outerDims = () => (target.box ? null : dims(head))
  const open = (cell = 0) => {
    doc = new HwpDocument(readFileSync(join(__dirname, 'fixtures', target.file)))
    outer = outerDims()
    return editorAt(doc, para, [...head, step(0, cell)], target.box)
  }

  it.each([
    ['table:insert-row-above', 1, 0],
    ['table:insert-row-below', 1, 0],
    ['table:insert-col-left', 0, 1],
    ['table:insert-col-right', 0, 1],
    ['table:delete-row', -1, 0],
    ['table:delete-col', 0, -1],
  ])('%s changes the inner table alone', (id, rows, cols) => {
    const editor = open()
    const before = dims()
    editor.run(id)
    expect(dims()).toMatchObject({
      rowCount: before.rowCount + rows,
      colCount: before.colCount + cols,
    })
    expect(outerDims()).toEqual(outer)
    // the first cell's number stays the first cell's
    expect(editor.caretCell()).toEqual([0, 0])
  })

  it('puts the caret in the last cell left when the last row goes', () => {
    open()
    const last = dims()
    const editor = open(last.cellCount - 1)
    const [row, col] = editor.caretCell()
    editor.run('table:delete-row')
    expect(editor.caretCell()).toEqual([row - 1, col])
  })

  it('merges and splits a block of the inner table, the caret in its first cell', () => {
    const editor = open()
    const before = dims()
    expect(editor.cursor.enterCellSelectionMode()).toBe(true)
    editor.cursor.advanceCellSelectionPhase()
    editor.cursor.expandCellSelection(1, 0)
    editor.run('table:cell-merge')
    expect(dims().cellCount).toBe(before.cellCount - 1)
    expect(editor.caretCell()).toEqual([0, 0])
    expect(outerDims()).toEqual(outer)

    splitInto = [2, 1]
    editor.run('table:cell-split')
    expect(dims().cellCount).toBe(before.cellCount)
    expect(editor.caretCell()).toEqual([0, 0])
    expect(outerDims()).toEqual(outer)
  })

  it('splits the inner table at the caret’s row and attaches it again', () => {
    open()
    const before = dims()
    // the first cell of the second row
    const editor = open(before.colCount)
    expect(editor.caretCell()).toEqual([1, 0])
    editor.run('table:split')
    expect(dims().rowCount).toBe(1)
    expect(editor.caretCell()).toEqual([0, 0])
    expect(outerDims()).toEqual(outer)

    const back = editorAt(doc, para, [...head, step(0)], target.box)
    back.run('table:attach')
    expect(dims()).toMatchObject({ rowCount: before.rowCount, colCount: before.colCount })
  })

  it('deletes the inner table and leaves the caret in the cell or box it stood in', () => {
    const editor = open()
    editor.run('table:delete')
    expect(() => dims()).toThrow()
    expect(outerDims()).toEqual(outer)
    const at = editor.cursor.getPosition()
    expect(at.cellPath).toEqual(head)
    expect(at.isTextBox).toBe(target.box)
  })
})
