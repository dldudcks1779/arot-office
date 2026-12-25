// 창 나누기 (docs/plans/live-split.md): the studio plugin that shows one document in two panes.
// The real studio is not started: a page with the studio's editor-area markup, a fake virtual
// scroll and viewport manager, a fake event bus and a fake page drawer stand in for it. The built
// studio is checked by hand (the plan's 7절); here the layout, the trade of places on a press in
// the mirror, the redraw on document events, and the menu and host wiring are pinned.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MIRROR_REFRESH_EVENTS,
  SPLIT_MENU_ITEMS,
  SPLIT_OFF,
  SPLIT_SIDE,
  SPLIT_STACK,
  SPLIT_WINDOW_MODULE,
  dividerOutcome,
  installSplitWindowHost,
  installSplitWindowMenuItems,
  mirrorVisiblePages,
  overlayToMirror,
  splitPlacement,
  splitWindowCommands,
  splitWindowOpen,
} from '../studio-plugin/split-window.mjs'
import { applyPatch } from '../scripts/rhwp-patches.mjs'

const PAGE = `<!doctype html><html><head></head><body>
<div class="menu-dropdown">
  <div class="md-item" data-cmd="view:toggle-grid"></div>
  <div class="md-item" data-cmd="view:grid-settings"></div>
</div>
<main id="editor-area">
  <div id="ruler-corner"></div>
  <canvas id="h-ruler"></canvas>
  <canvas id="v-ruler"></canvas>
  <div id="scroll-container"><div id="scroll-content" style="width: 900px; height: 3000px"></div></div>
  <aside id="side-panel-host" hidden></aside>
</main></body></html>`

function fakeBus() {
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>()
  return {
    on(name: string, handler: (...args: unknown[]) => void) {
      if (!handlers.has(name)) handlers.set(name, new Set())
      handlers.get(name)!.add(handler)
      return () => handlers.get(name)?.delete(handler)
    },
    emit(name: string, ...args: unknown[]) {
      for (const handler of handlers.get(name) ?? []) handler(...args)
    },
    count(name: string) {
      return handlers.get(name)?.size ?? 0
    },
  }
}

function setup() {
  const dom = new JSDOM(PAGE, { pretendToBeVisual: true })
  const win = dom.window as unknown as Window & typeof globalThis
  const doc = win.document
  vi.stubGlobal('document', doc)
  const real = doc.getElementById('scroll-container') as HTMLElement
  const vm = {
    zoom: 1,
    getZoom: vi.fn(() => vm.zoom),
    setScrollTop: vi.fn((y: number) => {
      real.scrollTop = y
    }),
    setScrollLeft: vi.fn((x: number) => {
      real.scrollLeft = x
    }),
  }
  const vs = {
    getVisiblePages: vi.fn((top: number) => (top >= 1000 ? [1] : [0])),
    getPageOffset: (page: number) => 10 + page * 1100,
    getPageLeft: () => -1,
    getPageWidth: () => 800,
    getPageHeight: () => 1080,
    getTotalWidth: () => 900,
    getTotalHeight: () => 3000,
  }
  const ih = { virtualScroll: vs, viewportManager: vm }
  const wasm = { renderPageToCanvas: vi.fn() }
  const bus = fakeBus()
  const services = { wasm, eventBus: bus, getInputHandler: () => ih }
  const commands = Object.fromEntries(splitWindowCommands('ko').map((c) => [c.id, c]))
  return { win, doc, real, vm, vs, wasm, bus, services, commands }
}

/** Runs the mirror's next animation frame. */
async function frame(win: Window) {
  await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()))
  await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the split layout', () => {
  it('puts the panes side by side with the ruler over the edited one', () => {
    const left = splitPlacement('side', 0.5, 0)
    expect(left.columns).toBe('20px minmax(0, 50fr) 6px minmax(0, 50fr) auto')
    expect(left.place.real).toEqual(['2', '2'])
    expect(left.place.mirror).toEqual(['4', '2'])
    expect(left.place.hRuler).toEqual(['2', '1'])
    const right = splitPlacement('side', 0.3, 1)
    expect(right.columns).toBe('20px minmax(0, 30fr) 6px minmax(0, 70fr) auto')
    expect(right.place.real).toEqual(['4', '2'])
    expect(right.place.mirror).toEqual(['2', '2'])
    expect(right.place.hRuler).toEqual(['4', '1'])
    // the side panel moves to the last column, after the second pane
    expect(right.place.side[0]).toBe('5')
  })

  it('stacks the panes with the vertical ruler beside the edited one', () => {
    const top = splitPlacement('stack', 0.5, 0)
    expect(top.rows).toBe('20px minmax(0, 50fr) 6px minmax(0, 50fr)')
    expect(top.place.real).toEqual(['2', '2'])
    expect(top.place.mirror).toEqual(['2', '4'])
    expect(top.place.vRuler).toEqual(['1', '2'])
    const bottom = splitPlacement('stack', 0.5, 1)
    expect(bottom.place.real).toEqual(['2', '4'])
    expect(bottom.place.vRuler).toEqual(['1', '4'])
  })

  it('closes the pane the divider was pushed against, and keeps a share in between', () => {
    expect(dividerOutcome(0.01)).toEqual({ close: 0 })
    expect(dividerOutcome(0.99)).toEqual({ close: 1 })
    expect(dividerOutcome(0.4)).toEqual({ keep: 0.4 })
    expect(dividerOutcome(0.06)).toEqual({ keep: 0.08 })
    expect(dividerOutcome(Number.NaN)).toEqual({ keep: 0.5 })
  })

  it('asks the virtual scroll for the pages the mirror box shows, by its own scroll', () => {
    const vs = { getVisiblePages: vi.fn(() => [3, 4]) }
    const box = { scrollTop: 500, clientHeight: 700, scrollLeft: 20, clientWidth: 600 }
    expect(mirrorVisiblePages(vs, box)).toEqual([3, 4])
    expect(vs.getVisiblePages).toHaveBeenCalledWith(500, 700, 20, 600)
    expect(mirrorVisiblePages(null, box)).toEqual([])
  })
})

describe('what the mirror copies over its pages', () => {
  it('takes the selection, marks and anchors, but not pages, placeholders or the caret', () => {
    const { document } = new JSDOM('<!doctype html><body></body>').window
    const el = (html: string) => {
      const box = document.createElement('div')
      box.innerHTML = html
      return box.firstElementChild
    }
    expect(overlayToMirror(el('<div class="selection-layer"><div></div></div>'))).toBe(true)
    expect(overlayToMirror(el('<div class="ieum-mark"></div>'))).toBe(true)
    expect(overlayToMirror(el('<canvas></canvas>'))).toBe(false)
    expect(overlayToMirror(el('<div class="page-wrap"><canvas></canvas></div>'))).toBe(false)
    expect(overlayToMirror(el('<div class="page-placeholder"></div>'))).toBe(false)
    expect(overlayToMirror(el('<div class="caret"></div>'))).toBe(false)
    expect(overlayToMirror(el('<div class="caret-composition"></div>'))).toBe(false)
  })

  it('copies them into the mirror without their ids, and again when they change', async () => {
    const { win, doc, services, commands } = setup()
    const content = doc.getElementById('scroll-content') as HTMLElement
    content.insertAdjacentHTML(
      'beforeend',
      '<div class="selection-layer" id="sel"><div class="selection-highlight"></div></div><div class="caret"></div>',
    )
    commands[SPLIT_SIDE].execute(services)
    await frame(win)
    const copies = doc.querySelector('.ieum-split-overlays') as HTMLElement
    expect(copies.querySelectorAll('.selection-highlight')).toHaveLength(1)
    expect(copies.querySelector('.caret')).toBeNull()
    expect(copies.querySelector('[id]')).toBeNull()
    content.insertAdjacentHTML('beforeend', '<div class="ieum-mark"></div>')
    await frame(win)
    expect(copies.querySelectorAll('.ieum-mark')).toHaveLength(1)
    commands[SPLIT_OFF].execute(services)
  })
})

describe('splitting the page', () => {
  it('adds a mirror pane beside the real view and draws its pages from the document', async () => {
    const { win, doc, real, wasm, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    expect(splitWindowOpen()).toBe(true)
    const area = doc.getElementById('editor-area') as HTMLElement
    const mirror = doc.querySelector('.ieum-split-mirror') as HTMLElement
    expect(area.classList.contains('ieum-split')).toBe(true)
    expect(real.style.gridColumn).toBe('2')
    expect(mirror.style.gridColumn).toBe('4')
    await frame(win)
    expect(wasm.renderPageToCanvas).toHaveBeenCalledWith(0, expect.anything(), 1)
    const canvas = mirror.querySelector('canvas') as HTMLCanvasElement
    expect(canvas.style.top).toBe('10px')
    expect(canvas.style.width).toBe('800px')
    // the mirror's content is as large as the real view's
    expect((mirror.firstElementChild as HTMLElement).style.height).toBe('3000px')
    commands[SPLIT_OFF].execute(services)
  })

  it('draws again on every document change, and stops listening when closed', async () => {
    const { win, wasm, bus, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    await frame(win)
    const drawn = wasm.renderPageToCanvas.mock.calls.length
    bus.emit('document-changed')
    await frame(win)
    expect(wasm.renderPageToCanvas.mock.calls.length).toBe(drawn + 1)
    for (const name of MIRROR_REFRESH_EVENTS) expect(bus.count(name)).toBe(1)
    commands[SPLIT_OFF].execute(services)
    for (const name of MIRROR_REFRESH_EVENTS) expect(bus.count(name)).toBe(0)
  })

  it('does not draw a page again when only the mirror scrolled, but draws a newly shown one', async () => {
    const { win, doc, wasm, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    await frame(win)
    wasm.renderPageToCanvas.mockClear()
    const mirror = doc.querySelector('.ieum-split-mirror') as HTMLElement
    mirror.dispatchEvent(new win.Event('scroll'))
    await frame(win)
    expect(wasm.renderPageToCanvas).not.toHaveBeenCalled()
    mirror.scrollTop = 1200
    mirror.dispatchEvent(new win.Event('scroll'))
    await frame(win)
    expect(wasm.renderPageToCanvas).toHaveBeenCalledWith(1, expect.anything(), 1)
    expect(mirror.querySelectorAll('canvas')).toHaveLength(1)
    commands[SPLIT_OFF].execute(services)
  })

  it('makes a pressed mirror the edited pane: places and scroll positions trade, the press goes on', () => {
    const { win, doc, real, vm, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    const mirror = doc.querySelector('.ieum-split-mirror') as HTMLElement
    real.scrollTop = 100
    mirror.scrollTop = 1500
    const pressed = vi.fn()
    const content = doc.getElementById('scroll-content') as HTMLElement
    content.addEventListener('mousedown', pressed)
    // jsdom has no layout: the point lands on the real view's content after the trade
    doc.elementFromPoint = vi.fn(() => content)
    Object.defineProperty(mirror, 'clientWidth', { value: 600 })
    Object.defineProperty(mirror, 'clientHeight', { value: 700 })
    mirror.dispatchEvent(
      new win.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        clientX: 30,
        clientY: 40,
      }),
    )
    expect(real.style.gridColumn).toBe('4')
    expect(mirror.style.gridColumn).toBe('2')
    expect(vm.setScrollTop).toHaveBeenCalledWith(1500)
    expect(mirror.scrollTop).toBe(100)
    expect(pressed).toHaveBeenCalledTimes(1)
    const event = pressed.mock.calls[0][0] as MouseEvent
    expect([event.clientX, event.clientY]).toEqual([30, 40])
    commands[SPLIT_OFF].execute(services)
  })

  it('leaves a press on the mirror scroll bar to the scroll bar', () => {
    const { win, doc, real, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    const mirror = doc.querySelector('.ieum-split-mirror') as HTMLElement
    Object.defineProperty(mirror, 'clientWidth', { value: 600 })
    Object.defineProperty(mirror, 'clientHeight', { value: 700 })
    mirror.dispatchEvent(
      new win.MouseEvent('mousedown', { bubbles: true, clientX: 605, clientY: 40 }),
    )
    expect(real.style.gridColumn).toBe('2')
    commands[SPLIT_OFF].execute(services)
  })

  it('switches between side by side and stacked, and restores the single view', () => {
    const { doc, real, services, commands } = setup()
    commands[SPLIT_SIDE].execute(services)
    commands[SPLIT_STACK].execute(services)
    const area = doc.getElementById('editor-area') as HTMLElement
    expect(area.classList.contains('ieum-split-stack')).toBe(true)
    expect(doc.querySelectorAll('.ieum-split-mirror')).toHaveLength(1)
    commands[SPLIT_OFF].execute(services)
    expect(splitWindowOpen()).toBe(false)
    expect(doc.querySelector('.ieum-split-mirror')).toBeNull()
    expect(doc.querySelector('.ieum-split-divider')).toBeNull()
    expect(area.style.gridTemplateColumns).toBe('')
    expect(real.style.gridColumn).toBe('')
    expect(commands[SPLIT_OFF].canExecute({ hasDocument: true })).toBe(false)
  })
})

describe('the menu and the host', () => {
  it('puts the three items into the View menu after the grid items, behind a separator', () => {
    const { doc } = setup()
    installSplitWindowMenuItems(doc, 'ko')
    installSplitWindowMenuItems(doc, 'ko')
    const items = [...doc.querySelectorAll('.menu-dropdown > *')].map(
      (n) => (n as HTMLElement).dataset.cmd ?? n.className,
    )
    expect(items).toEqual([
      'view:toggle-grid',
      'view:grid-settings',
      'md-sep',
      SPLIT_SIDE,
      SPLIT_STACK,
      SPLIT_OFF,
    ])
    expect(doc.querySelector(`[data-cmd="${SPLIT_SIDE}"]`)?.textContent).toBe(
      SPLIT_MENU_ITEMS[0][2],
    )
  })

  it('labels the commands in Korean, and in English for any other language', () => {
    expect(splitWindowCommands('ko').map((c) => c.label)).toEqual(SPLIT_MENU_ITEMS.map((i) => i[2]))
    expect(splitWindowCommands('ja').map((c) => c.label)).toEqual(SPLIT_MENU_ITEMS.map((i) => i[3]))
  })

  it('opens the window function the app calls, through the studio dispatcher', () => {
    const { win, services, commands } = setup()
    const dispatcher = {
      dispatch: vi.fn((id: string) => {
        commands[id].execute(services)
        return true
      }),
    }
    const host = win as unknown as { __ieumSplitWindow?: (o: string) => boolean }
    installSplitWindowHost(host, dispatcher)
    expect(host.__ieumSplitWindow?.('stack')).toBe(true)
    expect(dispatcher.dispatch).toHaveBeenCalledWith(SPLIT_STACK)
    expect(host.__ieumSplitWindow?.('off')).toBe(true)
    expect(dispatcher.dispatch).toHaveBeenLastCalledWith(SPLIT_OFF)
  })

  it('hands the shell request to the editor frame, holding it until the editor is up', () => {
    const app = readFileSync(join(__dirname, '../src/renderer/App.tsx'), 'utf8')
    expect(app).toMatch(/window\.aiOfficeSplit\?\.onDocumentSplit\?\.\(\(orientation\) => \{/)
    expect(app).toMatch(/if \(phase === 'ready' && runDocumentSplit\(orientation\)\) return/)
    expect(app).toMatch(/pendingDocumentSplitRef\.current = orientation/)
    expect(app).toMatch(/frame\.__ieumSplitWindow\(orientation\)/)
  })

  it('registers the commands, the menu items and the host function in the studio', () => {
    const main = [
      "import { initI18n, t } from '@/i18n/index.ts';",
      'registry.registerAll(toolCommands);',
    ].join('\n')
    const patched = applyPatch('studio-split-window', main)
    expect(patched).toContain(`from '${SPLIT_WINDOW_MODULE}'`)
    expect(patched).toContain('registry.registerAll(splitWindowCommands(getLocale()));')
    expect(patched).toContain('installSplitWindowMenuItems(document, getLocale());')
    expect(patched).toContain('installSplitWindowHost(window, dispatcher);')
  })
})
