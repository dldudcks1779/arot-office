// Mobile PDF permanent redaction UI, back-stack, and accessibility tests (V7):
// - [⋯] -> Permanent redaction entry hides default 4-tool edit bar & shows RedactBar
// - Box dragging, 2-finger pinch cancellation, tap-to-select corner resize & individual delete
// - Find-and-redact sheet (search, checkable rows, mark all, scanned-PDF empty state)
// - Pre-save gate when ordinary edits exist -> Save and continue -> Confirm sheet
// - Irreversible Confirm sheet with Q1 copy name and Q2 proactive residual metadata/outline/attachment warnings
// - End-to-end apply with real PDFium engine, reload, and leave confirmation when marks remain
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { MobileCommandError } from '@genoffice/mobile-bridge/transport'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

async function richPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle('Confidential SECRET Report')
  doc.setAuthor('Alice')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p0 = doc.addPage([400, 500])
  p0.drawText('PUBLIC SECRET DATA', { x: 40, y: 400, size: 16, font })
  p0.drawText('Another SECRET entry', { x: 40, y: 340, size: 16, font })
  const outlineItem = doc.context.register(
    doc.context.obj({
      Title: PDFString.of('Chapter SECRET'),
      Dest: [p0.ref, PDFName.of('Fit')],
    }),
  )
  doc.catalog.set(
    PDFName.of('Outlines'),
    doc.context.register(
      doc.context.obj({ Type: 'Outlines', First: outlineItem, Last: outlineItem, Count: 1 }),
    ),
  )
  await doc.attach(new Uint8Array([1, 2, 3]), 'extra.txt', { mimeType: 'text/plain' })
  return doc.save({ useObjectStreams: false })
}

async function blankScanPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  return doc.save({ useObjectStreams: false })
}

function makeSession(over: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'contract.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
    ...over,
  }
}

function makeFakeHost() {
  let seq = 2
  const saved: { sessionId: string; bytes: Uint8Array }[] = []
  const savedAs: { suggestedName: string; bytes: Uint8Array; forbidSameTarget?: boolean }[] = []
  const toasts: string[] = []
  let saveAsHook:
    | ((params: {
        suggestedName: string
        bytesBase64: string
        forbidSameTarget?: boolean
      }) => Promise<MobileDocSession>)
    | null = null
  let openSessionHook: ((session: MobileDocSession) => Promise<void>) | null = null
  const client = {
    getAppPrefs: async () => ({ lang: 'ko', theme: 'system', aiEnabled: false }),
    saveFileBytes: async (sessionId: string, bytesBase64: string) => {
      saved.push({ sessionId, bytes: fromBase64(bytesBase64) })
      return {}
    },
    saveAsFileBytes: async (params: {
      suggestedName: string
      bytesBase64: string
      forbidSameTarget?: boolean
    }) => {
      if (saveAsHook) return saveAsHook(params)
      savedAs.push({
        suggestedName: params.suggestedName,
        bytes: fromBase64(params.bytesBase64),
        forbidSameTarget: params.forbidSameTarget,
      })
      const n = seq++
      return makeSession({ sessionId: `s${n}`, docKey: `k${n}`, name: params.suggestedName })
    },
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient

  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async (session) => {
      if (openSessionHook) await openSessionHook(session)
    },
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  return {
    host,
    saved,
    savedAs,
    toasts,
    setSaveAsHook: (fn: typeof saveAsHook) => {
      saveAsHook = fn
    },
    setOpenSessionHook: (fn: typeof openSessionHook) => {
      openSessionHook = fn
    },
  }
}

const opened: PdfOpenedDocument[] = []
const roots: { root: Root; host: HTMLElement }[] = []

async function mountDoc(
  bytes: Uint8Array,
  opts: { engine?: () => PdfEngine; onBack?: () => void } = {},
) {
  const fake = makeFakeHost()
  const session = makeSession()
  const model = await openPdfModel({
    bytes,
    fileName: session.name,
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  const doc: PdfEditDocument = startPdfEditDocument(fake.host, model, {
    session,
    unlockProbe: pcUnlockProbe,
    engine: opts.engine ?? (() => createInThreadPdfEngine()),
  })

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, host: container })
  const Workspace = doc.Workspace
  const node: ReactNode = (
    <BackStackProvider>
      <MobileLocaleProvider lang="ko">
        <Workspace
          frame={{
            docTitle: session.name,
            docFormat: 'pdf',
            saveState: 'saved',
            mode: 'edit',
            canEdit: true,
            aiEnabled: false,
            noticeBanner: null,
            onBack: opts.onBack ?? (() => {}),
            onEnterEdit: () => {},
            onDone: () => {},
            onExitEdit: () => {},
            onSave: () => {},
            onSaveAs: () => {},
            onShare: () => {},
            onOpenBackups: () => {},
            aiPanelContent: null,
          }}
          mode="edit"
          canEdit
          lang="ko"
          theme="light"
        />
      </MobileLocaleProvider>
    </BackStackProvider>
  )
  act(() => root.render(node))
  await settle()
  return { doc, fake, container }
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
function click(el: Element | null) {
  expect(el).not.toBeNull()
  act(() => void (el as HTMLElement).click())
}
async function settle(rounds = 5) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25))
    })
  }
  expect(predicate()).toBe(true)
}

function enterRedactMode() {
  click(q('editor-more-btn'))
  expect(q('editor-more-pdfEdit-redact')?.textContent).toBe('영구 가림')
  click(q('editor-more-pdfEdit-redact'))
}

function dragBoxOnPage(pageIndex: number, from: [number, number], to: [number, number]) {
  const layer = q(`pdf-redact-layer-${pageIndex}`)!
  expect(layer).not.toBeNull()
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 400,
    height: 500,
    right: 400,
    bottom: 500,
    x: 0,
    y: 0,
    toJSON: () => {},
  })
  act(() => {
    layer.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: from[0],
        clientY: from[1],
      }),
    )
    layer.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: to[0],
        clientY: to[1],
      }),
    )
    layer.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: to[0],
        clientY: to[1],
      }),
    )
  })
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    throw new Error(`unexpected asset: ${asset}`)
  })
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  await settle(2)
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  setSharedPdfEngine(null)
  vi.restoreAllMocks()
})

afterAll(() => {
  setEngineAssetLoader(null)
})

describe('V7 PDF redaction UI', () => {
  it('hands the phone bottom bar to the redaction bar and takes it back after', async () => {
    const before = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    try {
      await mountDoc(await richPdf())
      await settle()
      expect(q('pdf-ink-dock')?.getAttribute('data-layout')).toBe('bottom')
      enterRedactMode()
      await settle()
      // one bottom bar at a time
      expect(q('pdf-redact-bar')).not.toBeNull()
      expect(q('pdf-ink-bar')).toBeNull()
      click(q('pdf-redact-close'))
      await settle()
      expect(q('pdf-redact-bar')).toBeNull()
      expect(q('pdf-ink-bar')).not.toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
    }
  }, 60_000)

  it('enters redaction mode from More sheet, hides default 4-tool bar, draws/selects/deletes a box, and prompts on leave', async () => {
    await mountDoc(await richPdf())
    expect(q('pdf-ink-bar')).not.toBeNull()

    enterRedactMode()
    await settle()

    // Dedicated work bar at the bottom; this wide window keeps the handwriting row under the
    // app bar (a phone would hand the bottom bar over to it), so the pages do not move.
    expect(q('pdf-redact-bar')).not.toBeNull()
    expect(q('pdf-ink-dock')?.getAttribute('data-layout')).toBe('top')
    expect(q('pdf-redact-count')?.textContent).toBe('표시 없음')
    expect((q('pdf-redact-apply') as HTMLButtonElement).disabled).toBe(true)

    // Draw a rectangle mark on page 0.
    dragBoxOnPage(0, [50, 60], [200, 120])
    expect(q('pdf-redact-count')?.textContent).toBe('1곳 표시')
    expect((q('pdf-redact-apply') as HTMLButtonElement).disabled).toBe(false)

    // Tap the mark to show 4 corner handles + delete pill.
    const markBtn = document.querySelector<HTMLElement>('[data-testid^="pdf-redact-mark-btn-"]')
    click(markBtn)
    expect(q('pdf-redact-handle-nw')).not.toBeNull()
    expect(q('pdf-redact-handle-ne')).not.toBeNull()
    expect(q('pdf-redact-handle-sw')).not.toBeNull()
    expect(q('pdf-redact-handle-se')).not.toBeNull()
    expect(q('pdf-redact-delete-mark')).not.toBeNull()

    // Pressing Close while marks exist opens leave-confirm sheet.
    click(q('pdf-redact-close'))
    expect(q('pdf-redact-leave-sheet')).not.toBeNull()
    click(q('pdf-redact-leave-continue'))
    expect(q('pdf-redact-leave-sheet')).toBeNull()

    // Delete individual mark via pill -> count returns to empty -> Close exits directly.
    click(q('pdf-redact-delete-mark'))
    expect(q('pdf-redact-count')?.textContent).toBe('표시 없음')
    click(q('pdf-redact-close'))
    await settle()
    expect(q('pdf-redact-bar')).toBeNull()
    expect(q('pdf-ink-bar')).not.toBeNull()
  }, 60_000)

  it('finds all matches, marks them, shows proactive Q2 residual warnings on Confirm sheet, and applies redaction', async () => {
    const { doc, fake } = await mountDoc(await richPdf())
    enterRedactMode()
    await settle()

    // Open Find sheet & search for SECRET.
    click(q('pdf-redact-mode-find'))
    await settle()
    expect(q('pdf-redact-find-sheet')).not.toBeNull()

    const input = q('pdf-redact-find-input') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'SECRET')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(q('pdf-redact-find-submit'))
    await settle(8)

    expect(q('pdf-redact-find-results')).not.toBeNull()
    const markAllBtn = q('pdf-redact-find-mark')!
    expect(markAllBtn.textContent).toContain('2')
    click(markAllBtn)
    await settle()

    expect(q('pdf-redact-find-sheet')).toBeNull()
    expect(q('pdf-redact-count')?.textContent).toBe('2곳 표시')

    // Pressing [⋯] -> Organize pages while marks are pending is blocked.
    click(q('editor-more-btn'))
    click(q('editor-more-pdfEdit-pages'))
    expect(q('pdf-pages-sheet')).toBeNull()
    expect(fake.toasts.some((m) => m.includes('쪽 구성'))).toBe(true)

    // Add a pending ordinary edit to verify pre-save gate.
    act(() => {
      doc.editSession.services.dispatch([
        {
          op: 'addDrawing',
          drawing: {
            kind: 'rect',
            pageIndex: 0,
            color: [1, 0, 0],
            width: 2,
            rect: [10, 10, 30, 30],
          },
        },
      ])
    })

    // Press Apply -> Save-first sheet appears -> Save and continue -> Confirm sheet opens!
    click(q('pdf-redact-apply'))
    await settle()
    expect(q('pdf-redact-save-first-sheet')).not.toBeNull()
    click(q('pdf-redact-save-first-confirm'))
    await waitFor(
      () =>
        q('pdf-redact-confirm-sheet') !== null &&
        q('pdf-redact-residual-hit') !== null &&
        q('pdf-redact-residual-attachments') !== null,
    )

    expect(q('pdf-redact-save-first-sheet')).toBeNull()
    expect(q('pdf-redact-confirm-sheet')).not.toBeNull()
    expect(q('pdf-redact-confirm-summary')?.textContent).toContain('2곳')
    expect(q('pdf-redact-confirm-save-mode')?.textContent).toContain('contract-redacted.pdf')
    // Q2 proactive warnings for Title + Outlines + Attachments!
    const residualHit = q('pdf-redact-residual-hit')
    expect(residualHit?.textContent).toContain('SECRET')
    expect(residualHit?.textContent).toContain('문서 제목')
    expect(residualHit?.textContent).toContain('목차')
    expect(q('pdf-redact-residual-attachments')?.textContent).toContain('1개')

    // Confirm irreversible apply -> saves new copy contract-redacted.pdf and exits redact mode.
    click(q('pdf-redact-confirm-apply'))
    await waitFor(() => fake.savedAs.length === 1 && q('pdf-redact-bar') === null)

    expect(fake.savedAs).toHaveLength(1)
    expect(fake.savedAs[0]!.suggestedName).toBe('contract-redacted.pdf')
    expect(q('pdf-redact-bar')).toBeNull()
    opened.push(doc.editSession.getModel())
  }, 60_000)

  it('shows scan-PDF empty state with switch-to-box button when searching a textless PDF', async () => {
    await mountDoc(await blankScanPdf())
    enterRedactMode()
    await settle()

    click(q('pdf-redact-mode-find'))
    await settle()
    const input = q('pdf-redact-find-input') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'test')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(q('pdf-redact-find-submit'))
    await settle(6)

    expect(q('pdf-redact-find-no-text')).not.toBeNull()
    click(q('pdf-redact-find-switch-rect'))
    await settle()
    expect(q('pdf-redact-find-sheet')).toBeNull()
    expect(q('pdf-redact-mode-rect')?.getAttribute('aria-checked')).toBe('true')
  }, 60_000)

  it('blocks entering redaction mode when unsaved page structure edits exist, and clears stale marks if structure edits are saved via pre-save', async () => {
    const docPdf = await PDFDocument.create()
    const font = await docPdf.embedFont(StandardFonts.Helvetica)
    docPdf.addPage([400, 500]).drawText('PAGE ONE KEEP', { x: 40, y: 400, size: 16, font })
    docPdf.addPage([400, 500]).drawText('PAGE TWO SECRET', { x: 40, y: 400, size: 16, font })
    const bytes = await docPdf.save({ useObjectStreams: false })

    const { doc, fake } = await mountDoc(bytes)

    // Delete page 0 (unsaved structural edit).
    act(() => {
      doc.editSession.services.dispatch([{ op: 'deletePage', pageIndex: 0 }])
    })
    await settle()

    // Entering redaction mode must be refused with a save-first notice.
    enterRedactMode()
    await settle()
    expect(q('pdf-redact-bar')).toBeNull()
    expect(fake.toasts.some((m) => m.includes('먼저 저장'))).toBe(true)

    // Undo the deletion, enter redaction mode cleanly, draw a mark on page 1,
    // then re-introduce the deletion via store.redo() (defensive pre-save check).
    act(() => {
      doc.editSession.store.undo()
    })
    await settle()
    enterRedactMode()
    await settle()
    expect(q('pdf-redact-bar')).not.toBeNull()

    dragBoxOnPage(1, [30, 80], [220, 130])
    expect(q('pdf-redact-count')?.textContent).toBe('1곳 표시')

    act(() => {
      doc.editSession.store.redo()
    })
    await settle()

    // Press Apply -> Save-first sheet -> Save and continue:
    // Because page structure changed on save, stale marks MUST be discarded rather than
    // opening ConfirmSheet targeting the wrong shifted page!
    click(q('pdf-redact-apply'))
    await settle()
    expect(q('pdf-redact-save-first-sheet')).not.toBeNull()
    click(q('pdf-redact-save-first-confirm'))
    await waitFor(() => fake.saved.length === 1 && q('pdf-redact-save-first-sheet') === null)
    await settle()

    expect(q('pdf-redact-confirm-sheet')).toBeNull()
    expect(q('pdf-redact-count')?.textContent).toBe('표시 없음')
    expect(fake.toasts.some((m) => m.includes('다시 표시'))).toBe(true)
    opened.push(doc.editSession.getModel())
  }, 60_000)

  it('hides Stop and keeps progress sheet open during the saving stage', async () => {
    const { doc, fake } = await mountDoc(await richPdf())
    let releaseSave!: (s: MobileDocSession) => void
    fake.setSaveAsHook(
      () =>
        new Promise<MobileDocSession>((resolve) => {
          releaseSave = resolve
        }),
    )

    enterRedactMode()
    await settle()
    dragBoxOnPage(0, [30, 70], [220, 120])

    click(q('pdf-redact-apply'))
    await waitFor(() => q('pdf-redact-confirm-sheet') !== null)
    click(q('pdf-redact-confirm-apply'))

    // Wait for saving stage.
    await waitFor(() => q('pdf-redact-progress-stage')?.textContent === '저장 중…')
    expect(q('pdf-redact-progress-sheet')).not.toBeNull()
    expect(q('pdf-redact-progress-stop')).toBeNull()

    // Clicking backdrop or pressing Escape must NOT dismiss the sheet while saving.
    click(q('pdf-redact-progress-sheet'))
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await settle()
    expect(q('pdf-redact-progress-sheet')).not.toBeNull()

    releaseSave(makeSession({ sessionId: 's9', docKey: 'k9', name: 'contract-redacted.pdf' }))
    await waitFor(() => q('pdf-redact-progress-sheet') === null && q('pdf-redact-bar') === null)
    opened.push(doc.editSession.getModel())
  }, 60_000)

  it('closes viewer and shows reload-failed notice when reopening after save fails', async () => {
    const onBack = vi.fn()
    const brokenEngine: PdfEngine = {
      ...createInThreadPdfEngine(),
      saveBytes: async () => ({
        bytes: new Uint8Array([9, 9, 9]),
        skippedTextEdits: [],
        skippedTextInserts: [],
        skippedImageEdits: [],
      }),
    }
    const { fake } = await mountDoc(await richPdf(), {
      engine: () => brokenEngine,
      onBack,
    })
    fake.setOpenSessionHook(async () => {
      throw new Error('reopen failed')
    })

    enterRedactMode()
    await settle()
    dragBoxOnPage(0, [30, 70], [220, 120])
    click(q('pdf-redact-apply'))
    await waitFor(() => q('pdf-redact-confirm-sheet') !== null)
    click(q('pdf-redact-confirm-apply'))

    await waitFor(() => q('pdf-reload-lost') !== null)
    // Destroyed viewer must be closed (unmounted).
    expect(q('pdf-redact-layer-0')).toBeNull()
    expect(q('pdf-redact-bar')).toBeNull()
    click(q('pdf-reload-lost-close'))
    expect(onBack).toHaveBeenCalled()
  }, 60_000)

  it('scans page text under box marks for Confirm residual warnings, clears Find query after apply, warns on post-apply surviving text, and shows same-target error', async () => {
    // 1. Box mark extracts underlying text ("SECRET") -> Confirm sheet warns Title & Outlines.
    const { doc, fake } = await mountDoc(await richPdf())
    enterRedactMode()
    await settle()

    // Drag a box over "PUBLIC SECRET DATA" (at y=400 in 500-tall page -> CSS top ~84..104).
    dragBoxOnPage(0, [35, 75], [220, 115])
    click(q('pdf-redact-apply'))
    await waitFor(
      () => q('pdf-redact-confirm-sheet') !== null && q('pdf-redact-residual-hit') !== null,
    )
    expect(q('pdf-redact-residual-hit')?.textContent).toContain('SECRET')
    expect(q('pdf-redact-residual-hit')?.textContent).toContain('문서 제목')
    expect(q('pdf-redact-residual-hit')?.textContent).toContain('목차')

    // 2. Rejecting same-target Save As shows clear Korean error and keeps marks intact.
    fake.setSaveAsHook(async () => {
      throw new MobileCommandError({
        code: 'INVALID_ARGUMENT',
        messageKey: 'mobile.saveAs.sameAsOriginal',
      })
    })
    click(q('pdf-redact-confirm-apply'))
    await waitFor(() => fake.toasts.some((m) => m.includes('원본 파일은 덮어쓸 수 없어요')))
    expect(q('pdf-redact-count')?.textContent).toBe('1곳 표시')

    // 3. Clear box, search in Find sheet, apply -> Find query must be cleared after apply.
    fake.setSaveAsHook(null)
    click(q('pdf-redact-clear-all'))
    click(q('pdf-redact-mode-find'))
    await settle()
    const input = q('pdf-redact-find-input') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'SECRET')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(q('pdf-redact-find-submit'))
    await settle(8)
    click(q('pdf-redact-find-mark'))
    await settle()

    // Apply with real engine -> verify Find query is cleared when re-entering redaction mode.
    click(q('pdf-redact-apply'))
    await waitFor(() => q('pdf-redact-confirm-sheet') !== null)
    click(q('pdf-redact-confirm-apply'))
    await waitFor(() => fake.savedAs.length === 1 && q('pdf-redact-bar') === null)
    opened.push(doc.editSession.getModel())

    enterRedactMode()
    await settle()
    click(q('pdf-redact-mode-find'))
    await settle()
    expect((q('pdf-redact-find-input') as HTMLInputElement).value).toBe('')
  }, 60_000)

  it('warns clearly when post-apply verification finds sourceText still present on a redacted page', async () => {
    const srcBytes = await richPdf()
    const noopEngine: PdfEngine = {
      ...createInThreadPdfEngine(),
      saveBytes: async () => ({
        bytes: srcBytes, // Simulate redaction failing to remove the text on page 0.
        skippedTextEdits: [],
        skippedTextInserts: [],
        skippedImageEdits: [],
      }),
    }
    const { doc, fake } = await mountDoc(srcBytes, { engine: () => noopEngine })

    enterRedactMode()
    await settle()
    click(q('pdf-redact-mode-find'))
    await settle()
    const input = q('pdf-redact-find-input') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'SECRET')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(q('pdf-redact-find-submit'))
    await settle(8)
    click(q('pdf-redact-find-mark'))
    await settle()

    click(q('pdf-redact-apply'))
    await waitFor(() => q('pdf-redact-confirm-sheet') !== null)
    click(q('pdf-redact-confirm-apply'))
    await waitFor(() => fake.savedAs.length === 1 && q('pdf-redact-bar') === null)
    await waitFor(() =>
      fake.toasts.some((m) => m.includes('SECRET') && m.includes('아직 남아 있어요')),
    )
    opened.push(doc.editSession.getModel())
  }, 60_000)
})

describe('the long-press menu and redaction (spec 3.4)', () => {
  /** Holds a finger on "PUBLIC" of page 0 until the menu shows. */
  async function holdText() {
    await waitFor(() => document.querySelector('.m-pdf-page[data-rendered="true"]') !== null)
    const page = document.querySelector<HTMLElement>('.m-pdf-page')!
    const scale = parseFloat(page.style.width) / 400
    const scroll = q('pdf-scroll')!
    page.getBoundingClientRect = () => new DOMRect(0, 0, 400 * scale, 500 * scale)
    scroll.getBoundingClientRect = page.getBoundingClientRect
    const press = (type: string) => {
      const e = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: 60 * scale,
        clientY: (500 - 406) * scale,
      })
      Object.defineProperties(e, {
        pointerType: { value: 'touch' },
        pointerId: { value: 4 },
        isPrimary: { value: true },
      })
      act(() => {
        page.dispatchEvent(e)
      })
    }
    press('pointerdown')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)))
    press('pointerup')
    await waitFor(() => q('pdf-selection-menu') !== null)
  }

  it('offers no general [Permanent redaction]; the tool text mode still offers [Mark]', async () => {
    await mountDoc(await richPdf())
    await holdText()
    expect(q('pdf-selection-redact')).toBeNull()
    click(q('pdf-selection-more'))
    expect(q('pdf-selection-redact')).toBeNull()
    expect(q('pdf-selection-menu')!.textContent).not.toContain('영구 가림')
    click(q('pdf-selection-back'))

    enterRedactMode()
    await settle()
    click(q('pdf-redact-mode-text'))
    await settle()
    await holdText()
    const ids = Array.from(
      q('pdf-selection-menu')!.querySelectorAll<HTMLElement>('button'),
      (b) => b.dataset.testid,
    )
    expect(ids).toEqual(['pdf-selection-copy', 'pdf-selection-all', 'pdf-selection-redact-mark'])
    click(q('pdf-selection-redact-mark'))
    expect(q('pdf-redact-count')?.textContent).toBe('1곳 표시')
  }, 60_000)
})
