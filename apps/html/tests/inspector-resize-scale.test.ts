import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const PAGE = `<!doctype html><html><body>
  <div id="stage" style="transform: scale(0.5)">
    <div id="card" data-gx-sid="2" style="width: 400px; height: 200px; box-sizing: border-box; padding: 10px; border: 2px solid">Card</div>
    <img id="pic" data-gx-sid="3" style="width: 200px; height: 100px" alt="pic" />
    <svg id="glyph" data-gx-sid="6" style="width: 300px; height: 150px"></svg>
  </div>
  <div id="plain" data-gx-sid="4" style="width: 300px; height: 150px; padding: 10px; border: 2px solid">Plain</div>
  <div id="row" data-gx-sid="5" style="width: 600px">
    <img id="slide" data-gx-sid="7" style="width: 200px; height: 100px" alt="slide" />
  </div>
</body></html>`

let dom: JSDOM | null = null

afterEach(() => {
  dom?.window.close()
  dom = null
})

function rect(left: number, top: number, width: number, height: number): DOMRect {
  const box = {
    x: left,
    y: top,
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
  }
  return { ...box, toJSON: () => box } as DOMRect
}

/** jsdom lays nothing out: give the element its layout box and the rect a scale maps it to */
function lay(el: Element, w: number, h: number, scale = 1, left = 0, top = 0) {
  Object.defineProperty(el, 'offsetWidth', { value: w, configurable: true })
  Object.defineProperty(el, 'offsetHeight', { value: h, configurable: true })
  el.getBoundingClientRect = () => rect(left, top, w * scale, h * scale)
}

function openPage() {
  dom = new JSDOM(PAGE, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  const page = window.document
  Object.defineProperty(page, 'elementFromPoint', { value: () => null, configurable: true })
  const card = page.getElementById('card')!
  const pic = page.getElementById('pic')!
  const glyph = page.getElementById('glyph')!
  const plain = page.getElementById('plain')!
  const row = page.getElementById('row')!
  const slide = page.getElementById('slide')!
  lay(card, 400, 200, 0.5)
  lay(pic, 200, 100, 0.5)
  lay(glyph, 300, 150, 0.5)
  Object.defineProperty(glyph, 'offsetWidth', { value: 0, configurable: true })
  Object.defineProperty(glyph, 'offsetHeight', { value: 0, configurable: true })
  lay(plain, 324, 174, 1)
  lay(row, 600, 100, 0.5)
  Object.defineProperty(row, 'clientWidth', { value: 600, configurable: true })
  lay(slide, 200, 100, 0.5)
  const messages: Array<Record<string, unknown>> = []
  window.addEventListener('message', (e) => {
    if (e.data && typeof e.data.type === 'string') messages.push(e.data)
  })
  // frame posts go out to the parent (the same window here): deliver them on the spot
  window.postMessage = ((data: unknown) => {
    window.dispatchEvent(new window.MessageEvent('message', { data }))
  }) as typeof window.postMessage
  const script = page.createElement('script')
  script.textContent = inspectorSource
  page.body.appendChild(script)
  const send = (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data }))
  const handle = (dir: string) =>
    page.querySelector(`[data-gx-inspector-handle="${dir}"]`) as HTMLElement
  const pointer = (target: EventTarget, type: string, x: number, y: number) =>
    target.dispatchEvent(
      new window.PointerEvent(type, {
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      }),
    )
  const mouse = (target: EventTarget, type: string, x: number, y: number, buttons: number) =>
    target.dispatchEvent(
      new window.MouseEvent(type, {
        button: 0,
        clientX: x,
        clientY: y,
        buttons,
        bubbles: true,
        cancelable: true,
      }),
    )
  const resizeMessages = () => messages.filter((m) => m.type === 'gx:resize')
  return {
    window,
    page,
    card,
    pic,
    glyph,
    plain,
    slide,
    send,
    handle,
    pointer,
    mouse,
    messages,
    resizeMessages,
  }
}

describe('resizing under a scale', () => {
  it('turns screen travel back into the scaled element layout px', () => {
    const { card, send, handle, pointer, resizeMessages } = openPage()
    send({ type: 'gx:select', sid: 2 })
    const se = handle('se')
    // the card is 400x200 laid out, drawn at half size: 50 screen px across is 100 layout px
    pointer(se, 'pointerdown', 100, 100)
    pointer(se, 'pointermove', 150, 130)
    pointer(se, 'pointerup', 150, 130)
    expect(card.style.width).toBe('500px')
    expect(card.style.height).toBe('260px')
    expect(resizeMessages()).toEqual([
      { type: 'gx:resize', sid: 2, styles: { width: '500px', height: '260px' }, version: 1 },
    ])
  })

  it('keeps an unscaled element box-sizing aware', () => {
    const { plain, send, handle, pointer, resizeMessages } = openPage()
    send({ type: 'gx:select', sid: 4 })
    const se = handle('se')
    // content-box: the 324x174 border box is 300x150 content plus 10px padding and 2px border
    pointer(se, 'pointerdown', 0, 0)
    pointer(se, 'pointermove', 10, 20)
    pointer(se, 'pointerup', 10, 20)
    expect(plain.style.width).toBe('310px')
    expect(plain.style.height).toBe('170px')
    expect(resizeMessages()).toEqual([
      { type: 'gx:resize', sid: 4, styles: { width: '310px', height: '170px' }, version: 1 },
    ])
  })

  it('keeps the aspect ratio of a replaced element in layout px', () => {
    const { pic, send, handle, pointer, resizeMessages } = openPage()
    send({ type: 'gx:select', sid: 3 })
    const se = handle('se')
    // 30 screen px across and 40 down at half size: 60x80 layout px, height follows the 2:1 ratio
    pointer(se, 'pointerdown', 10, 10)
    pointer(se, 'pointermove', 40, 50)
    pointer(se, 'pointerup', 40, 50)
    expect(pic.style.width).toBe('260px')
    expect(pic.style.height).toBe('130px')
    expect(resizeMessages()[0].styles).toEqual({ width: '260px', height: '130px' })
  })

  it('sizes an svg from its computed css width, not its empty offsetWidth', () => {
    const { glyph, send, handle, pointer } = openPage()
    send({ type: 'gx:select', sid: 6 })
    const se = handle('se')
    pointer(se, 'pointerdown', 0, 0)
    pointer(se, 'pointermove', 20, 10)
    pointer(se, 'pointerup', 20, 10)
    // 20 screen px across at half size is 40 layout px: 300 -> 340
    expect(glyph.style.width).toBe('340px')
  })
})

describe('sliding a replaced element sideways under a scale', () => {
  it('takes layout px from screen travel and snaps in screen px', () => {
    const { slide, send, mouse, messages } = openPage()
    send({ type: 'gx:select', sid: 7 })
    mouse(slide, 'mousedown', 100, 50, 1)
    // 8 screen px at scale 0.5 is 16 layout px: within the 8 screen px snap of the left edge
    mouse(slide, 'mousemove', 108, 50, 1)
    expect(slide.style.marginLeft).toBe('0px')
    expect(slide.style.marginRight).toBe('auto')
    // 40 screen px is 80 layout px: left alone, not snapped
    mouse(slide, 'mousemove', 140, 50, 1)
    expect(slide.style.marginLeft).toBe('80px')
    expect(slide.style.marginRight).toBe('auto')
    // 100 screen px is 200 layout px: the middle of the 400 px the image can travel
    mouse(slide, 'mousemove', 200, 50, 1)
    expect(slide.style.marginLeft).toBe('auto')
    expect(slide.style.marginRight).toBe('auto')
    // 200 screen px is 400 layout px: the right end
    mouse(slide, 'mousemove', 300, 50, 1)
    mouse(slide, 'mouseup', 300, 50, 0)
    expect(slide.style.marginLeft).toBe('auto')
    expect(slide.style.marginRight).toBe('0px')
    const commits = messages.filter((m) => m.type === 'gx:resize')
    expect(commits).toEqual([
      {
        type: 'gx:resize',
        sid: 7,
        styles: { display: 'block', 'margin-left': 'auto', 'margin-right': '0px' },
        version: 1,
      },
    ])
  })
})
