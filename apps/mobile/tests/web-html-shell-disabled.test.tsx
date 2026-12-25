import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { EditorShell, type EditorQuickActionItem } from '../src/renderer/shell/EditorShell'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const noop = () => {}

describe('EditorShell disabled quick actions', () => {
  it('forwards disabled to edit bar buttons, app bar actions and format tiles', () => {
    const onMoveUp = vi.fn()
    const onUndo = vi.fn()
    const onTile = vi.fn()
    const quickActions: EditorQuickActionItem[] = [
      { id: 'undo', label: '실행 취소', onPress: onUndo, disabled: true },
      { id: 'moveUp', label: '위로', onPress: onMoveUp, disabled: true, testId: 'move-up-btn' },
      { id: 'moveDown', label: '아래로', onPress: noop, disabled: false, testId: 'move-down-btn' },
    ]
    act(() =>
      root.render(
        <MobileLocaleProvider lang="ko">
          <EditorShell
            docTitle="page.html"
            docFormat="html"
            saveState="saved"
            mode="edit"
            canEdit
            aiEnabled={false}
            quickActions={quickActions}
            formatGroups={[
              {
                id: 'style',
                title: '서식',
                items: [
                  {
                    id: 'tileDisabled',
                    label: '잠김',
                    onPress: onTile,
                    disabled: true,
                    testId: 'disabled-tile',
                  },
                ],
              },
            ]}
            aiPanelContent={null}
            onBack={noop}
            onEnterEdit={noop}
            onDone={noop}
            onExitEdit={noop}
            onSave={noop}
            onShare={noop}
            onFitToWidth={noop}
            onOpenBackups={noop}
          >
            <div>preview</div>
          </EditorShell>
        </MobileLocaleProvider>,
      ),
    )

    const moveUp = document.querySelector<HTMLButtonElement>('[data-testid="move-up-btn"]')!
    const moveDown = document.querySelector<HTMLButtonElement>('[data-testid="move-down-btn"]')!
    const undoBtn = document.querySelector<HTMLButtonElement>('button[aria-label="실행 취소"]')!

    expect(moveUp.disabled).toBe(true)
    expect(moveDown.disabled).toBe(false)
    expect(undoBtn.disabled).toBe(true)

    act(() => {
      moveUp.click()
      undoBtn.click()
    })
    expect(onMoveUp).not.toHaveBeenCalled()
    expect(onUndo).not.toHaveBeenCalled()

    // Open format panel and check disabled tile
    const formatBtn = document.querySelector<HTMLButtonElement>('[data-testid="format-panel-btn"]')!
    act(() => formatBtn.click())
    const tile = document.querySelector<HTMLButtonElement>('[data-testid="disabled-tile"]')!
    expect(tile.disabled).toBe(true)
    act(() => tile.click())
    expect(onTile).not.toHaveBeenCalled()
  })
})
