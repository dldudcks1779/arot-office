/**
 * How pending pen strokes look before the save (DrawLayer, ink.css) and how the PC editor
 * joins the ink tools with its other modes (App.tsx).
 */
import { act, createElement } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DrawLayer, type LocalDrawing } from '../src/renderer/DrawLayer'
import { pendingHighlighterAt } from '../src/renderer/ink/ink-pick'
import type { InkDrawing } from '../src/renderer/ink/ink-stroke'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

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

const ink = (id: string, over: Partial<InkDrawing> = {}): LocalDrawing => ({
  id,
  input: {
    kind: 'ink',
    pageIndex: 0,
    color: [0, 0, 0],
    width: 2,
    tool: 'ballpoint',
    paths: [[50, 50, 150, 50]],
    ...over,
  },
})

const show = (drawings: LocalDrawing[], over: Partial<Parameters<typeof DrawLayer>[0]> = {}) =>
  act(() =>
    root.render(
      createElement(DrawLayer, {
        geom: { pw: 600, ph: 800, rot: 0 },
        scale: 1,
        pageWidth: 600,
        pageHeight: 800,
        drawings,
        savedNotes: [],
        activeNoteKey: null,
        tool: 'pen',
        color: [0, 0, 0],
        strokeWidth: 2,
        selectedId: null,
        selectTitle: '',
        noteOpenTitle: '',
        onCommit: () => {},
        onNoteAt: () => {},
        onNoteOpen: () => {},
        onSelect: () => {},
        ...over,
      }),
    ),
  )

describe('pending strokes on the page', () => {
  it('paints a one-point ballpoint or highlighter stroke as a dot', () => {
    for (const tool of ['ballpoint', 'highlighter'] as const) {
      show([ink('a', { tool, paths: [[50, 750]] })])
      const line = host.querySelector('polyline')!
      expect(line.getAttribute('points')).toBe('50,50 50,50')
      expect(line.getAttribute('stroke-linecap')).toBe('round')
    }
  })

  it('draws widths in PDF units on a page with a user unit', () => {
    show([ink('a')], { geom: { pw: 600, ph: 800, rot: 0, userUnit: 3 }, scale: 2 })
    expect(host.querySelector('polyline')!.getAttribute('stroke-width')).toBe('12')
  })

  it('keeps highlighter strokes in a multiplied layer of their own that can still be picked', () => {
    const onSelect = vi.fn()
    show([ink('pen'), ink('mark', { tool: 'highlighter', width: 12 })], { tool: null, onSelect })
    const layers = [...host.querySelectorAll('svg')].map((s) => s.getAttribute('class'))
    expect(layers).toEqual(['pdf-ink-multiply', 'pdf-draw-layer'])
    const [mark] = host.querySelectorAll('.pdf-ink-multiply .pdf-draw-shape')
    expect(host.querySelectorAll('.pdf-draw-layer .pdf-draw-shape')).toHaveLength(1)
    expect(host.querySelectorAll('.pdf-draw-layer [opacity]')).toHaveLength(0)
    ;(mark as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {}
    for (const type of ['pointerdown', 'pointerup'])
      act(() => void mark!.dispatchEvent(new MouseEvent(type, { bubbles: true })))
    expect(onSelect).toHaveBeenCalledWith('mark', 0, 0)
  })

  it('leaves the words under a highlighter stroke to the pointer until the stroke is picked', () => {
    const mark = ink('mark', { tool: 'highlighter', width: 18 })
    const shape = () => host.querySelector<SVGGElement>('.pdf-ink-multiply .pdf-draw-shape')!
    show([mark, ink('pen')], { tool: null, scale: 1.5 })
    expect(shape().style.pointerEvents).toBe('none')
    expect(
      host.querySelector<SVGGElement>('.pdf-draw-layer .pdf-draw-shape')!.style.pointerEvents,
    ).toBe('stroke')
    show([mark], { tool: null, scale: 1.5, selectedId: 'mark' })
    expect(shape().style.pointerEvents).toBe('stroke')
    // about as wide as the stroke shows (27 px), not a band over the lines around it
    const widths = [...shape().querySelectorAll('polyline')].map((l) =>
      Number(l.getAttribute('stroke-width')),
    )
    expect(widths).toEqual([35, 27])
  })

  it('finds the highlighter stroke a click on the page is on', () => {
    const mark = ink('mark', { tool: 'highlighter', width: 12, paths: [[50, 700, 150, 700]] })
    const pen = ink('pen', { paths: [[50, 700, 150, 700]] })
    const at = (y: number) => pendingHighlighterAt([mark, pen], 100, y, 1)?.id
    expect([at(700), at(709), at(711)]).toEqual(['mark', 'mark', undefined])
  })
})

/** The declarations of every rule in `css` whose selector list has `selector` */
function rulesOf(css: string, selector: string): string {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.split(',').some((s) => s.trim() === selector))
    .map((m) => m[2]!)
    .join('\n')
}

describe('ink.css', () => {
  const css = readFileSync(join(process.cwd(), 'src/renderer/ink/ink.css'), 'utf8')

  it('blends the highlighter layer as a whole with the page', () => {
    expect(rulesOf(css, '.pdf-ink-multiply')).toContain('mix-blend-mode: multiply')
  })

  it('inverts pending ink and the typed text box with the page in night mode, not the chrome', () => {
    const inverted = 'filter: invert(1) hue-rotate(180deg)'
    for (const s of ['.pdf-doc-ink', '.pdf-ink-textarea', '.pdf-ink-multiply'])
      expect(rulesOf(css, `.pdf-night ${s}`), s).toContain(inverted)
    expect(rulesOf(css, '.pdf-night .pdf-ink-multiply')).toContain('mix-blend-mode: screen')
    for (const s of ['.pdf-ink-layer', '.pdf-ink-textbox', '.pdf-draw-layer'])
      expect(rulesOf(css, `.pdf-night ${s}`), s).toBe('')
    show([ink('a')], { tool: null })
    expect(host.querySelector('.pdf-draw-layer polyline')!.closest('.pdf-doc-ink')).not.toBeNull()
  })
})

describe('App wiring', () => {
  const app = readFileSync(join(process.cwd(), 'src/renderer/App.tsx'), 'utf8')

  it('leaves the page’s clicks to a mode that takes them (edit text, place an image, …)', () => {
    expect(app).toMatch(
      /const inkPickable = !readOnly && !otherToolArmed && ribbonTab !== 'formDesign'/,
    )
    expect(app).toContain('selectable={inkPickable}')
    const armed = app.slice(
      app.indexOf('const otherToolArmed ='),
      app.indexOf('/** The ribbon button and H'),
    )
    for (const mode of [
      'drawTool',
      'editTextMode',
      'editImageMode',
      'pendingSign',
      'imagePick',
      'pendingTextInsert',
    ])
      expect(armed).toContain(mode)
  })

  it('redraws the live preview for moved annotations and picks highlighters on a click', () => {
    expect(app).toContain('previewExcludedAnnots(pageIndex, { annotDeletes, annotMoves })')
    expect(app).toMatch(/\[livePreviewRects, annotDeletes, annotMoves, /)
    expect(app).toContain('highlighterInkAt(pickableInk(origIdx)')
  })

  it('tells the person when a reply made the eraser take a whole drawing', () => {
    expect(app).toContain("if (plan.deletedWhole) showNotice(t('inkRepliedWhole'))")
  })
})
