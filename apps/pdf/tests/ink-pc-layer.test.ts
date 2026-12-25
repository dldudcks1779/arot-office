/**
 * The PC ink page layer and ribbon on screen (spec S12, S14): a press before the
 * handwriting engine is ready is refused with a notice instead of vanishing, signatures
 * are not offered to the no-tool pick, and the color chips are named in the UI language.
 */
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { InkLayer, type InkLayerProps } from '../src/renderer/ink/InkLayer'
import { InkRibbon, type InkRibbonLabels } from '../src/renderer/ink/InkRibbon'
import { DEFAULT_INK_PREFS, inkColorNames } from '../src/renderer/ink/ink-prefs'
import { highlighterInkAt } from '../src/renderer/ink/ink-pick'
import type { InkDrawing } from '../src/renderer/ink/ink-stroke'
import { createInkDrafts } from '../src/renderer/ink/ink-text-draft'
import type { TextBoxItem } from '../src/renderer/ink/ink-textbox'
import type { SavedFreeTextRead, SavedInkRead } from '../src/shared/saved-annots'
import { createI18n } from '@genoffice/i18n'
import { strings } from '../src/renderer/i18n/strings'

const engine = vi.hoisted(() => ({ ready: true }))
vi.mock('@genoffice/ink-engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@genoffice/ink-engine')>()
  return { ...real, isInkEngineReady: () => engine.ready }
})

const translate = createI18n(strings)
const tKo = (key: string) => translate('ko', key as never)
const COLOR_NAMES = inkColorNames((key) => tKo(key))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  engine.ready = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const savedInk = (over: Partial<SavedInkRead> = {}): SavedInkRead => ({
  type: 'ink',
  pageIndex: 0,
  objNum: 12,
  rect: [0, 0, 300, 300],
  hasReplies: false,
  signature: false,
  paths: [[10, 10, 100, 10]],
  color: [0, 0, 1],
  width: 2,
  tool: 'ballpoint',
  ours: true,
  inkHighlight: false,
  ...over,
})

const savedBox = (over: Partial<SavedFreeTextRead> = {}): SavedFreeTextRead => ({
  type: 'freetext',
  pageIndex: 0,
  objNum: 30,
  rect: [100, 500, 200, 520],
  hasReplies: false,
  signature: false,
  text: 'hello',
  ours: null,
  da: { fontSize: 12, color: [0, 0, 0] },
  ...over,
})

const boxItem = (a: SavedFreeTextRead): TextBoxItem => ({
  key: `S${a.objNum}`,
  pageIndex: 0,
  source: { kind: 'saved', annot: a, move: null },
  rect: a.rect,
  text: a.text,
  style: { font: 'arial', fontSize: 12, bold: false, color: [0, 0, 0] },
  drawnByLayer: false,
})

function layerProps(over: Partial<InkLayerProps> = {}): InkLayerProps {
  return {
    pageIndex: 0,
    drafts: createInkDrafts(),
    onFinishText: async () => true,
    onCancelText: () => {},
    geom: { pw: 600, ph: 800, rot: 0 },
    scale: 1,
    pageWidth: 600,
    pageHeight: 800,
    tool: null,
    prefs: { ...DEFAULT_INK_PREFS },
    savedAnnots: [],
    textBoxes: [],
    selectedTextKey: null,
    editTextKey: null,
    onEditTextOpened: () => {},
    selectable: true,
    selectedSavedKey: null,
    labels: {
      textPlaceholder: 'Type',
      textDone: 'Done',
      textBold: 'Bold',
      textFont: 'Font',
      textSize: 'Size',
      textColor: 'Color',
      selectSaved: 'Select',
      textBoxTarget: 'Box',
      textBoxResize: 'Resize',
      locked: 'Locked',
      colorNames: COLOR_NAMES,
    },
    onStroke: () => {},
    onErase: () => {},
    onPrefs: () => {},
    onSelectSaved: () => {},
    onSelectText: () => {},
    onMoveText: () => {},
    onEditText: async () => true,
    onEngineNotReady: () => {},
    onLocked: () => {},
    ...over,
  }
}

function fire(target: Element, type: string, x: number, y: number, kind = 'pen', id = 3) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerType', { value: kind })
  Object.defineProperty(e, 'pointerId', { value: id })
  act(() => {
    target.dispatchEvent(e)
  })
}

const layerSvg = () => host.querySelector('svg.pdf-ink-layer')!

describe('PC ink layer', () => {
  for (const tool of ['pen', 'highlighter', 'eraser'] as const) {
    it(`refuses a ${tool} press before the handwriting engine is ready, with a notice`, () => {
      engine.ready = false
      const onEngineNotReady = vi.fn()
      const onStroke = vi.fn()
      const onErase = vi.fn()
      act(() =>
        root.render(
          createElement(InkLayer, layerProps({ tool, onEngineNotReady, onStroke, onErase })),
        ),
      )
      fire(layerSvg(), 'pointerdown', 50, 50)
      fire(layerSvg(), 'pointermove', 120, 60)
      fire(layerSvg(), 'pointerup', 120, 60)
      expect(onEngineNotReady).toHaveBeenCalledTimes(1)
      expect(onStroke).not.toHaveBeenCalled()
      expect(onErase).not.toHaveBeenCalled()
    })
  }

  it('writes a pen stroke once the engine is ready', () => {
    const onEngineNotReady = vi.fn()
    const onStroke = vi.fn()
    act(() =>
      root.render(createElement(InkLayer, layerProps({ tool: 'pen', onEngineNotReady, onStroke }))),
    )
    fire(layerSvg(), 'pointerdown', 50, 50)
    fire(layerSvg(), 'pointermove', 120, 60)
    fire(layerSvg(), 'pointerup', 120, 60)
    expect(onEngineNotReady).not.toHaveBeenCalled()
    expect(onStroke).toHaveBeenCalledTimes(1)
  })

  it('draws the line so far at the new zoom when the page is zoomed during a stroke', () => {
    const onStroke = vi.fn()
    const show = (scale: number) =>
      act(() => root.render(createElement(InkLayer, layerProps({ tool: 'pen', onStroke, scale }))))
    const live = () => layerSvg().querySelector('polyline')!.getAttribute('points')
    show(1)
    fire(layerSvg(), 'pointerdown', 50, 50)
    fire(layerSvg(), 'pointermove', 100, 50)
    expect(live()).toBe('50,50 50,50 100,50')
    show(2)
    expect(live()).toBe('100,100 100,100 200,100')
    fire(layerSvg(), 'pointermove', 300, 100)
    expect(live()).toBe('100,100 100,100 200,100 300,100')
    fire(layerSvg(), 'pointerup', 300, 100)
    expect(live()).toBe('')
    expect(onStroke).toHaveBeenCalledTimes(1)
  })

  it('does not offer signatures to the no-tool pick', () => {
    const sig = savedInk({ objNum: 13, signature: true })
    const sigBox = savedBox({ objNum: 31, signature: true })
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({
            savedAnnots: [savedInk(), sig],
            textBoxes: [boxItem(savedBox()), boxItem(sigBox)],
          }),
        ),
      ),
    )
    expect(host.querySelectorAll('g.pdf-ink-hit')).toHaveLength(1)
    expect(host.querySelectorAll('.pdf-ink-text-hit')).toHaveLength(1)
  })

  it('names the text box color chips in the UI language', () => {
    const box = savedBox()
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({ tool: 'textbox', textBoxes: [boxItem(box)], editTextKey: 'S30' }),
        ),
      ),
    )
    const chips = [...host.querySelectorAll('.pdf-ink-swatches .pdf-ink-swatch')]
    expect(chips.length).toBeGreaterThan(0)
    expect(chips[0]!.getAttribute('aria-label')).toBe(COLOR_NAMES.black)
    expect(chips.map((c) => c.getAttribute('aria-label'))).not.toContain('black')
  })
})

describe('PC ink presses', () => {
  const show = (over: Partial<InkLayerProps>) =>
    act(() => root.render(createElement(InkLayer, layerProps(over))))
  const strokes = () => {
    const done: InkDrawing[] = []
    return { done, onStroke: (d: InkDrawing) => void done.push(d) }
  }

  it('drops the stroke when its tool is put away before the release', () => {
    const { done, onStroke } = strokes()
    show({ tool: 'pen', onStroke })
    fire(layerSvg(), 'pointerdown', 50, 50)
    fire(layerSvg(), 'pointermove', 120, 60)
    // Escape and H set the tool to none while the pointer is down
    show({ tool: null, onStroke })
    fire(layerSvg(), 'pointermove', 150, 70)
    fire(layerSvg(), 'pointerup', 150, 70)
    expect(done).toEqual([])
    // and the next press writes as usual
    show({ tool: 'pen', onStroke })
    fire(layerSvg(), 'pointerdown', 50, 50)
    fire(layerSvg(), 'pointermove', 120, 60)
    fire(layerSvg(), 'pointerup', 120, 60)
    expect(done.map((d) => d.tool)).toEqual([DEFAULT_INK_PREFS.penKind])
  })

  it('ignores a palm or a second finger while the pen writes', () => {
    const { done, onStroke } = strokes()
    show({ tool: 'pen', onStroke })
    fire(layerSvg(), 'pointerdown', 50, 50, 'pen', 1)
    fire(layerSvg(), 'pointermove', 120, 50, 'pen', 1)
    fire(layerSvg(), 'pointerdown', 300, 500, 'touch', 2)
    fire(layerSvg(), 'pointerup', 300, 500, 'touch', 2)
    fire(layerSvg(), 'pointermove', 200, 50, 'pen', 1)
    fire(layerSvg(), 'pointerup', 200, 50, 'pen', 1)
    expect(done).toHaveLength(1)
    const path = done[0]!.paths[0]!
    expect(path[0]).toBeCloseTo(50, 0)
    expect(path.at(-2)).toBeCloseTo(200, 0)
  })

  it('lets the pen take over from a finger, and keeps the first of two fingers', () => {
    const { done, onStroke } = strokes()
    show({ tool: 'pen', onStroke })
    fire(layerSvg(), 'pointerdown', 300, 500, 'touch', 2)
    fire(layerSvg(), 'pointerdown', 50, 50, 'pen', 1)
    fire(layerSvg(), 'pointermove', 200, 50, 'pen', 1)
    fire(layerSvg(), 'pointerup', 300, 500, 'touch', 2)
    fire(layerSvg(), 'pointerup', 200, 50, 'pen', 1)
    expect(done).toHaveLength(1)
    expect(done[0]!.paths[0]![0]).toBeCloseTo(50, 0)

    fire(layerSvg(), 'pointerdown', 80, 90, 'touch', 4)
    fire(layerSvg(), 'pointerdown', 400, 90, 'touch', 5)
    fire(layerSvg(), 'pointerup', 400, 90, 'touch', 5)
    fire(layerSvg(), 'pointermove', 180, 90, 'touch', 4)
    fire(layerSvg(), 'pointerup', 180, 90, 'touch', 4)
    expect(done).toHaveLength(2)
    expect(done[1]!.paths[0]![0]).toBeCloseTo(80, 0)
  })

  it('does not wait for a release that never comes', () => {
    const { done, onStroke } = strokes()
    show({ tool: 'pen', onStroke })
    fire(layerSvg(), 'pointerdown', 50, 50, 'touch', 1)
    fire(layerSvg(), 'pointermove', 120, 50, 'touch', 1)
    fire(layerSvg(), 'lostpointercapture', 120, 50, 'touch', 1)
    expect(done).toHaveLength(1)
    fire(layerSvg(), 'pointerdown', 50, 90, 'touch', 2)
    fire(layerSvg(), 'pointermove', 120, 90, 'touch', 2)
    fire(layerSvg(), 'pointerup', 120, 90, 'touch', 2)
    expect(done).toHaveLength(2)
  })

  it('erases exactly under its ring on a page with a user unit', () => {
    const trails: number[][] = []
    show({
      tool: 'eraser',
      scale: 2,
      geom: { pw: 600, ph: 800, rot: 0, userUnit: 2 },
      onErase: (t) => void trails.push(t),
    })
    fire(layerSvg(), 'pointerdown', 100, 100, 'mouse')
    const ring = Number(host.querySelector('.pdf-ink-eraser-cursor')!.getAttribute('r'))
    expect(ring).toBe(12)
    // one PDF unit is zoom 2 × user unit 2 = 4 pixels here
    expect(trails[0]![2]).toBe(ring / 4)
    fire(layerSvg(), 'pointermove', 120, 100, 'mouse')
    expect(host.querySelector('.pdf-ink-eraser-cursor')!.getAttribute('r')).toBe(String(ring))
    expect(trails[1]![5]).toBe(ring / 4)
  })

  it('shows the live line at the width of the finished stroke, a dot included', () => {
    const { done, onStroke } = strokes()
    show({
      tool: 'pen',
      scale: 2,
      geom: { pw: 600, ph: 800, rot: 0, userUnit: 3 },
      prefs: { ...DEFAULT_INK_PREFS, penKind: 'ballpoint' },
      onStroke,
    })
    fire(layerSvg(), 'pointerdown', 60, 60)
    const live = layerSvg().querySelector('polyline')!
    expect(live.getAttribute('points')!.split(' ')).toEqual(['60,60', '60,60'])
    const width = Number(live.getAttribute('stroke-width'))
    fire(layerSvg(), 'pointerup', 60, 60)
    expect(width).toBeCloseTo(done[0]!.width * 2 * 3)
  })

  it('draws the live highlighter in a layer that multiplies with the page', () => {
    show({ tool: 'highlighter' })
    const live = host.querySelector('polyline')!
    expect(live.closest('svg')!.getAttribute('class')).toBe('pdf-ink-multiply')
    expect(live.closest('.pdf-ink-layer')).toBeNull()
    show({ tool: 'pen' })
    expect(host.querySelector('.pdf-ink-multiply')).toBeNull()
    expect(host.querySelector('polyline')!.closest('.pdf-ink-layer')).not.toBeNull()
  })
})

describe('the text box editor', () => {
  const open = (over: Partial<InkLayerProps> = {}) => {
    const props = layerProps({
      tool: 'textbox',
      textBoxes: [boxItem(savedBox())],
      editTextKey: 'S30',
      ...over,
    })
    act(() => root.render(createElement(InkLayer, props)))
    return props
  }
  const area = () => host.querySelector<HTMLTextAreaElement>('.pdf-ink-textarea')!

  it('keeps the keyboard when its bar is used', () => {
    const { drafts } = open()
    expect(document.activeElement).toBe(area())
    for (const b of host.querySelectorAll('.pdf-ink-textbar button')) {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      act(() => void b.dispatchEvent(down))
      expect(down.defaultPrevented, b.className).toBe(true)
    }
    // a list needs the press to open, and hands the keyboard back once it is chosen from
    const size = host.querySelectorAll('select')[1]!
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => void size.dispatchEvent(down))
    expect(down.defaultPrevented).toBe(false)
    size.focus()
    act(() => {
      size.value = '24'
      size.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(drafts.get()!.style.fontSize).toBe(24)
    expect(document.activeElement).toBe(area())
  })

  it('lets Save and Print out of the box, and no other key', () => {
    open()
    const seen: string[] = []
    const listen = (e: KeyboardEvent) => void seen.push(e.key)
    window.addEventListener('keydown', listen)
    for (const [k, ctrlKey] of [
      ['s', true],
      ['p', true],
      ['s', false],
      ['h', false],
      ['z', true],
    ] as const)
      act(
        () =>
          void area().dispatchEvent(
            new KeyboardEvent('keydown', { key: k, ctrlKey, bubbles: true }),
          ),
      )
    window.removeEventListener('keydown', listen)
    expect(seen).toEqual(['s', 'p'])
  })

  it('shows its text on the white of the page in the dark theme too', () => {
    const css = readFileSync(`${__dirname}/../src/renderer/ink/ink.css`, 'utf8')
    const rule = /\.pdf-ink-textarea\.is-edit \{([^}]*)\}/.exec(css)![1]
    expect(rule).toContain('background: var(--pdf-textedit-paper)')
  })

  it('does not take the keyboard from another field when its page comes back', () => {
    const props = open()
    act(() => root.render(null))
    const search = document.createElement('input')
    document.body.appendChild(search)
    search.focus()
    act(() => root.render(createElement(InkLayer, { ...props, editTextKey: null })))
    expect(area().value).toBe('hello')
    expect(document.activeElement).toBe(search)
    search.remove()
    act(() => root.render(null))
    act(() => root.render(createElement(InkLayer, { ...props, editTextKey: null })))
    expect(document.activeElement).toBe(area())
  })

  it('drags a width no further than the page', () => {
    const onEditText = vi.fn(async () => true)
    const item = boxItem(savedBox())
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({ textBoxes: [item], selectedTextKey: 'S30', onEditText }),
        ),
      ),
    )
    const handle = host.querySelector('.pdf-ink-text-handle')!
    fire(handle, 'pointerdown', 200, 290)
    fire(handle, 'pointermove', 900, 290)
    expect(Number(host.querySelectorAll('.pdf-ink-selected')[1]!.getAttribute('width'))).toBe(500)
    fire(handle, 'pointerup', 900, 290)
    expect(onEditText.mock.calls[0]![1 as never]).toMatchObject({
      rect: [100, expect.any(Number), 600, 520],
    })
  })
})

describe('picking a saved highlighter stroke', () => {
  const line = savedInk({ tool: 'highlighter', inkHighlight: true, width: 12 })
  const other = savedInk({ objNum: 14, ours: false, opacity: 0.4, width: 12 })

  it('has no pointer target over the words it marks', () => {
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({ savedAnnots: [savedInk({ objNum: 15 }), line, other] }),
        ),
      ),
    )
    expect(host.querySelectorAll('g.pdf-ink-hit')).toHaveLength(1)
  })

  it('is found by the page click instead, the topmost first, never a signature or a pen', () => {
    // paths run from (10, 10) to (100, 10)
    expect(highlighterInkAt([line], 50, 15, 1)).toBe(line)
    expect(highlighterInkAt([line, other], 50, 10, 1)).toBe(other)
    expect(highlighterInkAt([line], 50, 40, 1)).toBeNull()
    expect(highlighterInkAt([{ ...line, signature: true }], 50, 10, 1)).toBeNull()
    expect(highlighterInkAt([savedInk()], 50, 10, 1)).toBeNull()
    // a thin line keeps a target of 12 screen pixels at a small zoom
    expect(highlighterInkAt([{ ...line, width: 1 }], 50, 30, 0.25)).not.toBeNull()
    expect(highlighterInkAt([{ ...line, width: 1 }], 50, 40, 0.25)).toBeNull()
  })
})

describe('PC ink ribbon', () => {
  it('names the color chips in the UI language', () => {
    const labels: InkRibbonLabels = {
      pen: 'Pen',
      penHint: '',
      penMenu: 'Pen menu',
      fountain: '',
      ballpoint: '',
      kind: '',
      width: '',
      color: '',
      highlighter: '',
      highlighterHint: '',
      textBox: '',
      textBoxHint: '',
      eraser: '',
      eraserHint: '',
      colorNames: COLOR_NAMES,
    }
    act(() =>
      root.render(
        createElement(InkRibbon, {
          tool: null,
          prefs: { ...DEFAULT_INK_PREFS },
          disabled: false,
          labels,
          onTool: () => {},
          onPrefs: () => {},
        }),
      ),
    )
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Pen menu"]')!.click())
    const names = [...host.querySelectorAll('.pdf-ink-colors .pdf-ink-swatch')].map((c) =>
      c.getAttribute('aria-label'),
    )
    expect(names[0]).toBe(tKo('inkColorBlack'))
    expect(names).not.toContain('black')
  })
})

describe('ink color names', () => {
  it('has every color name in every language', () => {
    for (const lang of Object.keys(strings)) {
      const t = (key: string) => translate(lang as never, key as never)
      for (const name of Object.values(inkColorNames(t))) {
        expect(name, lang).not.toMatch(/^inkColor/)
        expect(name.length, lang).toBeGreaterThan(0)
      }
    }
  })
})
