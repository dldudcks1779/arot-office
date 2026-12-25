// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import { EditableMenuSelect } from '../src/renderer/ExcelShell'

it('previews fonts near the visible rows as the ribbon list scrolls', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const options = Array.from({ length: 100 }, (_, index) => ({
    value: `Preview Family ${index}`,
    label: `Name ${index}`,
  }))
  const onPick = vi.fn()

  try {
    act(() =>
      root.render(
        createElement(EditableMenuSelect, {
          label: 'Font family',
          value: options[0]!.value,
          options,
          previewFonts: true,
          onPick,
          commit: vi.fn(),
        }),
      ),
    )
    act(() => host.querySelector<HTMLButtonElement>('.menu-select-caret')!.click())
    const list = host.querySelector<HTMLDivElement>('[role="listbox"]')!
    const rows = list.querySelectorAll<HTMLButtonElement>('button')
    expect(rows).toHaveLength(options.length)
    expect(rows[0]!.style.fontFamily).toContain(options[0]!.value)
    expect(rows[40]!.style.fontFamily).toBe('')

    await act(async () => {
      list.scrollTop = 40 * 26
      list.dispatchEvent(new Event('scroll'))
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    })
    expect(rows[0]!.style.fontFamily).toBe('')
    expect(rows[40]!.style.fontFamily).toContain(options[40]!.value)
    act(() => rows[40]!.click())
    expect(onPick).toHaveBeenCalledExactlyOnceWith(options[40]!.value)
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
