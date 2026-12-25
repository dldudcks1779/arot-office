import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { DocxEditorHandle } from '../src/renderer/editors/docx/contract'
import { useDocxHistory } from '../src/renderer/editors/docx/ui/useDocxHistory'
import type { EditorQuickActionItem } from '../src/renderer/shell/EditorShell'
import { createDocxFakeHandle } from './helpers/docxFakeHandle'

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function renderHistory(handle: DocxEditorHandle | null) {
  let actions: EditorQuickActionItem[] = []
  function Probe() {
    actions = useDocxHistory(handle, { undo: 'Undo', redo: 'Redo' })
    return null
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(<Probe />))
  return () => actions
}

describe('Word undo and redo in the app bar', () => {
  it('gives the shell undo and redo, enabled as the editor allows', () => {
    const fake = createDocxFakeHandle({ canUndo: true, canRedo: false })
    const actions = renderHistory(fake.handle)
    expect(actions().map((a) => [a.id, a.disabled])).toEqual([
      ['undo', false],
      ['redo', true],
    ])
    actions()[0]!.onPress()
    expect(fake.commands.undo).toHaveBeenCalledOnce()
    actions()[1]!.onPress()
    expect(fake.commands.redo).not.toHaveBeenCalled()

    act(() => fake.setSelection({ canUndo: false, canRedo: true }))
    expect(actions().map((a) => a.disabled)).toEqual([true, false])
    actions()[1]!.onPress()
    expect(fake.commands.redo).toHaveBeenCalledOnce()
  })

  it('offers nothing outside edit mode (no handle)', () => {
    const actions = renderHistory(null)
    expect(actions()).toEqual([])
  })
})
