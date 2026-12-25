import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

/** A slide deck that turns the page on Space and the arrows, the way generated decks do. */
const DECK = `<!doctype html><html><head><script>
  window.turns = []
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      window.turns.push('keydown:' + e.key)
    }
  })
  window.addEventListener('keyup', (e) => window.turns.push('keyup:' + e.key))
</script></head><body>
  <section data-gx-sid="1"><p data-gx-sid="2">Slide one</p></section>
</body></html>`

let dom: JSDOM | null = null

afterEach(() => {
  dom?.window.close()
  dom = null
})

function openDeck() {
  dom = new JSDOM(DECK, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  Object.defineProperty(window.document, 'hasFocus', { value: () => true, configurable: true })
  const script = window.document.createElement('script')
  script.textContent = inspectorSource
  window.document.body.appendChild(script)
  const send = (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data }))
  const key = (type: 'keydown' | 'keyup', key: string, code: string) => {
    const target = window.document.activeElement ?? window.document.body
    const event = new window.KeyboardEvent(type, { key, code, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }
  const turns = () => (window as unknown as { turns: string[] }).turns
  return { window, send, key, turns }
}

/** A deck of three slides that turns on its keys and records every key the page sees. */
const MULTI_DECK = `<!doctype html><html><head><style>
  .slide { display: none } .slide.active { display: block }
</style><script>
  window.seenKeys = []
  window.deckIndex = 0
  const record = (type) => (e) => window.seenKeys.push(type + ':' + e.key)
  document.addEventListener('keydown', record('keydown'))
  document.addEventListener('keyup', record('keyup'))
  document.addEventListener('keypress', record('keypress'))
  document.addEventListener('keydown', (e) => {
    const slides = document.querySelectorAll('.slide')
    const turn = (i) => {
      window.deckIndex = Math.max(0, Math.min(slides.length - 1, i))
      slides.forEach((s, n) => s.classList.toggle('active', n === window.deckIndex))
    }
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') turn(window.deckIndex + 1)
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(window.deckIndex - 1)
  })
</script></head><body>
  <div class="deck">
    <div class="slide active" data-gx-sid="1"><h1 data-gx-sid="2">One</h1></div>
    <div class="slide" data-gx-sid="3"><h1 data-gx-sid="4">Two</h1></div>
    <div class="slide" data-gx-sid="5"><h1 data-gx-sid="6">Three</h1></div>
  </div>
  <input id="field" />
</body></html>`

/** An ordinary page that records every key its own listeners see. */
const PLAIN_PAGE = `<!doctype html><html><head><script>
  window.seenKeys = []
  const record = (type) => (e) => window.seenKeys.push(type + ':' + e.key)
  document.addEventListener('keydown', record('keydown'))
  document.addEventListener('keyup', record('keyup'))
</script></head><body>
  <p data-gx-sid="1">Hello there</p>
  <div id="box" data-gx-sid="2">Box</div>
  <input id="field" />
</body></html>`

type KeyOptions = {
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  repeat?: boolean
  isComposing?: boolean
  keyCode?: number
}

function mount(html: string) {
  dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  Object.defineProperty(window.document, 'hasFocus', { value: () => true, configurable: true })
  const messages: Array<Record<string, unknown>> = []
  window.addEventListener('message', (e) => {
    if (e.data && typeof e.data.type === 'string') messages.push(e.data)
  })
  // frame posts go out to the parent (the same window here): deliver them on the spot
  window.postMessage = ((data: unknown) => {
    window.dispatchEvent(new window.MessageEvent('message', { data }))
  }) as typeof window.postMessage
  const script = window.document.createElement('script')
  script.textContent = inspectorSource
  window.document.body.appendChild(script)
  const send = (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data }))
  const key = (
    type: 'keydown' | 'keyup' | 'keypress',
    k: string,
    code: string,
    opts: KeyOptions = {},
    target: EventTarget = window.document.body,
  ) => {
    const event = new window.KeyboardEvent(type, {
      key: k,
      code,
      keyCode: opts.keyCode ?? 0,
      ctrlKey: !!opts.ctrlKey,
      metaKey: !!opts.metaKey,
      shiftKey: !!opts.shiftKey,
      altKey: !!opts.altKey,
      repeat: !!opts.repeat,
      isComposing: !!opts.isComposing,
      bubbles: true,
      cancelable: true,
    })
    target.dispatchEvent(event)
    return event
  }
  const commands = () =>
    messages.filter((m) => m.type === 'gx:keyCommand').map((m) => m.command as string)
  const clear = () => {
    messages.length = 0
  }
  const seen = () => (window as unknown as { seenKeys: string[] }).seenKeys
  const deckIndex = () => (window as unknown as { deckIndex: number }).deckIndex
  const slidesWhere = async (test: (m: Record<string, unknown>) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const last = [...messages].reverse().find((m) => m.type === 'gx:slides')
      if (last && test(last)) return last
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error('no matching gx:slides report')
  }
  return { window, send, key, messages, commands, clear, seen, deckIndex, slidesWhere }
}

const openMultiDeck = () => mount(MULTI_DECK)
const openPlain = () => mount(PLAIN_PAGE)

describe("preview keys and the page's own key listeners", () => {
  it('keeps keys typed into a text edit away from the page, without blocking the typing', () => {
    const { window, send, key, turns } = openDeck()
    send({ type: 'gx:beginTextEdit', sid: 2 })
    const edited = window.document.querySelector('[data-gx-sid="2"]')!
    expect(edited.getAttribute('contenteditable')).toBe('true')

    const space = key('keydown', ' ', 'Space')
    key('keyup', ' ', 'Space')
    key('keydown', 'ArrowRight', 'ArrowRight')
    expect(turns()).toEqual([])
    // the default action (the typed space, the caret move) is left to the browser
    expect(space.defaultPrevented).toBe(false)
  })

  it('keeps the keyup of the key that closed the edit away from the page', () => {
    const { window, send, key, turns } = openDeck()
    send({ type: 'gx:beginTextEdit', sid: 2 })
    key('keydown', 'Escape', 'Escape')
    expect(window.document.querySelector('[contenteditable]')).toBeNull()
    key('keyup', 'Escape', 'Escape')
    expect(turns()).toEqual([])
  })

  it('leaves keys to the page when no text edit is open', () => {
    const { key, turns } = openDeck()
    key('keydown', ' ', 'Space')
    key('keyup', ' ', 'Space')
    expect(turns()).toEqual(['keydown: ', 'keyup: '])
  })

  it('does not hand the page an arrow the inspector used to move the selection', () => {
    const { send, key, turns } = openDeck()
    send({ type: 'gx:select', sid: 2 })
    key('keydown', 'ArrowDown', 'ArrowDown')
    expect(turns()).toEqual([])
  })

  it('leaves every key to the page in the present view', () => {
    const { send, key, turns } = openDeck()
    send({ type: 'gx:setMode', mode: 'browse' })
    key('keydown', 'ArrowRight', 'ArrowRight')
    expect(turns()).toEqual(['keydown:ArrowRight'])
  })
})

describe('deck keys while inspecting a deck', () => {
  it('turns the slides with PageUp/PageDown/Home/End and the arrows with nothing selected', () => {
    const { key, commands, clear, seen, deckIndex } = openMultiDeck()
    const cases: Array<[string, string]> = [
      ['PageDown', 'slideNext'],
      ['PageUp', 'slidePrev'],
      ['Home', 'slideFirst'],
      ['End', 'slideLast'],
      ['ArrowRight', 'slideNext'],
      ['ArrowDown', 'slideNext'],
      ['ArrowLeft', 'slidePrev'],
      ['ArrowUp', 'slidePrev'],
    ]
    for (const [k, command] of cases) {
      clear()
      const ev = key('keydown', k, k)
      expect(ev.defaultPrevented).toBe(true)
      expect(commands()).toEqual([command])
      key('keyup', k, k)
    }
    expect(seen()).toEqual([])
    expect(deckIndex()).toBe(0)
  })

  it('keeps the arrows meaning selection moves once something is selected', () => {
    const { send, key, commands, clear, seen } = openMultiDeck()
    send({ type: 'gx:select', sid: 2 })
    for (const [k, command] of [
      ['ArrowRight', 'child'],
      ['ArrowLeft', 'parent'],
      ['ArrowDown', 'next'],
      ['ArrowUp', 'prev'],
    ]) {
      clear()
      const ev = key('keydown', k, k)
      expect(ev.defaultPrevented).toBe(true)
      expect(commands()).toEqual([command])
    }
    // the slide keys still belong to the host, selection or not
    clear()
    key('keydown', 'PageDown', 'PageDown')
    key('keydown', 'PageUp', 'PageUp')
    expect(commands()).toEqual(['slideNext', 'slidePrev'])
    // Home and End are no selection moves: they go nowhere
    clear()
    key('keydown', 'Home', 'Home')
    key('keydown', 'End', 'End')
    expect(commands()).toEqual([])
    expect(seen()).toEqual([])
  })

  it("stops the deck's own shortcuts from reaching the page", () => {
    const { key, commands, seen, deckIndex } = openMultiDeck()
    for (const [k, code] of [
      [' ', 'Space'],
      ['n', 'KeyN'],
      ['g', 'KeyG'],
      ['f', 'KeyF'],
      ['Escape', 'Escape'],
      ['Enter', 'Enter'],
    ]) {
      key('keydown', k, code)
      key('keypress', k, code)
      key('keyup', k, code)
    }
    expect(seen()).toEqual([])
    expect(deckIndex()).toBe(0)
    expect(commands()).toEqual([])
  })

  it("lets the inspector's own deck keys reach the deck", async () => {
    const { send, seen, deckIndex, slidesWhere } = openMultiDeck()
    await slidesWhere((m) => m.count === 3)
    send({ type: 'gx:goToSlide', index: 2 })
    await slidesWhere((m) => m.current === 2)
    expect(deckIndex()).toBe(2)
    expect(seen().filter((k) => k === 'keydown:ArrowRight')).toHaveLength(2)
  })

  it('leaves the deck its keys in the present view', () => {
    const { send, key, seen, deckIndex } = openMultiDeck()
    send({ type: 'gx:setMode', mode: 'browse' })
    key('keydown', 'ArrowRight', 'ArrowRight')
    expect(deckIndex()).toBe(1)
    expect(seen()).toContain('keydown:ArrowRight')
  })

  it('leaves keys typed into a page field alone on a deck', () => {
    const { window, key, commands, seen } = openMultiDeck()
    const input = window.document.getElementById('field') as HTMLInputElement
    input.focus()
    key('keydown', 'PageDown', 'PageDown', {}, input)
    expect(commands()).toEqual([])
    expect(seen()).toContain('keydown:PageDown')
  })
})

describe('host shortcuts in inspect mode', () => {
  it('sends F5 as present and Ctrl or Shift+F5 as presentHere', () => {
    const { key, commands, seen } = openPlain()
    key('keydown', 'F5', 'F5')
    key('keydown', 'F5', 'F5', { ctrlKey: true })
    key('keydown', 'F5', 'F5', { shiftKey: true })
    expect(commands()).toEqual(['present', 'presentHere', 'presentHere'])
    expect(seen()).toEqual([])
  })

  it('relays F5 as plain present in the present view', () => {
    const { send, key, commands } = openPlain()
    send({ type: 'gx:setMode', mode: 'browse' })
    key('keydown', 'F5', 'F5', { ctrlKey: true })
    expect(commands()).toEqual(['present'])
  })

  it('relays find and replace, from a Korean layout too', () => {
    const { key, commands, seen } = openPlain()
    key('keydown', 'f', 'KeyF', { ctrlKey: true })
    key('keydown', 'h', 'KeyH', { ctrlKey: true })
    key('keydown', 'h', 'KeyH', { metaKey: true })
    key('keydown', 'ㄹ', '', { ctrlKey: true })
    key('keydown', 'ㅗ', '', { ctrlKey: true })
    expect(commands()).toEqual(['find', 'replace', 'replace', 'find', 'replace'])
    expect(seen()).toEqual([])
  })

  it('never takes Cmd+H for replace on a Mac', () => {
    const { window, key, commands, seen } = openPlain()
    Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true })
    key('keydown', 'h', 'KeyH', { metaKey: true })
    expect(commands()).toEqual([])
    expect(seen()).toContain('keydown:h')
    key('keydown', 'h', 'KeyH', { ctrlKey: true })
    key('keydown', 'f', 'KeyF', { metaKey: true })
    expect(commands()).toEqual(['replace', 'find'])
  })

  it('relays copy, cut, paste and duplicate for a selected element', () => {
    const { send, key, commands, seen } = openPlain()
    send({ type: 'gx:select', sid: 2 })
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    key('keydown', 'x', 'KeyX', { ctrlKey: true })
    key('keydown', 'v', 'KeyV', { ctrlKey: true })
    key('keydown', 'd', 'KeyD', { ctrlKey: true })
    key('keydown', 'c', 'KeyC', { metaKey: true })
    // Korean layout jamo keys
    key('keydown', 'ㅊ', '', { ctrlKey: true })
    key('keydown', 'ㅌ', '', { ctrlKey: true })
    key('keydown', 'ㅍ', '', { ctrlKey: true })
    key('keydown', 'ㅇ', '', { ctrlKey: true })
    expect(commands()).toEqual([
      'copy',
      'cut',
      'paste',
      'duplicate',
      'copy',
      'copy',
      'cut',
      'paste',
      'duplicate',
    ])
    expect(seen()).toEqual([])
  })

  it('leaves copy and cut to a selected text range inside the page', () => {
    const { window, send, key, commands } = openPlain()
    send({ type: 'gx:select', sid: 1 })
    const p = window.document.querySelector('[data-gx-sid="1"]')!
    const range = window.document.createRange()
    range.setStart(p.firstChild!, 0)
    range.setEnd(p.firstChild!, 5)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    key('keydown', 'x', 'KeyX', { ctrlKey: true })
    expect(commands()).toEqual([])
  })

  it('ignores the clipboard shortcuts with nothing selected on an ordinary page', () => {
    const { key, commands } = openPlain()
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    key('keydown', 'v', 'KeyV', { ctrlKey: true })
    expect(commands()).toEqual([])
  })

  it('lets paste through with nothing selected when a deck is shown', () => {
    const { key, commands, seen } = openMultiDeck()
    key('keydown', 'v', 'KeyV', { ctrlKey: true })
    expect(commands()).toEqual(['paste'])
    expect(seen()).toEqual([])
    // only paste: there is nothing to copy
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    expect(commands()).toEqual(['paste'])
  })

  it('keeps clipboard shortcuts off while a text edit is open', () => {
    const { send, key, commands } = openPlain()
    send({ type: 'gx:beginTextEdit', sid: 1 })
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    key('keydown', 'd', 'KeyD', { ctrlKey: true })
    expect(commands()).toEqual([])
  })

  it('commits an open text edit before relaying F5, find and replace', () => {
    const { window, send, key, messages, commands, clear } = openPlain()
    const p = window.document.querySelector('[data-gx-sid="1"]') as HTMLElement
    const cases: Array<[string, string, KeyOptions, string]> = [
      ['F5', 'F5', {}, 'present'],
      ['F5', 'F5', { ctrlKey: true }, 'presentHere'],
      ['F5', 'F5', { shiftKey: true }, 'presentHere'],
      ['f', 'KeyF', { ctrlKey: true }, 'find'],
      ['f', 'KeyF', { metaKey: true }, 'find'],
      ['h', 'KeyH', { ctrlKey: true }, 'replace'],
    ]
    for (const [k, code, opts, command] of cases) {
      send({ type: 'gx:beginTextEdit', sid: 1 })
      expect(p.getAttribute('contenteditable')).toBe('true')
      p.firstChild!.textContent += '!'
      clear()
      key('keydown', k, code, opts)
      expect(p.getAttribute('contenteditable')).toBeNull()
      const types = messages.map((m) => m.type as string)
      const commit = types.indexOf('gx:textEditCommit')
      const sent = types.indexOf('gx:keyCommand')
      expect(commit).toBeGreaterThanOrEqual(0)
      expect(sent).toBeGreaterThan(commit)
      expect(commands()).toEqual([command])
    }
  })

  it('ignores F5, find and replace while a text edit is composing', () => {
    const { window, send, key, commands, clear } = openPlain()
    send({ type: 'gx:beginTextEdit', sid: 1 })
    const p = window.document.querySelector('[data-gx-sid="1"]') as HTMLElement
    p.dispatchEvent(new window.Event('compositionstart', { bubbles: true }))
    clear()
    key('keydown', 'F5', 'F5')
    key('keydown', 'f', 'KeyF', { ctrlKey: true, isComposing: true })
    key('keydown', 'h', 'KeyH', { ctrlKey: true, isComposing: true })
    expect(commands()).toEqual([])
    expect(p.getAttribute('contenteditable')).toBe('true')
    expect(p.textContent).toBe('Hello there')
  })

  it('does not copy a selected element that has left the page', () => {
    const { window, send, key, commands } = openPlain()
    send({ type: 'gx:select', sid: 2 })
    window.document.querySelector('[data-gx-sid="2"]')!.remove()
    key('keydown', 'c', 'KeyC', { ctrlKey: true })
    key('keydown', 'x', 'KeyX', { ctrlKey: true })
    key('keydown', 'd', 'KeyD', { ctrlKey: true })
    expect(commands()).toEqual([])
  })

  it('leaves clipboard keys to a field in the page', () => {
    const { window, send, key, commands } = openPlain()
    send({ type: 'gx:select', sid: 2 })
    const input = window.document.getElementById('field') as HTMLInputElement
    input.focus()
    key('keydown', 'c', 'KeyC', { ctrlKey: true }, input)
    key('keydown', 'v', 'KeyV', { ctrlKey: true }, input)
    expect(commands()).toEqual([])
  })

  it('reads host shortcuts from a Korean keyboard layout', () => {
    const { send, key, commands } = openPlain()
    send({ type: 'gx:select', sid: 1 })
    key('keydown', 'ㅠ', '', { ctrlKey: true })
    key('keydown', 'ㅋ', '', { ctrlKey: true })
    key('keydown', 'ㄹ', '', { ctrlKey: true })
    expect(commands()).toEqual(['bold', 'undo', 'find'])
  })
})
