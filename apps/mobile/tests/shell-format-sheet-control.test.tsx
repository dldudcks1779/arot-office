// An editor may open the shell's format sheet itself and learn when it closes; without the
// optional props the shell keeps the sheet to itself as before.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { EditorShell, type EditorShellProps } from '../src/renderer/shell/EditorShell'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function props(overrides: Partial<EditorShellProps>): EditorShellProps {
  return {
    docTitle: 'a.hwp',
    docFormat: 'hwp',
    saveState: 'saved',
    mode: 'edit',
    canEdit: true,
    aiEnabled: false,
    quickActions: [{ id: 'bold', label: 'B', onPress: () => {} }],
    formatGroups: [
      { id: 'text', title: 'Text', items: [{ id: 's', label: 'S', onPress: () => {} }] },
    ],
    aiPanelContent: null,
    onBack: () => {},
    onEnterEdit: () => {},
    onDone: () => {},
    onExitEdit: () => {},
    onSave: () => {},
    onShare: () => {},
    onFitToWidth: () => {},
    onOpenBackups: () => {},
    children: <div>body</div>,
    ...overrides,
  }
}
const draw = (p: EditorShellProps) =>
  act(() =>
    root.render(
      <MobileLocaleProvider lang="en">
        <EditorShell {...p} />
      </MobileLocaleProvider>,
    ),
  )
const sheet = () => host.querySelector('[data-testid="editor-format-sheet"]')
const opener = () => host.querySelector<HTMLButtonElement>('[data-testid="format-panel-btn"]')!

describe('format sheet opened by the editor', () => {
  it('follows the given open state and reports the [Aa] toggle', () => {
    const onFormatOpenChange = vi.fn()
    draw(props({ formatOpen: true, onFormatOpenChange }))
    expect(sheet()).not.toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    act(() => opener().click())
    expect(onFormatOpenChange).toHaveBeenLastCalledWith(false)
    // still open until the owner closes it
    expect(sheet()).not.toBeNull()
    draw(props({ formatOpen: false, onFormatOpenChange }))
    expect(sheet()).toBeNull()
    act(() => opener().click())
    expect(onFormatOpenChange).toHaveBeenLastCalledWith(true)
  })

  it('reports the sheet closing when edit mode ends', () => {
    const onFormatOpenChange = vi.fn()
    draw(props({ formatOpen: true, onFormatOpenChange }))
    draw(props({ formatOpen: true, onFormatOpenChange, mode: 'view' }))
    expect(onFormatOpenChange).toHaveBeenLastCalledWith(false)
    expect(sheet()).toBeNull()
  })

  it('keeps its own state when not given one', () => {
    draw(props({}))
    expect(sheet()).toBeNull()
    act(() => opener().click())
    expect(sheet()).not.toBeNull()
    act(() => opener().click())
    expect(sheet()).toBeNull()
  })
})
