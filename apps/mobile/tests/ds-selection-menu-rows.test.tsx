// The selection menu's optional second row of icon buttons; without it the menu is one row of
// text buttons exactly as before.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectionMenu } from '../src/renderer/ds'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const text = [
  { id: 'copy', label: 'Copy', onPress: () => {} },
  { id: 'all', label: 'Select all', onPress: () => {} },
]

describe('selection menu rows', () => {
  it('stays one row of text buttons when no icon row is given', () => {
    act(() => root.render(<SelectionMenu label="Sel" x={0} y={0} actions={text} testId="m" />))
    const menu = host.querySelector('[data-testid="m"]')!
    expect(menu.className).toBe('ds-selection-menu')
    expect([...menu.children].map((c) => c.tagName)).toEqual(['BUTTON', 'BUTTON'])
    act(() =>
      root.render(
        <SelectionMenu label="Sel" x={0} y={0} actions={text} iconActions={[]} testId="m" />,
      ),
    )
    expect(host.querySelector('.ds-selection-menu-row')).toBeNull()
  })

  it('puts named icon buttons on a second row that keeps the selection on press', () => {
    const onPress = vi.fn()
    act(() =>
      root.render(
        <SelectionMenu
          label="Sel"
          x={0}
          y={0}
          actions={text}
          iconActions={[{ id: 'bold', label: 'Bold', icon: <svg />, onPress, testId: 'm-bold' }]}
          testId="m"
        />,
      ),
    )
    const menu = host.querySelector('[data-testid="m"]')!
    expect(menu.classList.contains('ds-selection-menu-rows')).toBe(true)
    const rows = menu.querySelectorAll('.ds-selection-menu-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].querySelectorAll('button')).toHaveLength(2)
    const bold = rows[1].querySelector<HTMLButtonElement>('[data-testid="m-bold"]')!
    expect(bold.getAttribute('aria-label')).toBe('Bold')
    expect(bold.classList.contains('ds-selection-menu-icon')).toBe(true)
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    act(() => {
      bold.dispatchEvent(down)
      bold.click()
    })
    expect(down.defaultPrevented).toBe(true)
    expect(onPress).toHaveBeenCalledOnce()
  })
})
