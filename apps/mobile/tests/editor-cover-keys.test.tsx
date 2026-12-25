// Keys pressed while something is open over an editor are not the editor's.
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from '../src/renderer/components/Sheet'
import { EditorLayer, useEditorKeys } from '../src/renderer/shell/EditorLayer'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let div: HTMLElement
let root: Root
beforeEach(() => {
  div = document.createElement('div')
  document.body.appendChild(div)
  root = createRoot(div)
})
afterEach(() => {
  act(() => root.unmount())
  div.remove()
})

let mine: () => boolean = () => false
function Editor() {
  mine = useEditorKeys()
  return null
}
function Show() {
  const ref = useRef<HTMLDivElement | null>(null)
  mine = useEditorKeys(ref)
  return <div ref={ref} role="dialog" aria-modal="true" />
}

describe('the keys of an editor', () => {
  it('rest while the settings are open over it', () => {
    const render = (covered: boolean) =>
      act(() =>
        root.render(
          <EditorLayer covered={covered}>
            <Editor />
          </EditorLayer>,
        ),
      )
    render(false)
    expect(mine()).toBe(true)
    render(true)
    expect(mine()).toBe(false)
    render(false)
    expect(mine()).toBe(true)
  })

  it('rest under a sheet, not beside one that leaves the document usable', () => {
    const render = (open: boolean, modal: boolean) =>
      act(() =>
        root.render(
          <>
            <Editor />
            <Sheet open={open} modal={modal} title="s" closeLabel="c" onClose={() => {}}>
              x
            </Sheet>
          </>,
        ),
      )
    render(true, true)
    expect(mine()).toBe(false)
    render(true, false)
    expect(mine()).toBe(true)
    render(false, true)
    expect(mine()).toBe(true)
  })

  it('are those of a show, until something opens over it', () => {
    act(() => root.render(<Show />))
    expect(mine()).toBe(true)
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.appendChild(dialog)
    expect(mine()).toBe(false)
    dialog.remove()
    expect(mine()).toBe(true)
  })
})

describe('a sheet of an editor', () => {
  it('is not closed by Escape in the settings', () => {
    const onClose = vi.fn()
    const render = (covered: boolean) =>
      act(() =>
        root.render(
          <EditorLayer covered={covered}>
            <Sheet open title="s" closeLabel="c" onClose={onClose}>
              x
            </Sheet>
          </EditorLayer>,
        ),
      )
    const escape = () =>
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    render(true)
    escape()
    expect(onClose).not.toHaveBeenCalled()
    render(false)
    escape()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
