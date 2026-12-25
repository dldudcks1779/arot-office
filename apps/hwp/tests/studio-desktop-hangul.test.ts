import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import init, { HwpDocument } from '../../../vendor/rhwp-core/rhwp.js'
import ts from 'typescript'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  HANCOM_KEYS_MODULE,
  IOS_INPUT_MODULE,
  NOTE_TEXT_MODULE,
  STUDIO_PATCHES,
  applyPatch,
  patchTargets,
} from '../scripts/rhwp-patches.mjs'
import * as hancomKeys from '../studio-plugin/hancom-keys.mjs'
import * as iosInput from '../studio-plugin/ios-input.mjs'
import * as noteText from '../studio-plugin/note-text.mjs'

const core = join(__dirname, '../../../vendor/rhwp-core')
const { rhwp } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'))
const src = join(__dirname, '../node_modules/.cache/rhwp-studio', rhwp.tag, 'rhwp-studio/src')

// Load the same input handlers and commands the studio builds. UI-only imports are unused.
function studioText() {
  const modules: Record<string, unknown> = {
    [HANCOM_KEYS_MODULE]: hancomKeys,
    [IOS_INPUT_MODULE]: iosInput,
    [NOTE_TEXT_MODULE]: noteText,
  }
  function load(name: string) {
    const file = join(src, name + '.ts')
    let source = readFileSync(file, 'utf8')
    for (const patch of STUDIO_PATCHES) {
      if (patchTargets(patch, file)) source = applyPatch(patch, source)
    }
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    })
    const exports: Record<string, (...args: unknown[]) => void> = {}
    runInNewContext(js.outputText, {
      exports,
      require: (id: string) => modules[id] ?? {},
      get navigator() {
        return globalThis.navigator
      },
    })
    return exports
  }
  modules['../core/text-newlines'] = load('core/text-newlines')
  modules['./input-edit-invalidation'] = load('engine/input-edit-invalidation')
  modules['./command'] = load('engine/command')
  // whether the caret still ends the composed letters is the studio's cursor's own comparison
  modules['./cell-block-format'] = load('engine/cell-block-format')
  modules['./cursor'] = load('engine/cursor')
  const text = load('engine/input-handler-text')
  modules['./input-handler-text'] = text
  // The event must make it through the listener, including its compositionend data.
  const listeners = load('engine/input-handler').InputHandler.prototype
  return { text, listeners }
}

type Undo = {
  getPageLocalTextEditOptions(): { insertedText: string }
  undo(wasm: unknown): void
  execute(wasm: unknown): void
}

function tableCell(doc: HwpDocument, { text, listeners }: ReturnType<typeof studioText>) {
  const history: Undo[] = []
  const at = [0, 0, 2, 1, 0] as const
  const read = (source = doc) => source.getTextInCell(...at, 0, 64)
  const wasm = {
    getTextInCell: doc.getTextInCell.bind(doc),
    deleteTextInCell: doc.deleteTextInCell.bind(doc),
    insertTextInCellDeferredPagination: (
      ...args: Parameters<HwpDocument['insertTextInCellDeferredPagination']>
    ) => JSON.parse(doc.insertTextInCellDeferredPagination(...args)),
    replaceTextInCellDeferredPagination: (
      ...args: Parameters<HwpDocument['replaceTextInCellDeferredPagination']>
    ) => JSON.parse(doc.replaceTextInCellDeferredPagination(...args)),
  }
  let pos = {
    sectionIndex: 0,
    paragraphIndex: 0,
    parentParaIndex: 0,
    controlIndex: 2,
    cellIndex: 1,
    cellParaIndex: 0,
    charOffset: 0,
  }
  const ih = {
    ...text,
    wasm,
    active: true,
    _isIOS: false,
    insertMode: true,
    textarea: { value: '' },
    cursor: {
      isInHeaderFooter: () => false,
      isInFootnote: () => false,
      isInCell: () => true,
      isInTextBox: () => false,
      hasSelection: () => false,
      getPosition: () => ({ ...pos }),
      getRect: () => ({ pageIndex: 0 }),
      moveTo(p: typeof pos) {
        pos = p
      },
    },
    canInsertTextInFormMode: () => true,
    canDeleteTextInFormMode: () => true,
    caret: { hideComposition() {} },
    updateCaret() {},
    afterTextInputEdit: vi.fn(),
    resetRawTextMutationEffects() {},
    consumeRawTextMutationBeforeCursor: () => false,
    executeOperation(op: { kind: string; command: Undo }) {
      expect(op.kind).toBe('record')
      history.push(op.command)
    },
  }
  function input(value: string, data = value) {
    ih.textarea.value = value
    listeners.onInput.call(ih, { data, inputType: 'insertCompositionText', isComposing: true })
  }
  return {
    ih,
    read,
    history,
    wasm,
    refresh: ih.afterTextInputEdit,
    sequence(...updates: string[]) {
      listeners.onCompositionStart.call(ih)
      for (const value of updates) input(value)
      listeners.onCompositionEnd.call(ih, { data: updates.at(-1) })
    },
    compose(initial: string, value: string, data: string, final: string) {
      listeners.onCompositionStart.call(ih)
      input(initial)
      input(value, data)
      const beforeEnd = read()
      listeners.onCompositionEnd.call(ih, { data: final })
      return beforeEnd
    },
  }
}

describe.skipIf(!existsSync(src))('desktop Hangul composition in an HWP table cell', () => {
  let bytes: Uint8Array
  let doc: HwpDocument
  let studio: ReturnType<typeof studioText>
  beforeAll(async () => {
    studio = studioText()
    await init({ module_or_path: readFileSync(join(core, 'rhwp_bg.wasm')) })
    const seed = HwpDocument.createEmpty()
    seed.createBlankDocument()
    expect(JSON.parse(seed.createTable(0, 0, 0, 3, 2))).toMatchObject({ ok: true, controlIdx: 2 })
    bytes = seed.exportHwp()
    seed.free()
  })
  afterEach(() => {
    doc?.free()
    vi.unstubAllGlobals()
  })

  // Synthetic event sequences isolate the textarea from the IME's reported text.
  it.each([
    ['normal composition', 'MacIntel', '하', '하', '하', '하', '하'],
    ['a vowel in the textarea during input', 'MacIntel', 'ㅏ', '하', '하', '하', '하'],
    ['the syllable only at compositionend', 'MacIntel', 'ㅏ', 'ㅏ', '하', 'ㅏ', '하'],
    ['a standalone vowel', 'MacIntel', 'ㅏ', 'ㅏ', 'ㅏ', 'ㅏ', 'ㅏ'],
    ['a different medial vowel', 'MacIntel', 'ㅏ', '허', '허', 'ㅏ', 'ㅏ'],
    ['Windows syllable during input', 'Win32', 'ㅏ', '하', '하', '하', '하'],
    ['Windows syllable only at commit', 'Win32', 'ㅏ', 'ㅏ', '하', 'ㅏ', '하'],
    ['Windows intentional vowel', 'Win32', 'ㅏ', 'ㅏ', 'ㅏ', 'ㅏ', 'ㅏ'],
    ['Windows different vowel', 'Win32', 'ㅏ', '허', '허', 'ㅏ', 'ㅏ'],
    // the studio's own fix (upstream #10395) goes by the letters alone, on every platform
    ['Linux syllable during input', 'Linux x86_64', 'ㅏ', '하', '하', '하', '하'],
  ])('%s', (_name, platform, value, data, final, preview, result) => {
    vi.stubGlobal('navigator', { platform, maxTouchPoints: 0 })
    doc = new HwpDocument(bytes)
    const { compose, read, history, wasm } = tableCell(doc, studio)
    compose('ㅇ', '안', '안', '안')
    compose('ㄴ', '녕', '녕', '녕')
    const beforeEnd = compose('ㅎ', value, data, final)
    doc.flushDeferredPagination()
    expect(read()).toBe('안녕' + result)
    expect(beforeEnd).toBe('안녕' + preview)
    expect(history.map((command) => command.getPageLocalTextEditOptions().insertedText)).toEqual([
      '안',
      '녕',
      result,
    ])
    history[2].undo(wasm)
    expect(read()).toBe('안녕')
    history[2].execute(wasm)
    doc.flushDeferredPagination()
    expect(read()).toBe('안녕' + result)
  })

  it('skips only the repeated Windows update within one composition', () => {
    vi.stubGlobal('navigator', { platform: 'Win32' })
    doc = new HwpDocument(bytes)
    const { sequence, read, refresh, history, wasm } = tableCell(doc, studio)
    const replace = vi.spyOn(wasm, 'replaceTextInCellDeferredPagination')
    sequence('ㅇ', '아', '안', '안')
    sequence('ㄴ', '녀', '녕', '녕')
    sequence('ㅎ', '하', '핫', '하')
    sequence('세', '셍', '세')
    sequence('요', '요')
    expect(read()).toBe('안녕하세요')
    expect(history).toHaveLength(5)
    expect(refresh).toHaveBeenCalledTimes(14)
    expect(replace).toHaveBeenCalledTimes(9)
    history[4].undo(wasm)
    expect(read()).toBe('안녕하세')
    history[4].execute(wasm)
    expect(read()).toBe('안녕하세요')
    doc.flushDeferredPagination()
    const reopened = new HwpDocument(doc.exportHwp())
    try {
      expect(read(reopened)).toBe('안녕하세요')
    } finally {
      reopened.free()
    }
    sequence('가', '가')
    sequence('가', '가')
    expect(read()).toBe('안녕하세요가가')
    expect(history).toHaveLength(7)
  })
  // A failed commit fix keeps the IME's vowel. Retrying at the caret would add a second letter.
  it('keeps one letter when replacing the vowel at compositionend fails', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', maxTouchPoints: 0 })
    doc = new HwpDocument(bytes)
    const { compose, read, history, wasm } = tableCell(doc, studio)
    compose('ㅇ', '안', '안', '안')
    compose('ㄴ', '녕', '녕', '녕')
    const replace = wasm.replaceTextInCellDeferredPagination
    let failed = 0
    vi.spyOn(wasm, 'replaceTextInCellDeferredPagination').mockImplementation((...args) => {
      if (args[7] === '하' && failed++ === 0) throw new Error('stale range')
      return replace(...args)
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    compose('ㅎ', 'ㅏ', 'ㅏ', '하')
    doc.flushDeferredPagination()
    expect(failed).toBe(1)
    expect(read()).toBe('안녕ㅏ')
    expect(history.map((command) => command.getPageLocalTextEditOptions().insertedText)).toEqual([
      '안',
      '녕',
      'ㅏ',
    ])
    history[2].undo(wasm)
    expect(read()).toBe('안녕')
  })

  it('leaves the vowel when the caret has left the composition', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', maxTouchPoints: 0 })
    doc = new HwpDocument(bytes)
    const { ih, read, wasm } = tableCell(doc, studio)
    const listeners = studio.listeners
    listeners.onCompositionStart.call(ih)
    ih.textarea.value = 'ㅏ'
    listeners.onInput.call(ih, {
      data: 'ㅏ',
      inputType: 'insertCompositionText',
      isComposing: true,
    })
    ih.cursor.moveTo({ ...ih.cursor.getPosition(), charOffset: 0 })
    const replace = vi.spyOn(wasm, 'replaceTextInCellDeferredPagination')
    listeners.onCompositionEnd.call(ih, { data: '하' })
    doc.flushDeferredPagination()
    expect(replace).not.toHaveBeenCalled()
    expect(read()).toBe('ㅏ')
  })
})
