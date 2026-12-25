// @vitest-environment jsdom
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { DIALOG_THEME_ATTRIBUTE } from '../studio-plugin/dialog-theme.mjs'
import {
  MENU_RESERVE_ATTRIBUTE,
  MENU_RESERVE_CSS,
  MENU_RESERVE_EVENT,
  MENU_RESERVE_MIN_GAP,
  MENU_RESERVE_PROPERTY,
  MENU_RESERVE_STYLE_ID,
  createMenuReserve,
  installMenuReserveStyle,
  measureMenuReserve,
} from '../studio-plugin/menu-reserve.mjs'
import { placeMenuDock } from '../src/renderer/menu-dock'

type Rect = { left: number; right: number; top?: number; height?: number }

/**
 * The editor's menu-tab row as jsdom cannot lay it out: each element answers with the box
 * given here. Three tabs end at x=120, the toolbox toggle sits at 968..992 and the row is
 * 1000 wide, 28 high, with the frame's viewport 1000 wide.
 */
function editor({
  skin = true,
  tabsEnd = 120,
  toggle = true,
  bar = { left: 0, right: 1000, top: 0, height: 28 } as Rect,
} = {}): Document {
  const doc = new JSDOM(
    `<!doctype html><html><head></head><body><nav id="menu-bar">
      <div class="menu-item" data-menu="file"></div>
      <div class="menu-item" data-menu="edit"></div>
      <div class="menu-item" data-menu="tool"></div>
      ${toggle ? '<button class="menu-command menu-toolbox-toggle"></button>' : ''}
    </nav></body></html>`,
  ).window.document
  const root = doc.documentElement
  if (skin) root.setAttribute(DIALOG_THEME_ATTRIBUTE, '1')
  Object.defineProperty(root, 'clientWidth', { configurable: true, value: 1000 })
  const box = (element: Element, rect: Rect) => {
    const top = rect.top ?? 0
    const height = rect.height ?? 28
    element.getBoundingClientRect = () =>
      ({
        left: rect.left,
        right: rect.right,
        width: rect.right - rect.left,
        top,
        bottom: top + height,
        height,
        x: rect.left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect
  }
  const menu = doc.getElementById('menu-bar')!
  box(menu, bar)
  const tabs = menu.querySelectorAll('.menu-item')
  const step = (tabsEnd - 8) / tabs.length
  tabs.forEach((tab, i) => box(tab, { left: 8 + i * step, right: 8 + (i + 1) * step }))
  const button = menu.querySelector('.menu-toolbox-toggle')
  if (button) box(button, { left: bar.right - 32, right: bar.right - 8 })
  return doc
}

describe('HWP menu-row slot for the app buttons', () => {
  it('installs one style sheet, however often it is called', () => {
    const doc = editor()
    expect(installMenuReserveStyle(doc)).toBe(true)
    expect(installMenuReserveStyle(doc)).toBe(true)
    const sheets = doc.querySelectorAll(`#${MENU_RESERVE_STYLE_ID}`)
    expect(sheets).toHaveLength(1)
    expect(sheets[0]?.textContent).toBe(MENU_RESERVE_CSS)
  })

  it('holds the slot before the toolbox toggle, only while the app skin and the slot are on', () => {
    expect(MENU_RESERVE_CSS).toContain('#menu-bar::after')
    expect(MENU_RESERVE_CSS).toContain(`flex: 0 0 var(${MENU_RESERVE_PROPERTY}, 0px)`)
    expect(MENU_RESERVE_CSS).toContain('#menu-bar > .menu-toolbox-toggle')
    const selectors = MENU_RESERVE_CSS.split('{')
      .slice(0, -1)
      .flatMap((head) => head.split('}').pop()!.split(','))
      .map((selector) => selector.trim())
      .filter(Boolean)
    expect(selectors.length).toBeGreaterThan(0)
    for (const selector of selectors) {
      expect(
        selector.startsWith(`:root[${DIALOG_THEME_ATTRIBUTE}][${MENU_RESERVE_ATTRIBUTE}]`),
      ).toBe(true)
    }
  })

  it('uses no raw colour', () => {
    expect(MENU_RESERVE_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![\w-])/)
    expect(MENU_RESERVE_CSS).not.toMatch(/rgba?\(/)
  })

  it('puts the slot just left of the toolbox toggle, on the menu row', () => {
    const place = measureMenuReserve(editor(), 300)
    expect(place).toEqual({
      docked: true,
      reason: 'docked',
      width: 300,
      top: 0,
      height: 28,
      // the toggle starts at 968 in a 1000-wide frame
      right: 32,
    })
  })

  it('ends the slot at the row inner end when there is no toggle', () => {
    const place = measureMenuReserve(editor({ toggle: false }), 300)
    expect(place.docked).toBe(true)
    // jsdom computes no padding: the row's own end
    expect(place.right).toBe(0)
  })

  it('gives the slot up when the tabs and the buttons do not both fit', () => {
    // room between the last tab (120) and the toggle (968) is 848
    expect(measureMenuReserve(editor(), 848 - MENU_RESERVE_MIN_GAP).docked).toBe(true)
    const narrow = measureMenuReserve(editor(), 848 - MENU_RESERVE_MIN_GAP + 1)
    expect(narrow.docked).toBe(false)
    expect(narrow.reason).toBe('narrow')
  })

  it('keeps no slot with the oldschool skin, a hidden menu row or no width', () => {
    expect(measureMenuReserve(editor({ skin: false }), 300).reason).toBe('skin')
    expect(
      measureMenuReserve(editor({ bar: { left: 0, right: 0, top: 0, height: 0 } }), 300).reason,
    ).toBe('hidden')
    expect(measureMenuReserve(editor(), 0).reason).toBe('no-width')
  })

  it('holds the slot on the root while it fits and lets it go otherwise', () => {
    const doc = editor()
    const root = doc.documentElement
    const reserve = createMenuReserve(doc)
    expect(reserve.set(300.4).docked).toBe(true)
    expect(root.hasAttribute(MENU_RESERVE_ATTRIBUTE)).toBe(true)
    expect(root.style.getPropertyValue(MENU_RESERVE_PROPERTY)).toBe('301px')
    expect(doc.getElementById(MENU_RESERVE_STYLE_ID)).not.toBeNull()

    expect(reserve.set(900).docked).toBe(false)
    expect(root.hasAttribute(MENU_RESERVE_ATTRIBUTE)).toBe(false)
    expect(root.style.getPropertyValue(MENU_RESERVE_PROPERTY)).toBe('')

    reserve.set(300)
    reserve.stop()
    expect(root.hasAttribute(MENU_RESERVE_ATTRIBUTE)).toBe(false)
  })

  it('tells the host when the skin changes the place', async () => {
    const doc = editor()
    const reserve = createMenuReserve(doc)
    const told: { docked: boolean; reason: string }[] = []
    doc.defaultView!.addEventListener(MENU_RESERVE_EVENT, (event) => {
      told.push((event as CustomEvent).detail)
    })
    expect(reserve.set(300).docked).toBe(true)
    doc.documentElement.removeAttribute(DIALOG_THEME_ATTRIBUTE)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(told.at(-1)).toMatchObject({ docked: false, reason: 'skin' })
    reserve.stop()
  })
})

describe('HWP app buttons placed on the slot', () => {
  it('turns the slot in the frame into a place in the app', () => {
    const place = {
      docked: true,
      reason: 'docked' as const,
      width: 300,
      top: 0,
      height: 28,
      right: 32,
    }
    // the frame starts 0 below the app top and ends 200 left of the app's right edge
    expect(placeMenuDock(place, { top: 0, right: 800 }, { top: 0, right: 1000 })).toEqual({
      mode: 'docked',
      top: 0,
      right: 232,
      height: 28,
    })
  })

  it('falls back to a row of their own when there is no slot, and waits for an answer', () => {
    const off = {
      docked: false,
      reason: 'narrow' as const,
      width: 300,
      top: 0,
      height: 0,
      right: 0,
    }
    expect(placeMenuDock(off, { top: 0, right: 800 }, { top: 0, right: 1000 })).toEqual({
      mode: 'row',
    })
    expect(placeMenuDock(null, null, null)).toEqual({ mode: 'pending' })
  })
})
