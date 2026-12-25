// The phone's Univer and what mobileGrid.ts puts around its cell editor, typed into the way the iOS
// Korean keyboard does. (mobileGrid.ts itself needs Vite's import.meta.glob, which esbuild lacks.)
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY, IUniverInstanceService } from '@univerjs/core'
import type { DocumentDataModel } from '@univerjs/core'
import {
  createMobileUniver,
  installDesktopFormulaBar,
} from '../../src/renderer/editors/sheets/grid/createMobileUniver'
import {
  cellEditorInput,
  opensNumericKeyboard,
  setNumericKeyboard,
  typeIntoCellEditor,
} from '../../src/renderer/editors/sheets/grid/formulaInput'
import { installIosTyping } from '../../src/renderer/editors/sheets/grid/iosTyping'
import { installKeyboardOnlyWhileEditing } from '../../src/renderer/editors/sheets/grid/keyboardHold'

/** One key: the `keydown`, then whether the last syllable is deleted, then what is inserted. */
export type IosKey = readonly [key: string, rewrites: boolean, ...inserts: string[]]

export interface IosTypingPage {
  start(): Promise<void>
  /** Selects a cell; `edit` opens the editor on it, as a double tap does. */
  select(row: number, edit: boolean, value?: string | number): Promise<void>
  type(keys: readonly IosKey[], options?: { gap?: number; reads?: boolean }): Promise<void>
  press(key: string, keyCode: number): Promise<void>
  bar(text: string, caretBack: number): void
  editorText(): string
  inputText(): string
  confirm(): Promise<void>
  value(row: number): unknown
}

declare global {
  interface Window {
    iosTyping: IosTypingPage
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let runtime: ReturnType<typeof createMobileUniver>

const input = () => cellEditorInput()!
const workbook = () => runtime.univerAPI.getActiveWorkbook()!
const cell = (row: number) => workbook().getActiveSheet().getRange(row, 0)
const keydown = (key: string, keyCode = 0) => {
  const event = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })
  document.activeElement!.dispatchEvent(event)
  return event
}

window.iosTyping = {
  async start() {
    const element = document.getElementById('grid')!
    const iosTyping = installIosTyping()
    runtime = createMobileUniver({ container: element, darkMode: false })
    iosTyping.attach(runtime)
    runtime.univerAPI.createWorkbook({
      id: 'wb',
      name: 'wb',
      sheetOrder: ['s'],
      sheets: { s: { id: 's', name: 'S', rowCount: 40, columnCount: 10, cellData: {} } },
    })
    installDesktopFormulaBar(runtime)
    let editing = false
    const keyboard = installKeyboardOnlyWhileEditing(() => editing)
    const api = runtime.univerAPI
    api.addEvent(api.Event.SheetEditStarted, ({ row, column, worksheet }) => {
      editing = true
      keyboard.editingStarted(!iosTyping.typing())
      // the keyboard bar, once it is drawn
      const number = opensNumericKeyboard(worksheet.getRange(row, column).getCellData())
      setTimeout(() => setNumericKeyboard(input(), !iosTyping.typing() && number))
    })
    api.addEvent(api.Event.SheetEditEnded, () => {
      editing = false
      iosTyping.finish()
      input().removeAttribute('inputmode')
    })
    await wait(800)
  },
  async select(row, edit, value) {
    if (value !== undefined) cell(row).setValue(value)
    cell(row).activate()
    await wait(150)
    if (edit) workbook().startEditing()
    await wait(150)
    input().focus()
  },
  async type(keys, { gap = 40, reads = false } = {}) {
    let last = ''
    for (const [key, rewrites, ...inserts] of keys) {
      keydown(key)
      // A keyboard that reads the text before the caret starts over when its syllable is not there.
      if (reads && rewrites && !(input().textContent ?? '').endsWith(last)) {
        document.execCommand('insertText', false, key)
        last = key
      } else {
        if (rewrites) {
          document.execCommand('delete')
          // an iPhone sends the insert about 26 ms after the delete
          if (gap > 0) await wait(26)
        }
        for (const text of inserts) document.execCommand('insertText', false, text)
        last = inserts.at(-1) ?? ''
      }
      if (gap > 0) await wait(gap)
    }
  },
  async press(key, keyCode) {
    const event = keydown(key, keyCode)
    if (key === 'Backspace' && !event.defaultPrevented) document.execCommand('delete')
    await wait(80)
  },
  bar(text, caretBack) {
    window.dispatchEvent(new Event('pointerdown'))
    typeIntoCellEditor(runtime, { text, caretBack })
  },
  editorText() {
    const unit = runtime.univer
      .__getInjector()
      .get(IUniverInstanceService)
      .getUnit<DocumentDataModel>(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)
    return (unit?.getBody()?.dataStream ?? '').replace(/\r\n$/, '')
  },
  inputText: () => input().textContent ?? '',
  async confirm() {
    await workbook().endEditingAsync(true)
    await wait(80)
  },
  value: (row) => cell(row).getValue(),
}
