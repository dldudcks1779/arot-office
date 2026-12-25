// The page bitmap while the eraser hides one saved annotation after another (spec S7: what is
// erased vanishes at once): a render under way is finished and shown, and the page is drawn again
// with the list as it is by then; a zoom still stops the render under way.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/editors/pdf/view/pdfjs', () => ({
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
  TextLayer: class {
    render() {
      return Promise.resolve()
    }
  },
}))

import { PdfPageCanvas } from '../src/renderer/editors/pdf/view/PdfPageCanvas'

interface Render {
  /** The annotations left out of this render (marked in the storage while it starts). */
  readonly hidden: string[]
  readonly canvas: HTMLCanvasElement
  cancelled: boolean
  finish(): Promise<void>
}

function fakeDoc() {
  const marks = new Map<string, unknown>()
  const renders: Render[] = []
  const doc = {
    annotationStorage: {
      getRawValue: (id: string) => marks.get(id),
      setValue: (id: string, value: unknown) => void marks.set(id, value),
      remove: (id: string) => void marks.delete(id),
    },
    getPage: async () => ({
      rotate: 0,
      getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale }),
      getAnnotations: async () => [],
      streamTextContent: () => null,
      render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
        let done = () => {}
        let fail = (_: Error) => {}
        const promise = new Promise<void>((resolve, reject) => {
          done = resolve
          fail = reject
        })
        const render: Render = {
          hidden: [...marks.keys()],
          canvas,
          cancelled: false,
          finish: () => act(async () => done()),
        }
        renders.push(render)
        return {
          promise,
          cancel: () => {
            render.cancelled = true
            fail(new Error('cancelled'))
          },
        }
      },
    }),
  } as unknown as PDFDocumentProxy
  return { doc, renders }
}

let root: Root
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const show = (doc: PDFDocumentProxy, hidden: string[], scale = 1) =>
  act(async () => {
    root.render(
      <PdfPageCanvas doc={doc} pageNo={1} scale={scale} rendered hiddenAnnotIds={hidden} />,
    )
  })
const shown = () => host.querySelector('canvas')

describe('hiding annotations during a slow render', () => {
  it('finishes and shows the render under way, then draws once more with the latest list', async () => {
    const { doc, renders } = fakeDoc()
    await show(doc, [])
    await renders[0]!.finish()
    expect(shown()).toBe(renders[0]!.canvas)

    await show(doc, ['1R'])
    await show(doc, ['1R', '2R'])
    await show(doc, ['1R', '2R', '3R'])
    // the first erased stroke is on its way out; the later ones did not start it over
    expect(renders).toHaveLength(2)
    expect(renders[1]!.hidden).toEqual(['1R'])
    expect(renders[1]!.cancelled).toBe(false)
    await renders[1]!.finish()
    expect(shown()).toBe(renders[1]!.canvas)

    expect(renders).toHaveLength(3)
    expect(renders[2]!.hidden).toEqual(['1R', '2R', '3R'])
    await renders[2]!.finish()
    expect(shown()).toBe(renders[2]!.canvas)
    expect(renders).toHaveLength(3)
  })

  it('stops the render under way for a new zoom and draws with the list of the moment', async () => {
    const { doc, renders } = fakeDoc()
    await show(doc, [])
    await show(doc, ['1R'], 2)
    expect(renders[0]!.cancelled).toBe(true)
    expect(renders).toHaveLength(2)
    expect(renders[1]!.hidden).toEqual(['1R'])
    await renders[1]!.finish()
    expect(shown()).toBe(renders[1]!.canvas)
    expect(renders).toHaveLength(2)
  })
})
