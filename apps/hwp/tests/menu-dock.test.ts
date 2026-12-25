/** @vitest-environment jsdom */
/**
 * The app's buttons over the editor's menu-tab row (src/renderer/menu-dock.ts), with a
 * fake plugin: the buttons' width goes to the plugin, its answer places them, a later
 * report from inside the editor moves them, and a refusal leaves them on a row of their own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MENU_RESERVE_EVENT } from '../studio-plugin/menu-reserve.mjs'
import type { MenuReservePlace } from '../studio-plugin/menu-reserve.mjs'
import { useMenuDock, type MenuDock } from '../src/renderer/menu-dock'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const docked = (right: number): MenuReservePlace => ({
  docked: true,
  reason: 'docked',
  width: 240,
  top: 0,
  height: 28,
  right,
})

let container: HTMLDivElement
let root: Root
let frame: HTMLIFrameElement
let seen: MenuDock[] = []

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  frame = document.createElement('iframe')
  document.body.appendChild(frame)
  seen = []
  // jsdom lays nothing out: the buttons are 240 wide, frame and app share their edges
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () =>
      ({
        left: 0,
        right: 1000,
        top: 0,
        bottom: 600,
        width: 240,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
  )
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  frame.remove()
  vi.restoreAllMocks()
})

function Probe({ reserve }: { reserve(width: number): Promise<MenuReservePlace> }) {
  const app = useRef<HTMLDivElement>(null)
  const { toolsRef, dock } = useMenuDock({
    active: true,
    reserve,
    frame: () => frame,
    container: app,
  })
  seen.push(dock)
  return createElement('div', { ref: app }, createElement('span', { ref: toolsRef }))
}

async function mount(reserve: (width: number) => Promise<MenuReservePlace>) {
  await act(async () => {
    root.render(createElement(Probe, { reserve }))
  })
  await act(async () => {
    await Promise.resolve()
  })
}

describe('HWP app buttons on the menu row', () => {
  it('asks for a slot as wide as the buttons and sits on it', async () => {
    const reserve = vi.fn(async () => docked(32))
    await mount(reserve)
    expect(reserve).toHaveBeenCalledWith(240)
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    // hidden while the answer was out: no row flashes first
    expect(seen.some((dock) => dock.mode === 'row')).toBe(false)
  })

  it('follows a report from inside the editor, and goes back to a row when there is no room', async () => {
    await mount(async () => docked(32))
    await act(async () => {
      frame.contentWindow!.dispatchEvent(
        new frame.contentWindow!.CustomEvent(MENU_RESERVE_EVENT, { detail: docked(40) }),
      )
    })
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 40, height: 28 })
    await act(async () => {
      frame.contentWindow!.dispatchEvent(
        new frame.contentWindow!.CustomEvent(MENU_RESERVE_EVENT, {
          detail: { ...docked(0), docked: false, reason: 'narrow' },
        }),
      )
    })
    expect(seen.at(-1)).toEqual({ mode: 'row' })
  })

  it('keeps a row of their own when the plugin cannot be asked', async () => {
    await mount(async () => {
      throw new Error('no plugin')
    })
    expect(seen.at(-1)).toEqual({ mode: 'row' })
  })
})
