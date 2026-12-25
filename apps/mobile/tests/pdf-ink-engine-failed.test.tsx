// When the handwriting engine cannot be loaded, a finished stroke cannot be written: the person is
// told so instead of seeing the line vanish.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

vi.mock('@genoffice/ink-engine', async (original) => ({
  ...(await original<typeof import('@genoffice/ink-engine')>()),
  isInkEngineReady: () => false,
  initInkEngine: () => Promise.reject(new Error('no engine')),
}))

import type { PdfFeatureContext, PdfFeaturePage } from '../src/renderer/editors/pdf/edit'
import { useInkWriting } from '../src/renderer/editors/pdf/features/ink/layer'
import { createPenInputRouter } from '../src/renderer/editors/shared/penInput'
import { translateMobile } from '../src/renderer/i18n/strings'

let root: Root | null = null
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(() => {
  act(() => root?.unmount())
  host.remove()
  vi.restoreAllMocks()
})

it('says that the stroke was not kept', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const showToast = vi.fn()
  const dispatch = vi.fn()
  const services = { showToast, dispatch, engine: () => ({}) }
  const model = { pages: [], proxy: {} }
  const edits = { deleted: new Set(), drawings: [], annotDeletes: [], annotMoves: [], markups: [] }
  const router = createPenInputRouter()
  const ctx = {
    editing: true,
    activeTool: 'pen',
    model,
    services,
    edits,
    t: (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key),
    ink: { router, penPrefs: router.prefs(), settings: { smoothing: 'medium' } },
  } as unknown as PdfFeatureContext
  const page = {
    pageIndex: 0,
    geom: { pw: 400, ph: 500, rot: 0 },
    scale: 1,
    width: 400,
    height: 500,
    rendered: true,
  } as PdfFeaturePage
  function Surface(): ReactNode {
    const chrome = useInkWriting(ctx, {
      tool: 'pen',
      pen: { tool: 'ballpoint', color: [0, 0, 0], width: 2 },
      shapeSnap: false,
      straight: 'off',
    })
    return chrome.renderPageOverlay?.(page)
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(<Surface />))
  const el = host.querySelector('.m-pdf-ink-write')!
  for (const [type, x] of [
    ['pointerdown', 20],
    ['pointermove', 60],
    ['pointerup', 100],
  ] as const)
    act(() => {
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'pen',
          clientX: x,
          clientY: 40,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      )
    })
  await act(async () => {
    await new Promise((done) => setTimeout(done, 5))
  })
  expect(dispatch).not.toHaveBeenCalled()
  expect(showToast).toHaveBeenCalledTimes(1)
  expect(showToast).toHaveBeenCalledWith({
    message: translateMobile('ko', 'pdfInkEngineFailed'),
    tone: 'error',
  })
})
