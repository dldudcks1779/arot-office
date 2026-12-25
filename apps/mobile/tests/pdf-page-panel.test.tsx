// The page previews of the PDF editor: a docked panel at the start side of the document on wide
// windows and the same list in a sheet on narrow ones. A press goes to the page, the current page
// is marked, only the cells near the list's view exist, and nothing is drawn (or moved) under a
// pen. What the pictures hold is in pdf-page-panel-pictures.test.tsx.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PAGE_PANEL_KEY } from '../src/renderer/editors/pdf/view/thumbs/pagePanelPref'
import { SYSTEM_BACK } from '../src/renderer/shell/backStack'
import {
  allDrawn,
  cell,
  cellPages,
  cells,
  click,
  currentCell,
  drawn,
  finish,
  ko,
  mount,
  open,
  openPanel,
  pageHeight,
  pageTop,
  pageWidth,
  panel,
  PANEL_W,
  pdf,
  penOn,
  pointer,
  pressTool,
  q,
  relayout,
  resizeTo,
  rest,
  ROW_H,
  scrollEl,
  scrollTo,
  setUp,
  setUpOnce,
  setWidth,
  shownThumbs,
  stroke,
  tap,
  tearDown,
  tearDownOnce,
  thumbs,
  toggle,
  touch,
  until,
  VIEW_H,
  wait,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const pressKey = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
  })

describe('the docked panel of wide windows', () => {
  it('opens from the header in view and edit mode, goes to a page and stays open', async () => {
    const { doc } = await open(await pdf(12))
    const screen = mount(doc)
    await rest()
    expect(panel()).toBeNull()
    expect(toggle().textContent).toBe('쪽 미리보기')
    expect(toggle().getAttribute('aria-pressed')).toBe('false')

    await openPanel()
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(panel()!.getAttribute('aria-label')).toBe('쪽 미리보기')
    expect(toggle().getAttribute('aria-controls')).toBe(panel()!.id)
    expect(currentCell()).toEqual([0])
    expect(cell(1)!.getAttribute('aria-label')).toBe('2쪽')

    click(cell(3))
    await rest()
    expect(scrollEl().scrollTop).toBe(pageTop(3) - 8)
    expect(currentCell()).toEqual([3])
    expect(q('pdf-page-chip')!.textContent).toBe('4 / 12')
    expect(panel()).not.toBeNull()

    // the same panel in edit mode; Back ends the editing, not the panel
    screen.set({ mode: 'edit' })
    await rest()
    click(cell(4))
    await rest()
    expect(currentCell()).toEqual([4])
    const back = (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!
    act(() => void back())
    await rest()
    expect(screen.state.mode).toBe('view')
    expect(panel()).not.toBeNull()

    click(toggle())
    expect(panel()).toBeNull()
  }, 60_000)

  it('is read after the document, with the focus where it belongs', async () => {
    const { doc } = await open(await pdf(5))
    mount(doc)
    await rest()
    toggle().focus()
    click(toggle())
    await rest()
    const stage = q('pdf-stage')!
    expect(stage.compareDocumentPosition(panel()!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    // opened without a pointer: the focus goes to the current page's cell, one Tab stop in all
    expect(document.activeElement).toBe(cell(0))
    expect(cells().filter((el) => el.tabIndex === 0)).toEqual([cell(0)])
    pressKey('ArrowDown')
    expect(document.activeElement).toBe(cell(1))
    pressKey('End')
    expect(document.activeElement).toBe(cell(4))
    pressKey('Home')
    expect(document.activeElement).toBe(cell(0))
    // the panel goes with the focus inside: back to its button
    click(toggle())
    expect(document.activeElement).toBe(toggle())
    // a tap opens it without taking the focus
    tap(toggle(), 'touch')
    expect(panel()).not.toBeNull()
    expect(panel()!.contains(document.activeElement)).toBe(false)
  }, 60_000)

  it('keeps the cell with the focus when the list moves on', async () => {
    const { doc } = await open(await pdf(60))
    mount(doc)
    await openPanel()
    act(() => cell(1)!.focus())
    const focused = cell(1)
    scrollTo(scrollEl(), pageTop(40))
    await wait(250)
    expect(currentCell()).toEqual([40])
    expect(document.activeElement).toBe(focused)
    pressKey('ArrowDown')
    expect(document.activeElement).toBe(cell(2))
  }, 60_000)

  it('remembers on the device whether it is open', async () => {
    const { doc } = await open(await pdf(3))
    const first = mount(doc)
    await openPanel()
    expect(window.localStorage.getItem(PAGE_PANEL_KEY)).toBe('open')
    first.unmount()
    mount(doc)
    expect(panel()).not.toBeNull()
    click(toggle())
    expect(window.localStorage.getItem(PAGE_PANEL_KEY)).toBe('closed')
  }, 60_000)

  it('keeps the page and its place when the width changes, and stays fitted to it', async () => {
    const { doc } = await open(await pdf(9))
    mount(doc)
    await rest()
    expect(pageWidth(0)).toBe(1000 - 16)
    scrollTo(scrollEl(), pageTop(4) - 100)
    await rest()
    const below = () => pageTop(4) - scrollEl().scrollTop
    await openPanel()
    expect(pageWidth(0)).toBe(1000 - PANEL_W - 16)
    expect(below()).toBe(100)
    expect(currentCell()).toEqual([4])

    // inside a long page: what is a third down the view stays there
    scrollTo(scrollEl(), pageTop(4) + 300)
    const share = () => (scrollEl().scrollTop + VIEW_H / 3 - pageTop(4)) / pageHeight(4)
    const before = share()
    click(toggle())
    relayout()
    await rest()
    expect(pageWidth(0)).toBe(1000 - 16)
    expect(share()).toBeCloseTo(before, 2)

    // the start of the document stays the start
    scrollTo(scrollEl(), 0)
    await openPanel()
    expect(scrollEl().scrollTop).toBe(0)
  }, 60_000)

  it('marks the page it went to, also a last one that cannot reach the top', async () => {
    const low = await pdf(8, (d) => d.getPages().forEach((p) => p.setSize(400, 100)))
    const { doc } = await open(low)
    mount(doc)
    await openPanel()
    for (const at of [2, 3, 1]) {
      click(cell(at))
      await rest()
      expect(currentCell()).toEqual([at])
      expect(q('pdf-page-chip')!.textContent).toBe(`${at + 1} / 8`)
    }
    scrollTo(q('pdf-page-panel')!, ROW_H * 6)
    await rest()
    click(cell(7))
    await rest()
    expect(currentCell()).toEqual([7])
    // it still is after the panel gave its room back
    click(toggle())
    relayout()
    await rest()
    expect(q('pdf-page-chip')!.textContent).toBe('8 / 8')
    // scrolling the document takes over again
    scrollTo(scrollEl(), 0)
    await rest()
    expect(q('pdf-page-chip')!.textContent).not.toBe('8 / 8')
  }, 60_000)

  it('counts the page it went to until the view moves on, over a save too', async () => {
    const low = await pdf(8, (d) => d.getPages().forEach((p) => p.setSize(400, 100)))
    const { doc, edit } = await open(low)
    mount(doc, { mode: 'edit' })
    await openPanel()
    const chip = () => q('pdf-page-chip')!.textContent
    scrollTo(q('pdf-page-panel')!, ROW_H * 6)
    await rest()
    click(cell(7))
    await rest()
    expect(chip()).toBe('8 / 8')
    act(() => {
      const op = { op: 'rotatePages', pages: [0], dir: 90 }
      expect(edit.services.dispatch([op] as never).failures).toEqual([])
    })
    act(() => void edit.services.undo())
    const ink = { kind: 'ink', pageIndex: 7, color: [1, 0, 0], width: 2, paths: [[50, 30, 90, 30]] }
    act(() => {
      const plan = edit.services.dispatch([{ op: 'addDrawing', drawing: ink }] as never)
      expect(plan.failures).toEqual([])
    })
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    await rest()
    expect(chip()).toBe('8 / 8')
    expect(currentCell()).toEqual([7])
    // away and back to the very same place by hand: read by position again
    const end = scrollEl().scrollTop
    scrollTo(scrollEl(), 0)
    scrollTo(scrollEl(), end)
    await rest()
    expect(chip()).toBe('6 / 8')
  }, 60_000)

  it('steps aside for the AI panel below 1200px and comes back after it', async () => {
    const { doc } = await open(await pdf(4))
    const screen = mount(doc)
    await openPanel()
    screen.set({ ai: true })
    expect(panel()).toBeNull()
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    screen.set({ ai: false })
    expect(panel()).not.toBeNull()
    // its button takes the room back
    screen.set({ ai: true })
    click(toggle())
    expect(screen.state.ai).toBe(false)
    expect(panel()).not.toBeNull()
    // from 1200px both stand
    screen.set({ ai: true })
    await resizeTo(1280)
    expect(q('tablet-ai-dock')).not.toBeNull()
    expect(panel()).not.toBeNull()
    expect(window.localStorage.getItem(PAGE_PANEL_KEY)).toBe('open')
  }, 60_000)

  it('leaves every writing tool within reach where it takes room from their row', async () => {
    setWidth(840)
    const { doc } = await open(await pdf(3))
    mount(doc, { mode: 'edit' })
    await rest()
    const row = () =>
      [...q('pdf-ink-bar')!.querySelectorAll<HTMLElement>('.ds-edit-bar-scroll button')].map(
        (el) => el.dataset.item,
      )
    const all = row()
    expect(all).toHaveLength(13)
    expect(all.slice(-3)).toEqual(['sign', 'shapes', 'zoom'])
    await openPanel()
    expect(row()).toEqual(all.slice(0, 11))
    click(q('pdf-ink-more'))
    expect(q('pdf-ink-more-shapes')!.textContent).toBe(ko('pdfInkShapes'))
    expect(q('pdf-ink-more-zoom')).not.toBeNull()
    // the one that is on stands in the row, another gives way
    click(q('pdf-ink-more-shapes'))
    await rest(120)
    expect(q('pdf-ink-shapes')!.getAttribute('aria-pressed')).toBe('true')
    expect(row()).toEqual([...all.slice(0, 10), 'shapes'])
    click(toggle())
    relayout()
    await rest()
    expect(row()).toEqual(all)
  }, 60_000)

  it('stands at the start side in both writing directions', () => {
    const css = readFileSync(resolve(__dirname, '../src/renderer/shell/shell.css'), 'utf8')
    const rule = css.slice(css.indexOf('.mobile-start-panel {')).split('}')[0]!
    expect(rule).toContain('order: -1')
    expect(rule).toContain('border-inline-end')
    expect(rule).not.toMatch(/-(left|right):/)
    // the cutout of a phone held sideways is at the panel's edge, no longer at the document's
    expect(rule).toContain('width: calc(var(--m-start-panel-w) + var(--start-panel-safe))')
    expect(rule).toContain('padding-inline-start: var(--start-panel-safe)')
    const safe = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0]!
    expect(rule).toContain('--start-panel-safe: var(--m-safe-left)')
    expect(safe("html[dir='rtl'] .mobile-start-panel")).toContain('var(--m-safe-right)')
    const stage = '.mobile-editor-stage[data-start-panel]'
    expect(safe(`html:not([dir='rtl']) ${stage}`)).toContain('--m-safe-left: 0px')
    expect(safe(`html[dir='rtl'] ${stage}`)).toContain('--m-safe-right: 0px')
  })

  it('goes the other way with the arrows in a right-to-left language', async () => {
    const { doc } = await open(await pdf(5))
    mount(doc)
    await openPanel()
    q('pdf-page-thumbs')!.style.direction = 'rtl'
    act(() => cell(1)!.focus())
    pressKey('ArrowLeft')
    expect(document.activeElement).toBe(cell(2))
  }, 60_000)

  it('is there for a protected document and not for a lost one', async () => {
    const { doc, edit } = await open(await pdf(3), { readOnlyReason: 'encrypted', encrypted: true })
    mount(doc)
    expect(q('editor-mode-toggle')).toBeNull()
    await openPanel()
    click(cell(2))
    await rest()
    expect(currentCell()).toEqual([2])
    // what it is opened from again is no PDF: the document is lost
    await act(async () => {
      await edit.services.reopenFromBytes(new Uint8Array([1, 2, 3])).catch(() => {})
    })
    expect(q('pdf-reload-lost')).not.toBeNull()
    expect(panel()).toBeNull()
    expect(q('pdf-page-panel-toggle')).toBeNull()
  }, 60_000)
})

describe('a long document and a writing hand', () => {
  it('mounts only the cells near its view, however long the document', async () => {
    const { doc } = await open(await pdf(1000))
    mount(doc)
    await rest()
    await openPanel()
    expect(cells().length).toBeLessThan(10)
    expect(q('pdf-page-thumbs')!.querySelector('li')!.getAttribute('aria-setsize')).toBe('1000')
    await allDrawn()
    const canvases = thumbs().map((r) => r.canvas)

    const list = q('pdf-page-panel')!
    scrollTo(list, ROW_H * 700)
    await rest()
    expect(cells().length).toBeLessThan(10)
    expect(cellPages()).toContain(701)
    // the bitmaps that left are given back at once
    expect(canvases.every((c) => c.width === 0)).toBe(true)
    // the rows that are not there keep their room
    const room = (name: string) =>
      parseFloat(q('pdf-page-thumbs')!.style.getPropertyValue(`--ds-thumb-${name}`))
    expect(room('before') + room('after') + cells().length * ROW_H).toBe(1000 * ROW_H)
    await allDrawn()

    // the list follows the document, with the current page in sight
    await wait(550)
    scrollTo(scrollEl(), pageTop(300))
    await wait(200)
    expect(currentCell()).toEqual([300])
    const row = ROW_H * 300 - list.scrollTop
    expect(row).toBeGreaterThanOrEqual(0)
    expect(row + ROW_H).toBeLessThanOrEqual(VIEW_H)
  }, 180_000)

  it('lays out only the pages near the view when its width changes', async () => {
    const { doc } = await open(await pdf(300))
    mount(doc, { mode: 'edit' })
    await rest()
    const boxes = () =>
      [...document.querySelectorAll<HTMLElement>('.m-pdf-page')].map((el) =>
        Number(el.dataset.page),
      )
    expect(boxes().length).toBeLessThan(20)
    const columnHeight = () =>
      parseFloat(document.querySelector<HTMLElement>('.m-pdf-pages')!.style.height)
    const before = columnHeight()
    await openPanel()
    expect(boxes().length).toBeLessThan(20)
    expect(columnHeight()).toBeLessThan(before)
    expect(columnHeight()).toBeGreaterThan(300 * pageHeight(0))
    // far away, with an open text box: its page stays
    pressTool('pdf-tool-textbox')
    const at = { pointerType: 'touch', pointerId: 5, clientX: 80, clientY: 700 }
    pointer(q('pdf-text-catcher-0')!, 'pointerdown', at)
    pointer(q('pdf-text-catcher-0')!, 'pointerup', at)
    await until(() => q('pdf-text-draft') !== null, 'the box is open')
    const box = q('pdf-text-draft')
    scrollTo(scrollEl(), pageTop(200))
    await rest()
    await until(() => currentCell()[0] === 200, 'the list has followed')
    expect(q('pdf-text-draft')).toBe(box)
    expect(boxes()[0]).toBe(0)
    expect(boxes()[1]).toBeGreaterThan(180)
    expect(boxes()).toContain(205)
  }, 120_000)

  it('draws one preview at a time, behind the page on screen', async () => {
    const { doc } = await open(await pdf(5))
    drawn.hold = true
    mount(doc)
    await rest()
    expect(drawn.renders.length).toBeGreaterThan(0)
    await openPanel()
    // the pages of the viewer are still being drawn
    expect(thumbs()).toEqual([])
    await until(() => {
      if (thumbs().length === 0) finish()
      return thumbs().length > 0
    }, 'the first preview starts')
    await rest()
    expect(thumbs()).toHaveLength(1)
    finish()
    await rest()
    expect(thumbs()).toHaveLength(2)
    expect(thumbs()[0]!.done).toBe(true)
    expect(thumbs()[0]!.canvas).not.toBe(thumbs()[1]!.canvas)
  }, 60_000)

  it('draws nothing while a pen is down, and starts after a rest', async () => {
    const { doc, edit } = await open(await pdf(30))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    const layer = penOn(0)
    const pen = { pointerType: 'pen', pointerId: 7, clientX: 50, clientY: 50, buttons: 1 }
    drawn.renders = []
    pointer(layer, 'pointerdown', pen)
    // the list moves and a page turns meanwhile: the pictures wait
    scrollTo(q('pdf-page-panel')!, ROW_H * 15)
    act(() => {
      const plan = edit.services.dispatch([{ op: 'rotatePages', pages: [16], dir: 90 }] as never)
      expect(plan.failures).toEqual([])
    })
    await wait(700)
    expect(thumbs()).toEqual([])
    pointer(layer, 'pointermove', { ...pen, clientX: 90 })
    pointer(layer, 'pointerup', { ...pen, clientX: 90, buttons: 0 })
    await wait(200)
    expect(thumbs()).toEqual([])
    await until(() => thumbs().length > 0, 'they are drawn once the pen rests')
  }, 60_000)

  it('stops a preview under way for the pen and goes on with it afterwards', async () => {
    const { doc } = await open(await pdf(30))
    mount(doc, { mode: 'edit' })
    await openPanel()
    await allDrawn()
    const layer = penOn(0)
    const pen = { pointerType: 'pen', pointerId: 7, clientX: 50, clientY: 50, buttons: 1 }
    drawn.renders = []
    scrollTo(q('pdf-page-panel')!, ROW_H * 15)
    // the pen comes down between the request of a render and its first paint
    drawn.hold = true
    await until(() => thumbs().length === 1, 'a preview is under way')
    pointer(layer, 'pointerdown', pen)
    finish()
    await wait(300)
    expect(thumbs()).toHaveLength(1)
    pointer(layer, 'pointerup', { ...pen, buttons: 0 })
    drawn.hold = false
    await allDrawn()
    expect(thumbs().some((r) => r.cancelled)).toBe(false)
  }, 60_000)

  it('does not move the page under a stroke, and the hand beside the pen presses nothing', async () => {
    const { doc, edit } = await open(await pdf(8))
    mount(doc, { mode: 'edit' })
    await openPanel()
    const layer = penOn(0)
    const pen = { pointerType: 'pen', pointerId: 7, clientX: 50, clientY: 50, buttons: 1 }
    pointer(layer, 'pointerdown', pen)
    const width = pageWidth(0)
    tap(cell(3)!, 'touch', 31)
    tap(toggle(), 'touch', 32)
    expect(panel()).not.toBeNull()
    // the window changes all the same: the pages wait for the pen
    await resizeTo(1100)
    expect(pageWidth(0)).toBe(width)
    pointer(layer, 'pointermove', { ...pen, clientX: 90, clientY: 80 })
    pointer(layer, 'pointermove', { ...pen, clientX: 140, clientY: 60 })
    pointer(layer, 'pointerup', { ...pen, clientX: 140, clientY: 60, buttons: 0 })
    await rest()
    expect(pageWidth(0)).toBe(1100 - PANEL_W - 16)
    expect(currentCell()).toEqual([0])
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
  }, 60_000)

  it('answers while a thumb rests on the page', async () => {
    const { doc } = await open(await pdf(8))
    mount(doc)
    await rest()
    pointer(scrollEl(), 'pointerdown', { pointerType: 'touch', pointerId: 61 })
    await openPanel()
    expect(panel()).not.toBeNull()
    await allDrawn()
    // the browser makes no click of a tap, and scrolls nothing, while the thumb is down
    const thumb = { on: scrollEl(), x: 900, y: 700 }
    const finger = { pointerType: 'touch', pointerId: 62, isPrimary: false }
    const down = (on: Element, y: number) => {
      pointer(on, 'pointerdown', finger)
      touch(on, 'touchstart', [thumb, { on, x: 80, y }])
    }
    const up = (on: Element, y: number) => {
      pointer(on, 'pointerup', finger)
      return touch(on, 'touchend', [thumb], { on, x: 80, y })
    }
    const on = cell(2)!
    down(on, 300)
    // no second click where a browser does make one
    expect(up(on, 303).defaultPrevented).toBe(true)
    await rest()
    expect(currentCell()).toEqual([2])

    // a swipe moves the list by as much, and picks nothing
    const box = q('pdf-page-panel')!
    scrollTo(box, 100)
    const from = cell(1)!
    down(from, 600)
    for (const y of [580, 500, 400])
      expect(touch(from, 'touchmove', [thumb, { on: from, x: 80, y }]).defaultPrevented).toBe(true)
    expect(box.scrollTop).toBe(280)
    up(from, 400)
    await rest()
    expect(currentCell()).toEqual([2])

    // a hand that rests is no tap
    down(cell(3)!, 300)
    await wait(600)
    up(cell(3)!, 300)
    await rest()
    expect(currentCell()).toEqual([2])

    // alone, a finger is the browser's: nothing is taken from it
    pointer(scrollEl(), 'pointerup', { pointerType: 'touch', pointerId: 61 })
    const alone = cell(3)!
    touch(alone, 'touchstart', [{ on: alone, x: 80, y: 600 }])
    const move = touch(alone, 'touchmove', [{ on: alone, x: 80, y: 500 }])
    expect(move.defaultPrevented).toBe(false)
    touch(alone, 'touchend', [], { on: alone, x: 80, y: 500 })
  }, 60_000)

  it('scrolls the page beside a resting thumb with the text highlighter on, until it paints', async () => {
    const { doc } = await open(await pdf(8))
    mount(doc, { mode: 'edit' })
    await openPanel()
    pressTool('pdf-tool-highlighter')
    await until(() => q('pdf-annot-surface-0')?.dataset.runs === 'ready', 'the text is read')
    const on = q('pdf-annot-surface-0')!
    const thumb = { on: cell(1)!, x: 80, y: 400 }
    const drag = (points: [number, number][]) => {
      const finger = ([clientX, clientY]: [number, number], buttons = 1): PointerEventInit => ({
        pointerType: 'touch',
        pointerId: 72,
        isPrimary: false,
        clientX,
        clientY,
        buttons,
      })
      const last = points.at(-1)!
      const [first, ...rest] = points
      pointer(on, 'pointerdown', finger(first!))
      touch(on, 'touchstart', [thumb, { on, x: first![0], y: first![1] }])
      for (const at of rest) {
        pointer(on, 'pointermove', finger(at))
        touch(on, 'touchmove', [thumb, { on, x: at[0], y: at[1] }])
      }
      const painted = q('pdf-annot-preview') !== null
      pointer(on, 'pointerup', finger(last, 0))
      touch(on, 'touchend', [thumb], { on, x: last[0], y: last[1] })
      return painted
    }
    pointer(cell(1)!, 'pointerdown', { pointerType: 'touch', pointerId: 71 })
    touch(cell(1)!, 'touchstart', [thumb])
    expect(
      drag([
        [500, 600],
        [502, 560],
        [504, 300],
      ]),
    ).toBe(false)
    await rest()
    const scrolled = scrollEl().scrollTop
    expect(scrolled).toBeGreaterThan(250)
    // sideways it paints, and the page stays
    expect(
      drag([
        [200, 600],
        [240, 602],
        [420, 610],
      ]),
    ).toBe(true)
    await rest()
    expect(scrollEl().scrollTop).toBe(scrolled)
  }, 60_000)

  it('leaves the page to the other hand while a thumb rests on the panel', async () => {
    const { doc, edit } = await open(await pdf(8))
    const screen = mount(doc)
    await openPanel()
    const column = document.querySelector<HTMLElement>('.m-pdf-pages')!
    const width = pageWidth(0)
    const thumb = { on: cell(1)!, x: 80, y: 400 }
    const page = (selector: string) =>
      document.querySelector(`.m-pdf-page[data-page="0"]${selector}`)!
    touch(cell(1)!, 'touchstart', [thumb])

    // one finger scrolls (the browser would not, with a second touch elsewhere), and zooms nothing
    const on = page('')
    touch(on, 'touchstart', [thumb, { on, x: 500, y: 600 }])
    for (const y of [580, 450, 300]) touch(on, 'touchmove', [thumb, { on, x: 500, y }])
    expect(column.style.transform).not.toMatch(/scale\((?!1\))/)
    touch(on, 'touchend', [thumb])
    await rest()
    expect(column.style.transform).toBe('')
    expect(pageWidth(0)).toBe(width)
    expect(scrollEl().scrollTop).toBeGreaterThan(270)
    expect(scrollEl().scrollTop).toBeLessThanOrEqual(300)

    // two fingers on the page zoom as ever, the thumb aside
    const pair = (gap: number) => [
      thumb,
      { on, x: 400 - gap, y: 300 },
      { on, x: 400 + gap, y: 300 },
    ]
    touch(on, 'touchstart', pair(50))
    touch(on, 'touchmove', pair(150))
    expect(column.style.transform).toMatch(/scale\(2\./)
    touch(on, 'touchmove', pair(50))
    touch(on, 'touchend', [thumb])
    await rest()

    // a finger's stroke stays under the finger
    scrollTo(scrollEl(), 0)
    screen.set({ mode: 'edit' })
    await rest()
    const held = pageWidth(0)
    const layer = penOn(0)
    const finger = (clientX: number, buttons = 1): PointerEventInit => ({
      pointerType: 'touch',
      pointerId: 7,
      isPrimary: false,
      clientX,
      clientY: 80,
      buttons,
    })
    pointer(cell(1)!, 'pointerdown', { pointerType: 'touch', pointerId: 6 })
    pointer(layer, 'pointerdown', finger(50))
    touch(layer, 'touchstart', [thumb, { on: layer, x: 50, y: 80 }])
    for (const x of [90, 150, 200]) {
      pointer(layer, 'pointermove', finger(x))
      touch(layer, 'touchmove', [thumb, { on: layer, x, y: 80 }])
      expect(column.style.transform).toBe('')
    }
    pointer(layer, 'pointerup', finger(200, 0))
    touch(layer, 'touchend', [thumb])
    await rest()
    expect(pageWidth(0)).toBe(held)
    expect(scrollEl().scrollTop).toBe(0)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)

    // a tap of the text box tool is a tap of its own
    pointer(cell(1)!, 'pointerup', { pointerType: 'touch', pointerId: 6 })
    pressTool('pdf-tool-textbox')
    pointer(cell(1)!, 'pointerdown', { pointerType: 'touch', pointerId: 8 })
    const at = { pointerType: 'touch', pointerId: 9, isPrimary: false, clientX: 80, clientY: 700 }
    pointer(q('pdf-text-catcher-0')!, 'pointerdown', at)
    pointer(q('pdf-text-catcher-0')!, 'pointerup', at)
    await until(() => q('pdf-text-draft') !== null, 'the box is open')
  }, 60_000)

  it('does not take a palm that came before the pen and went after it for a press', async () => {
    const { doc } = await open(await pdf(8))
    mount(doc, { mode: 'edit' })
    await openPanel()
    const layer = penOn(0)
    pointer(cell(2)!, 'pointerdown', { pointerType: 'touch', pointerId: 31 })
    stroke(layer, [
      [40, 60],
      [90, 80],
    ])
    const lift = () => {
      pointer(cell(2)!, 'pointerup', { pointerType: 'touch', pointerId: 31 })
      act(() => void cell(2)!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
    }
    lift()
    await rest()
    expect(currentCell()).toEqual([0])
    // the next press is meant
    tap(cell(2)!, 'touch', 32)
    await rest()
    expect(currentCell()).toEqual([2])
  }, 60_000)

  it('takes a pen like a finger, and nothing on the panel writes, undoes or erases', async () => {
    const { doc, edit } = await open(await pdf(8))
    mount(doc, { mode: 'edit' })
    await openPanel()
    stroke(penOn(0), [
      [40, 60],
      [90, 80],
      [140, 55],
    ])
    const before = edit.store.getSnapshot()
    await rest()
    tap(cell(2)!, 'pen', 41)
    await rest()
    expect(currentCell()).toEqual([2])
    stroke(cell(1)!, [
      [10, 10],
      [30, 60],
    ])
    // two fingers tapped together undo on the pages, not here
    const finger = (pointerId: number) => ({
      pointerType: 'touch',
      pointerId,
      isPrimary: pointerId === 51,
    })
    for (const id of [51, 52]) pointer(cell(1)!, 'pointerdown', finger(id))
    for (const id of [51, 52]) pointer(cell(1)!, 'pointerup', finger(id))
    await rest()
    expect(edit.store.getSnapshot()).toBe(before)
    // the tool is still on
    expect(q('pdf-ink-write-layer-2')).not.toBeNull()
  }, 60_000)

  it('leaves an open text box open', async () => {
    const { doc } = await open(await pdf(8))
    mount(doc, { mode: 'edit' })
    await openPanel()
    pressTool('pdf-tool-textbox')
    const at = { pointerType: 'touch', pointerId: 5, clientX: 80, clientY: 700 }
    pointer(q('pdf-text-catcher-0')!, 'pointerdown', at)
    pointer(q('pdf-text-catcher-0')!, 'pointerup', at)
    await until(() => q('pdf-text-draft') !== null, 'the box is open')
    tap(cell(3)!, 'touch')
    await rest()
    expect(currentCell()).toEqual([3])
    expect(q('pdf-text-draft')).not.toBeNull()
  }, 60_000)

  it('does not pull the list from under the finger that scrolls it', async () => {
    const { doc } = await open(await pdf(60))
    mount(doc)
    await openPanel()
    const list = q('pdf-page-panel')!
    const held = cell(1)!
    touch(held, 'touchstart', [{ on: held }])
    scrollTo(list, ROW_H * 30)
    // the cell under the finger has left the list, and the finger is still there
    expect(held.isConnected).toBe(false)
    await wait(600)
    scrollTo(scrollEl(), pageTop(4))
    await wait(200)
    expect(list.scrollTop).toBe(ROW_H * 30)
    touch(held, 'touchend', [])
    scrollTo(scrollEl(), pageTop(6))
    await wait(200)
    expect(list.scrollTop).toBeLessThan(ROW_H * 7)
    expect(currentCell()).toEqual([6])
  }, 60_000)

  it('catches up with the document once a resting hand has left the list', async () => {
    const { doc } = await open(await pdf(60))
    mount(doc)
    await openPanel()
    const list = q('pdf-page-panel')!
    const held = cell(1)!
    touch(held, 'touchstart', [{ on: held }])
    scrollTo(scrollEl(), pageTop(20))
    await wait(700)
    expect(list.scrollTop).toBe(0)
    touch(held, 'touchend', [])
    await wait(200)
    expect(list.scrollTop).toBe(0)
    await until(() => currentCell()[0] === 20, 'the current page is in sight')
    // where the person scrolled it since the page changed is where they want it
    scrollTo(scrollEl(), pageTop(30))
    scrollTo(list, 0)
    await wait(900)
    expect(list.scrollTop).toBe(0)
  }, 60_000)
})

describe('the sheet of narrow windows', () => {
  const openSheet = async () => {
    click(q('editor-more-btn'))
    click(q('editor-more-pdfPageThumbs'))
    await rest(120)
  }

  it('opens from [⋯], and a press closes it and goes there', async () => {
    setWidth(390)
    const { doc } = await open(await pdf(9))
    mount(doc)
    await rest()
    expect(q('pdf-page-panel-toggle')).toBeNull()
    await openSheet()
    expect(q('pdf-page-thumb-sheet')!.querySelector('h2')!.textContent).toBe('쪽 미리보기')
    expect(currentCell()).toEqual([0])
    expect(cell(1)!.textContent).toBe(ko('homePageThumbCount', { n: 2 }))
    await until(() => shownThumbs() > 0, 'the pictures come')
    click(cell(2))
    await rest(120)
    expect(q('pdf-page-thumb-sheet')).toBeNull()
    expect(scrollEl().scrollTop).toBe(pageTop(2) - 8)
    // Back closes the sheet
    await openSheet()
    expect(currentCell()).toEqual([2])
    act(() => window.history.back())
    await rest(120)
    expect(q('pdf-page-thumb-sheet')).toBeNull()
  }, 60_000)

  it('has no row for it on wide windows', async () => {
    const { doc } = await open(await pdf(2))
    mount(doc)
    click(q('editor-more-btn'))
    expect(q('editor-more-pdfGoToPage')).not.toBeNull()
    expect(q('editor-more-pdfPageThumbs')).toBeNull()
  }, 60_000)

  it('hands over at 840px both ways without leaving a Back step behind', async () => {
    setWidth(700)
    const { doc } = await open(await pdf(9))
    const screen = mount(doc)
    await rest(120)
    const layer = () => (window.history.state as { ieumBackLayer?: number }).ieumBackLayer
    const plain = layer()
    await openSheet()
    expect(layer()).not.toBe(plain)

    await resizeTo(1000)
    await rest(120)
    expect(q('pdf-page-thumb-sheet')).toBeNull()
    expect(panel()).not.toBeNull()
    expect(layer()).toBe(plain)

    // narrow again: the panel goes, no sheet comes unasked, and no Back step is left over
    await resizeTo(700)
    await rest(120)
    expect(panel()).toBeNull()
    expect(q('pdf-page-thumb-sheet')).toBeNull()
    expect(layer()).toBe(plain)
    screen.set({ mode: 'edit' })
    await rest(120)
    act(() => window.history.back())
    await rest(120)
    expect(screen.state.mode).toBe('view')

    await resizeTo(1000)
    expect(panel()).not.toBeNull()
  }, 60_000)
})
