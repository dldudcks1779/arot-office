import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HwpDocument, initSync } from '@rhwp/core'
import {
  createFlowEditor,
  placeCaret,
  type FlowEditDocument,
  type FlowEditor,
} from '../src/renderer/editors/flowEditing'
import { buildFlowHtml, FLOW_FRAME_CSS } from '../src/renderer/editors/hwpFlow'
import { HwpFlowView, type HwpFlowViewHandle } from '../src/renderer/editors/HwpFlowView'
import type { FlowEngineDocument } from '../src/renderer/editors/rhwpEngine'

// Block selection and character formats in the flow (reading) view: what is selected,
// and only that, changes in the engine, and the frame keeps the browser's own selection.

const require = createRequire(import.meta.url)
const fixture = join(__dirname, '../../hwp/tests/fixtures/nested-form.hwp')
const PARA0 = '(과목명) 교과협의록'
const PARA1 = '작성자 : ○○○ (서명)'

beforeAll(() => {
  initSync({ module: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')) })
})

/** Selects [start, end) of one block, or from one block to another, in `doc`. */
function selectRange(
  doc: Document,
  from: HTMLElement,
  start: number,
  to: HTMLElement,
  end: number,
): Selection {
  const sel = doc.getSelection()!
  placeCaret(from, start)
  const anchor = sel.anchorNode!
  const anchorOffset = sel.anchorOffset
  placeCaret(to, end)
  sel.setBaseAndExtent(anchor, anchorOffset, sel.focusNode!, sel.focusOffset)
  return sel
}

describe('flow view block selection and character formats (real rhwp engine)', () => {
  let doc: HwpDocument
  let editor: FlowEditor
  let onChange: ReturnType<typeof vi.fn<() => void>>

  const pEl = (para: number) =>
    document.querySelector<HTMLElement>(
      `.flow-p[data-sec="0"][data-para="${para}"]:not([data-path])`,
    )!
  const prop = (para: number, offset: number, key: string) =>
    JSON.parse(doc.getCharPropertiesAt(0, para, offset))[key] === true

  beforeEach(() => {
    doc = new HwpDocument(new Uint8Array(readFileSync(fixture)))
    document.body.innerHTML = buildFlowHtml(doc as unknown as FlowEditDocument)
    onChange = vi.fn<() => void>()
    editor = createFlowEditor({
      doc: doc as unknown as FlowEditDocument,
      frameDocument: document,
      onChange,
    })
    editor.setEditable(true)
  })
  afterEach(() => {
    editor.dispose()
    doc.free()
  })

  it('changes both script fonts of the selected runs and restores their original styles', () => {
    const before = JSON.parse(doc.getCharPropertiesAt(0, 0, 1))
    const outside = JSON.parse(doc.getCharPropertiesAt(0, 0, 4))
    const selection = selectRange(document, pEl(0), 1, pEl(0), 4)
    const font = editor.fontSelection()
    expect(font?.apply('나눔고딕')).toBe(true)
    const chosen = JSON.parse(doc.getCharPropertiesAt(0, 0, 1))
    expect(chosen.fontFamilies.slice(0, 2)).toEqual(['나눔고딕', '나눔고딕'])
    expect(chosen.bold).toBe(before.bold)
    expect(chosen.fontSize).toBe(before.fontSize)
    expect(JSON.parse(doc.getCharPropertiesAt(0, 0, 4))).toEqual(outside)
    expect(selection.toString()).toBe(PARA0.slice(1, 4))
    expect(onChange).toHaveBeenCalledTimes(1)

    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
      const reopened = new HwpDocument(bytes)
      try {
        expect(JSON.parse(reopened.getCharPropertiesAt(0, 0, 1)).fontFamilies.slice(0, 2)).toEqual([
          '나눔고딕',
          '나눔고딕',
        ])
      } finally {
        reopened.free()
      }
    }

    editor.undo()
    expect(JSON.parse(doc.getCharPropertiesAt(0, 0, 1))).toEqual(before)
    editor.redo()
    expect(JSON.parse(doc.getCharPropertiesAt(0, 0, 1)).fontFamilies[0]).toBe('나눔고딕')
  })

  it('applies a font in a cell only while its original text range remains selected', () => {
    const [cell] = Array.from(document.querySelectorAll<HTMLElement>('.flow-p[data-path]')).filter(
      (block) => (block.textContent?.length ?? 0) >= 3,
    )
    const sec = Number(cell.dataset.sec)
    const para = Number(cell.dataset.para)
    const path = cell.dataset.path!
    const before = JSON.parse(doc.getCellCharPropertiesAtByPath(sec, para, path, 2))
    selectRange(document, cell, 0, cell, 2)
    const stale = editor.fontSelection()
    const selection = selectRange(document, cell, 1, cell, 2)
    expect(stale?.apply('나눔고딕')).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
    expect(editor.fontSelection()?.apply('나눔고딕')).toBe(true)
    expect(
      JSON.parse(doc.getCellCharPropertiesAtByPath(sec, para, path, 1)).fontFamilies.slice(0, 2),
    ).toEqual(['나눔고딕', '나눔고딕'])
    expect(JSON.parse(doc.getCellCharPropertiesAtByPath(sec, para, path, 2))).toEqual(before)
    expect(selection.toString()).toHaveLength(1)
  })

  it.each(['bold', 'italic', 'underline'] as const)(
    'applies %s to exactly the selected characters and keeps the selection',
    (action) => {
      expect(pEl(0).textContent).toBe(PARA0)
      selectRange(document, pEl(0), 1, pEl(0), 4)
      editor.runFormat(action)
      // characters 1..3 change; the ones before and after do not
      expect(prop(0, 0, action)).toBe(false)
      expect([1, 2, 3].map((i) => prop(0, i, action))).toEqual([true, true, true])
      expect(prop(0, 4, action)).toBe(false)
      expect(prop(0, PARA0.length - 1, action)).toBe(false)
      // the next paragraph is untouched
      expect(prop(1, 0, action)).toBe(false)
      // the text is the same, and the redrawn block shows the format
      expect(pEl(0).textContent).toBe(PARA0)
      const css = { bold: 'font-weight:bold', italic: 'font-style:italic', underline: 'underline' }
      expect(pEl(0).innerHTML).toContain(css[action])
      // the selection is still there, so another format can follow
      expect(document.getSelection()!.toString()).toBe(PARA0.slice(1, 4))
      expect(onChange).toHaveBeenCalled()
      editor.undo()
      expect([1, 2, 3].some((i) => prop(0, i, action))).toBe(false)
    },
  )

  it('stacks formats on the same selection', () => {
    selectRange(document, pEl(0), 1, pEl(0), 4)
    editor.runFormat('bold')
    editor.runFormat('italic')
    editor.runFormat('underline')
    for (const key of ['bold', 'italic', 'underline']) {
      expect(prop(0, 2, key)).toBe(true)
      expect(prop(0, 5, key)).toBe(false)
    }
  })

  it('formats a selection that spans two blocks, from its start to its end', () => {
    selectRange(document, pEl(0), 6, pEl(1), 3)
    editor.runFormat('underline')
    expect(prop(0, 5, 'underline')).toBe(false)
    expect(prop(0, 6, 'underline')).toBe(true)
    expect(prop(0, PARA0.length - 1, 'underline')).toBe(true)
    expect(prop(1, 0, 'underline')).toBe(true)
    expect(prop(1, 2, 'underline')).toBe(true)
    expect(prop(1, 3, 'underline')).toBe(false)
    expect(pEl(0).textContent).toBe(PARA0)
    expect(pEl(1).textContent).toBe(PARA1)
  })

  // Known gap (flowEditing.ts runFormat records one undo entry per block): one undo
  // reverts only the last block of a multi-block format. `it.fails` flips when fixed.
  it.fails('undoes a format over two blocks in one step', () => {
    selectRange(document, pEl(0), 6, pEl(1), 3)
    editor.runFormat('underline')
    editor.undo()
    expect(prop(1, 0, 'underline')).toBe(false)
    expect(prop(0, 6, 'underline')).toBe(false)
  })

  it('does nothing to the document for a collapsed caret', () => {
    placeCaret(pEl(0), 2)
    editor.runFormat('bold')
    expect(prop(0, 2, 'bold')).toBe(false)
    expect(editor.canUndo()).toBe(false)
  })

  it('routes the browser format commands (Ctrl+B / I / U) to the engine', () => {
    selectRange(document, pEl(1), 0, pEl(1), 3)
    const fire = (inputType: string) => {
      const event = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
      document.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(fire('formatItalic')).toBe(true)
    expect(prop(1, 1, 'italic')).toBe(true)
    expect(prop(1, 3, 'italic')).toBe(false)
  })

  it('leaves the long press (contextmenu) to the browser: no app menu in the flow', () => {
    selectRange(document, pEl(0), 1, pEl(0), 4)
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    pEl(0).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(document.getSelection()!.toString()).toBe(PARA0.slice(1, 4))
  })
})

describe('HwpFlowView selection and formats through the handle', () => {
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  const roots: Array<{ root: Root; el: HTMLElement }> = []
  afterEach(() => {
    while (roots.length > 0) {
      const { root, el } = roots.pop()!
      act(() => root.unmount())
      el.remove()
    }
  })

  it('does not turn off the browser selection or callout in the flow frame', () => {
    expect(FLOW_FRAME_CSS).not.toMatch(/user-select\s*:\s*none/)
    expect(FLOW_FRAME_CSS).not.toMatch(/touch-callout\s*:\s*none/)
  })

  it(
    'formats the selection in the frame, reaches the engine, and opens no studio menu',
    { timeout: 20000 },
    async () => {
      const bytes = new Uint8Array(readFileSync(fixture))
      const ref = createRef<HwpFlowViewHandle>()
      const onEdit = vi.fn()
      const el = document.createElement('div')
      document.body.appendChild(el)
      const root = createRoot(el)
      roots.push({ root, el })
      act(() =>
        root.render(
          <HwpFlowView
            ref={ref}
            bytes={bytes}
            title="양식.hwp"
            lang="ko"
            zoom={1}
            editable
            onEdit={onEdit}
            openDocument={async (b) => new HwpDocument(b) as unknown as FlowEngineDocument}
          />,
        ),
      )
      let frame: HTMLIFrameElement | null = null
      for (let i = 0; i < 100 && !frame; i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 10))
        })
        frame = el.querySelector('iframe')
      }
      expect(frame).not.toBeNull()
      // jsdom loads no srcdoc: write it into the frame, then fire load as the browser would
      const frameDoc = frame!.contentDocument!
      const win = frameDoc.defaultView as Window & typeof globalThis
      const parsed = new win.DOMParser().parseFromString(
        frame!.getAttribute('srcdoc')!,
        'text/html',
      )
      frameDoc.replaceChild(
        frameDoc.importNode(parsed.documentElement, true),
        frameDoc.documentElement,
      )
      act(() => void frame!.dispatchEvent(new Event('load')))
      expect(frameDoc.body.contentEditable).toBe('true')
      // the flow frame holds no studio (that is the page view's frame)
      expect(frameDoc.querySelector('#studio, .context-menu, [data-studio]')).toBeNull()

      const p0 = frameDoc.querySelector<HTMLElement>('.flow-p[data-para="0"]:not([data-path])')!
      selectRange(frameDoc, p0, 1, p0, 4)
      const press = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      p0.dispatchEvent(press)
      expect(press.defaultPrevented).toBe(false)
      expect(document.querySelector('.context-menu')).toBeNull()

      act(() => ref.current!.runFormat('bold'))
      expect(onEdit).toHaveBeenCalled()
      expect(ref.current!.hasPendingEdits()).toBe(true)
      const out = ref.current!.takeBytes('hwp')!
      const reopened = new HwpDocument(out)
      try {
        const bold = (i: number) => JSON.parse(reopened.getCharPropertiesAt(0, 0, i)).bold === true
        expect([0, 1, 2, 3, 4].map(bold)).toEqual([false, true, true, true, false])
      } finally {
        reopened.free()
      }
    },
  )
})
