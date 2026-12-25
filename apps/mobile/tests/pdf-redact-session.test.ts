// Mobile PDF redaction session tests (V7): redaction SavePdfRequest shape,
// pre-save gate, worker dispose before base64 IPC save (Q3), previous.destroy()
// before reload, first apply -> new copy {name}-redacted.pdf and subsequent
// apply in place on that copy (Q1), recoveryDiscard, searchIndex.clear(),
// store.reset(), abort/OOM/fail-closed preservation, structural op blocking,
// and AI blocking with MobileAiBlockedError('hidden-unverified') (Q4).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { MobileCommandError } from '@genoffice/mobile-bridge/transport'
import { isMobileAiBlocked } from '../src/renderer/ai/blocked'
import type { EditorAiContext, EditorHost } from '../src/renderer/editors/editorKind'
import {
  buildRedactionSaveRequest,
  redactedPdfFileName,
  startPdfEditDocument,
  type Op,
  type PdfEditDocument,
  type PdfRedactionStage,
} from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))

async function samplePdf(lines = ['PUBLIC SECRET PUBLIC']): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const line of lines) {
    doc.addPage([300, 200]).drawText(line, { x: 20, y: 90, size: 18, font })
  }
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

const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function makeFakeHost(events: string[] = []) {
  let nextId = 2
  const saved: { sessionId: string; bytes: Uint8Array }[] = []
  const savedAs: {
    suggestedName: string
    format: string
    bytes: Uint8Array
    forbidSameTarget?: boolean
  }[] = []
  const discarded: string[] = []
  const toasts: string[] = []
  const updates: MobileDocSession[] = []
  const openedSessions: MobileDocSession[] = []
  let failSaveAs: unknown = null
  let failSaveInPlace: unknown = null
  let saveAsHook:
    | ((params: {
        suggestedName: string
        format: string
        bytesBase64: string
        forbidSameTarget?: boolean
      }) => Promise<MobileDocSession>)
    | null = null
  let openSessionHook: ((session: MobileDocSession) => Promise<void>) | null = null

  const client = {
    getAppPrefs: async () => ({ lang: 'ko', theme: 'system', aiEnabled: true }),
    saveFileBytes: async (sessionId: string, bytesBase64: string) => {
      events.push('client:saveFileBytes')
      if (failSaveInPlace) throw failSaveInPlace
      saved.push({ sessionId, bytes: fromBase64(bytesBase64) })
      return {}
    },
    saveAsFileBytes: async (params: {
      suggestedName: string
      format: string
      bytesBase64: string
      forbidSameTarget?: boolean
    }) => {
      events.push('client:saveAsFileBytes')
      if (saveAsHook) return saveAsHook(params)
      if (failSaveAs) throw failSaveAs
      savedAs.push({
        suggestedName: params.suggestedName,
        format: params.format,
        bytes: fromBase64(params.bytesBase64),
        forbidSameTarget: params.forbidSameTarget,
      })
      const n = nextId++
      return makeSession({
        sessionId: `s${n}`,
        docKey: `k${n}`,
        name: params.suggestedName,
      })
    },
    recoveryDiscard: async (docKey: string) => {
      events.push(`client:recoveryDiscard:${docKey}`)
      discarded.push(docKey)
      return { ok: true }
    },
    recoveryWrite: async () => ({ ok: true }),
  } as unknown as MobileClient

  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: (patch) => {
      if (patch.session) updates.push(patch.session)
    },
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async (session) => {
      openedSessions.push(session)
      if (openSessionHook) await openSessionHook(session)
    },
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  return {
    host,
    saved,
    savedAs,
    discarded,
    toasts,
    updates,
    openedSessions,
    setFailSaveAs: (err: unknown) => {
      failSaveAs = err
    },
    setFailSaveInPlace: (err: unknown) => {
      failSaveInPlace = err
    },
    setSaveAsHook: (fn: typeof saveAsHook) => {
      saveAsHook = fn
    },
    setOpenSessionHook: (fn: typeof openSessionHook) => {
      openSessionHook = fn
    },
  }
}

const opened: PdfOpenedDocument[] = []

async function openDoc(bytes: Uint8Array, over: Partial<MobileDocSession> = {}) {
  const s = makeSession(over)
  const model = await openPdfModel({
    bytes,
    fileName: s.name,
    writable: s.writable,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  return { model, session: s }
}

beforeAll(() => {
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    throw new Error(`unexpected asset: ${asset}`)
  })
})

afterEach(async () => {
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

afterAll(() => {
  setEngineAssetLoader(null)
})

describe('redactedPdfFileName & buildRedactionSaveRequest', () => {
  it('builds {stem}-redacted.pdf names cleanly', () => {
    expect(redactedPdfFileName('contract.pdf')).toBe('contract-redacted.pdf')
    expect(redactedPdfFileName('REPORT.PDF')).toBe('REPORT-redacted.pdf')
    expect(redactedPdfFileName('draft.v2.pdf')).toBe('draft.v2-redacted.pdf')
    expect(redactedPdfFileName('memo')).toBe('memo-redacted.pdf')
    expect(redactedPdfFileName('   ')).toBe('document-redacted.pdf')
  })

  it('builds a clean redaction-only SavePdfRequest preserving savedStaticFormFills and decryption', () => {
    const fills = [
      {
        id: 'f1',
        kind: 'text' as const,
        pageIndex: 0,
        rect: [10, 10, 50, 30] as [number, number, number, number],
        text: 'hi',
        fontSize: 12,
      },
    ]
    const req = buildRedactionSaveRequest(
      [{ pageIndex: 0, rect: [20, 80, 140, 110] }],
      { encrypted: true, password: 'secret' },
      { savedStaticFormFills: fills },
    )
    expect(req.redactions).toEqual([{ pageIndex: 0, rect: [20, 80, 140, 110] }])
    expect(req.markups).toEqual([])
    expect(req.drawings).toEqual([])
    expect(req.formValues).toEqual([])
    expect(req.stamps).toEqual([])
    expect(req.annotations).toBeUndefined()
    expect(req.staticFormFills).toEqual(fills)
    expect(req.protectionDirty).toBe(false)
    expect(req.decryption).toEqual({ userPassword: 'secret' })
  })
})

describe('PdfEditSession.applyRedactions lifecycle', () => {
  it('refuses when ordinary pending edits exist until saved first', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host } = makeFakeHost()
    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    const rectOp: Op = {
      op: 'addDrawing',
      drawing: { kind: 'rect', pageIndex: 0, color: [1, 0, 0], width: 2, rect: [10, 10, 40, 40] },
    }
    doc.editSession.services.dispatch([rectOp])
    expect(doc.editSession.services.hasPendingEdits()).toBe(true)

    const result = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [78, 84, 145, 112] },
    ])
    expect(result).toEqual({ ok: false, reason: 'save-first' })
  })

  it('first apply saves new {name}-redacted.pdf, disposes worker BEFORE save, destroys previous model BEFORE reopen, and second apply updates copy in place (Q1 & Q3)', async () => {
    const events: string[] = []
    const bytes = await samplePdf(['PUBLIC SECRET PUBLIC', 'SECOND SECRET LINE'])
    const { model, session } = await openDoc(bytes)
    const { host, saved, savedAs, discarded, updates } = makeFakeHost(events)

    const realEngine = createInThreadPdfEngine()
    const spyEngine: PdfEngine = {
      ...realEngine,
      saveBytes: async (src, req) => {
        events.push('engine:saveBytes')
        return realEngine.saveBytes(src, req)
      },
      dispose: () => {
        events.push('engine:dispose')
        realEngine.dispose()
      },
    }

    const origDestroy = model.destroy.bind(model)
    vi.spyOn(model, 'destroy').mockImplementation(async () => {
      events.push('model:destroy')
      await origDestroy()
    })
    const clearSearchSpy = vi.spyOn(model.searchIndex, 'clear')

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => spyEngine,
    })

    expect(doc.editSession.services.isRedactedCopy()).toBe(false)
    const stages: PdfRedactionStage[] = []
    const first = await doc.editSession.services.applyRedactions(
      [{ pageIndex: 0, rect: [78, 84, 145, 112] }],
      { onStage: (s) => stages.push(s) },
    )
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.savedAsNew).toBe(true)
    expect(savedAs).toHaveLength(1)
    expect(savedAs[0]!.suggestedName).toBe('contract-redacted.pdf')
    expect(saved).toHaveLength(0)
    expect(discarded).toContain('k1')
    expect(updates[0]?.name).toBe('contract-redacted.pdf')
    expect(clearSearchSpy).toHaveBeenCalled()
    expect(stages).toEqual(['checking', 'applying', 'saving'])

    // Worker dispose MUST happen BEFORE saveAsFileBytes (Q3 memory peak split).
    expect(events.indexOf('engine:dispose')).toBeGreaterThan(events.indexOf('engine:saveBytes'))
    expect(events.indexOf('engine:dispose')).toBeLessThan(events.indexOf('client:saveAsFileBytes'))
    // Previous PDF.js model MUST be destroyed before the new model opens.
    expect(events.indexOf('model:destroy')).toBeGreaterThan(
      events.indexOf('client:saveAsFileBytes'),
    )

    // Session now holds the redacted copy; a second redaction applies in place (Q1).
    expect(doc.editSession.services.isRedactedCopy()).toBe(true)
    const secondModel = doc.editSession.getModel()
    opened.push(secondModel)

    const second = await doc.editSession.services.applyRedactions([
      { pageIndex: 1, rect: [70, 84, 160, 112] },
    ])
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.savedAsNew).toBe(false)
    expect(saved).toHaveLength(1)
    expect(savedAs).toHaveLength(1)
    opened.push(doc.editSession.getModel())
  }, 60_000)

  it('aborts worker immediately on signal cancel and preserves original document', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, savedAs } = makeFakeHost()
    const disposed = vi.fn()

    let rejectSave!: (err: Error) => void
    const hangingEngine = {
      ...createInThreadPdfEngine(),
      saveBytes: () =>
        new Promise<never>((_res, rej) => {
          rejectSave = rej
        }),
      dispose: () => {
        disposed()
        rejectSave?.(new Error('pdf engine disposed'))
      },
    } as PdfEngine

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => hangingEngine,
    })

    const controller = new AbortController()
    const pending = doc.editSession.services.applyRedactions(
      [{ pageIndex: 0, rect: [20, 80, 140, 110] }],
      { signal: controller.signal },
    )
    controller.abort()
    const res = await pending
    expect(res).toEqual({ ok: false, reason: 'cancelled' })
    expect(disposed).toHaveBeenCalled()
    expect(savedAs).toHaveLength(0)
    expect(doc.editSession.getModel()).toBe(model)
  })

  it('classifies OOM and PC fail-closed errors without mutating the document', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, savedAs } = makeFakeHost()

    const cases: [Error, string][] = [
      [new RangeError('Array buffer allocation failed'), 'oom'],
      [new Error('pdf engine worker failed: out of memory'), 'oom'],
      [new Error('redaction intersects a form field on page 1'), 'form-field'],
      [new Error('redaction intersects a shared image on page 1'), 'shared-image'],
      [new Error('redaction intersects an image Form XObject on page 1'), 'form-xobject'],
    ]

    for (const [err, expected] of cases) {
      const disposed = vi.fn()
      const failingEngine = {
        ...createInThreadPdfEngine(),
        saveBytes: async () => {
          throw err
        },
        dispose: disposed,
      } as PdfEngine

      const doc = startPdfEditDocument(host, model, {
        session,
        unlockProbe: pcUnlockProbe,
        engine: () => failingEngine,
      })
      const res = await doc.editSession.services.applyRedactions([
        { pageIndex: 0, rect: [20, 80, 140, 110] },
      ])
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.reason).toBe(expected)
      expect(disposed).toHaveBeenCalled()
      expect(savedAs).toHaveLength(0)
      expect(doc.editSession.getModel()).toBe(model)
    }
  })

  it('preserves original document when user cancels OS Save As dialog', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, setFailSaveAs } = makeFakeHost()
    setFailSaveAs(new MobileCommandError({ code: 'USER_CANCELLED', messageKey: 'cancelled' }))

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    const res = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [78, 84, 145, 112] },
    ])
    expect(res).toEqual({ ok: false, reason: 'cancelled' })
    expect(doc.editSession.getModel()).toBe(model)
    expect(doc.editSession.services.isRedactedCopy()).toBe(false)
  }, 60_000)

  it('blocks structural page ops while pending redaction marks exist', async () => {
    const bytes = await samplePdf(['Page 1', 'Page 2'])
    const { model, session } = await openDoc(bytes)
    const { host, toasts } = makeFakeHost()

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    doc.editSession.services.setPendingRedactions(2)
    expect(doc.editSession.hasPendingRedactions()).toBe(true)

    const plan = doc.editSession.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }])
    expect(plan.failures.length).toBeGreaterThan(0)
    expect(doc.editSession.store.hasEdits()).toBe(false)
    expect(toasts.length).toBeGreaterThan(0)

    // Clearing pending redactions restores structural ops.
    doc.editSession.services.setPendingRedactions(0)
    const okPlan = doc.editSession.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }])
    expect(okPlan.failures).toHaveLength(0)
    expect(doc.editSession.store.hasEdits()).toBe(true)
  })

  it('blocks AI run with MobileAiBlockedError(hidden-unverified) when pending redactions exist (Q4)', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host } = makeFakeHost()

    const doc: PdfEditDocument = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    const aiCtx: EditorAiContext = {
      getLang: () => 'ko',
      getMode: () => 'edit',
      getCapabilities: () => ({
        writable: true,
        encrypted: false,
        distribution: false,
        isUntitled: false,
      }),
      switchToEdit: () => {},
      setUndo: () => {},
    }

    doc.editSession.services.setPendingRedactions(1)
    let caught: unknown = null
    try {
      await doc.createAiRun!(aiCtx)
    } catch (err) {
      caught = err
    }
    expect(isMobileAiBlocked(caught)).toBe(true)
    if (isMobileAiBlocked(caught)) expect(caught.kind).toBe('hidden-unverified')

    // Also blocks mid-run if marks are added after createAiRun started.
    doc.editSession.services.setPendingRedactions(0)
    const run = await doc.createAiRun!(aiCtx)
    doc.editSession.services.setPendingRedactions(1)
    let ctxErr: unknown = null
    try {
      run.skill.buildContext?.()
    } catch (err) {
      ctxErr = err
    }
    expect(isMobileAiBlocked(ctxErr)).toBe(true)
    if (isMobileAiBlocked(ctxErr)) expect(ctxErr.kind).toBe('hidden-unverified')
    let toolErr: unknown = null
    try {
      await run.skill.executeTool(
        { id: '1', name: 'read_pages', input: { pages: [1] } },
        new AbortController().signal,
      )
    } catch (err) {
      toolErr = err
    }
    expect(isMobileAiBlocked(toolErr)).toBe(true)
  })

  it('rejects concurrent applyRedactions while a redaction is in flight (including saving stage)', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, setSaveAsHook } = makeFakeHost()

    let releaseSave!: (s: MobileDocSession) => void
    let saveCalls = 0
    setSaveAsHook(
      () =>
        new Promise<MobileDocSession>((resolve) => {
          saveCalls += 1
          releaseSave = resolve
        }),
    )

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    let reachedSaving = false
    const firstPromise = doc.editSession.services.applyRedactions(
      [{ pageIndex: 0, rect: [78, 84, 145, 112] }],
      {
        onStage: (s) => {
          if (s === 'saving') reachedSaving = true
        },
      },
    )

    // Wait until the first run reaches the saving stage.
    const deadline = Date.now() + 15_000
    while (!reachedSaving && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15))
    }
    expect(reachedSaving).toBe(true)
    expect(doc.editSession.isSaving()).toBe(true)

    // A second overlapping apply must be rejected immediately with reason 'busy'.
    const second = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [78, 84, 145, 112] },
    ])
    expect(second).toEqual({ ok: false, reason: 'busy' })
    expect(saveCalls).toBe(1)

    releaseSave(makeSession({ sessionId: 's2', docKey: 'k2', name: 'contract-redacted.pdf' }))
    const first = await firstPromise
    expect(first.ok).toBe(true)
    expect(doc.editSession.isSaving()).toBe(false)
    opened.push(doc.editSession.getModel())
  }, 60_000)

  it('marks session lost, locks edits, and attempts host.openSession when reload fails after destroy', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, openedSessions, toasts, setOpenSessionHook } = makeFakeHost()
    setOpenSessionHook(async () => {
      throw new Error('reopen failed too')
    })

    const brokenOutputEngine: PdfEngine = {
      ...createInThreadPdfEngine(),
      saveBytes: async () => ({
        bytes: new Uint8Array([0, 1, 2, 3]), // Corrupt bytes force openFromBytes to throw.
        skippedTextEdits: [],
        skippedTextInserts: [],
        skippedImageEdits: [],
      }),
    }

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => brokenOutputEngine,
    })

    const res = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [20, 80, 140, 110] },
    ])
    expect(res).toEqual({ ok: false, reason: 'reload-failed' })
    expect(openedSessions).toHaveLength(1)
    expect(openedSessions[0]?.name).toBe('contract-redacted.pdf')
    expect(doc.editSession.isLost()).toBe(true)
    expect(doc.lost?.()).toBe(true)
    expect(toasts.some((m) => m.includes('다시 불러오지'))).toBe(true)

    // Store must remain locked so editing cannot continue on the destroyed document.
    const plan = doc.editSession.services.dispatch([
      {
        op: 'addDrawing',
        drawing: { kind: 'rect', pageIndex: 0, color: [1, 0, 0], width: 2, rect: [10, 10, 30, 30] },
      },
    ])
    expect(plan.failures.length).toBeGreaterThan(0)
    expect(doc.editSession.store.hasEdits()).toBe(false)

    // Further redaction or save attempts on the lost session are refused.
    const retry = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [20, 80, 140, 110] },
    ])
    expect(retry.ok).toBe(false)
  })

  it('passes forbidSameTarget=true on first redaction Save As and reports same-target error cleanly', async () => {
    const bytes = await samplePdf()
    const { model, session } = await openDoc(bytes)
    const { host, savedAs, setSaveAsHook } = makeFakeHost()

    let receivedForbid: boolean | undefined
    setSaveAsHook(async (params) => {
      receivedForbid = params.forbidSameTarget
      throw new MobileCommandError({
        code: 'INVALID_ARGUMENT',
        messageKey: 'mobile.saveAs.sameAsOriginal',
        detail: 'cannot overwrite original',
      })
    })

    const doc = startPdfEditDocument(host, model, {
      session,
      unlockProbe: pcUnlockProbe,
      engine: () => createInThreadPdfEngine(),
    })

    const res = await doc.editSession.services.applyRedactions([
      { pageIndex: 0, rect: [78, 84, 145, 112] },
    ])
    expect(receivedForbid).toBe(true)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.reason).toBe('same-target')
    expect(savedAs).toHaveLength(0)
    expect(doc.editSession.getModel()).toBe(model)
    expect(doc.editSession.services.isRedactedCopy()).toBe(false)
  }, 60_000)
})
