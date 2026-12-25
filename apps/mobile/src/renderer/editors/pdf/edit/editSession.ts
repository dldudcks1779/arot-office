// One open PDF with its pending edits: save, Save As, share, recovery copies, the
// reload after a save, and the services the feature slots call. No React here; the
// Workspace (startPdfEditDocument.tsx) and the chrome hook read it.
//
// Save follows the PC editor (spec 2.2, 3.11): nothing changed → nothing written;
// otherwise the PC save code in the engine worker writes the whole file; a verify
// failure or a refused write keeps every pending edit and leaves the file alone.
import type { Params } from '@genoffice/i18n'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import { imageRectKey } from '../../../../../../pdf/src/renderer/ImageEditLayer'
import { savedAnnotsInUse } from '../../../../../../pdf/src/renderer/edit-state'
import type { EditSnapshot } from '../../../../../../pdf/src/renderer/edit-state'
import type { OpContext } from '../../../../../../pdf/src/renderer/edit-ops'
import type { MobileStringKey } from '../../../i18n/strings'
import type { EditorHost, EditorPdfExportResult } from '../../editorKind'
import { getPdfEngine, type PdfEngine, type PdfSaveResult } from '../engine'
import type { PdfUnlockProbe } from '../openTypes'
import { pdfPageGeom, setPendingPageGeometry, type PdfOpenedDocument } from '../view/model'
import { grownPageGeom, growthOf } from '../view/pageGrowth'
import { openPdfModel } from '../view/openPdf'
import { sharePdfOriginal } from '../view/startPdfDocument'
import { createPdfEditStore, newEditId, snapshotHasEdits, type PdfEditStore } from './editStore'
import { pickPdfFile } from './pickPdfFile'
import { createRecoveryGate } from './recoveryGate'
import { pendingPageGeometry } from './shownPages'
import { hasIntactSignature } from './signatureRisk'
import {
  assertAnnotationChoice,
  buildRedactionSaveRequest,
  buildSavePdfRequest,
  pdfFileName,
  redactedPdfFileName,
  visiblePageList,
} from './saveRequest'
import type {
  Op,
  PdfAnnotationChoice,
  PdfEditServices,
  PdfOpContextProvider,
  PdfOpenDraft,
  PdfRedactionApplyOptions,
  PdfRedactionApplyResult,
  PdfRequestExtras,
  PdfSignatureHandler,
  PdfSignedWriteChoice,
  RedactionInput,
} from './types'

/** Asks how a Save As copy handles annotations; null when the person cancelled. */
export type PdfAnnotationPrompt = () => Promise<PdfAnnotationChoice | null>

/** Asks before a signed file is written over; null keeps the file as it is. */
export type PdfSignedWritePrompt = (options: {
  readonly canCopy: boolean
}) => Promise<PdfSignedWriteChoice | null>

export interface PdfEditSessionOptions {
  readonly host: EditorHost
  readonly model: PdfOpenedDocument
  /** The session the document was opened in (App passes it to every save/share call too). */
  readonly session: MobileDocSession
  /** Used when the document is reloaded from saved bytes (an encrypted file asks it again). */
  readonly unlockProbe: PdfUnlockProbe
  /** Clock of the recovery-copy rules (tests). */
  readonly now?: () => number
  readonly engine?: () => PdfEngine
  /** The open document was replaced (after a save or `reopenFromBytes`). */
  readonly onModelReplaced?: (next: PdfOpenedDocument, previous: PdfOpenedDocument) => void
}

export interface PdfEditSession {
  readonly store: PdfEditStore
  readonly services: PdfEditServices
  getModel(): PdfOpenedDocument
  subscribeModel(listener: () => void): () => void
  isLost(): boolean
  getSession(): MobileDocSession
  isSaving(): boolean
  hasPendingRedactions(): boolean
  isRedactedCopy(): boolean
  /** The mounted Workspace asks with the Save As sheet; without one a copy keeps annotations. */
  setAnnotationPrompt(prompt: PdfAnnotationPrompt | null): void
  /** The mounted Workspace asks with its sheet; without one a signed file is never written over. */
  setSignedWritePrompt(prompt: PdfSignedWritePrompt | null): void
  save(doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean>
  share(doc: ActiveDocState): Promise<void>
  exportPdf(doc: ActiveDocState, target: 'print' | 'share'): Promise<EditorPdfExportResult | null>
  writeRecovery(doc: ActiveDocState): Promise<void>
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

const VERIFY_FAILED = /save-verify-failed pages=([\d,]+)/
const MAX_REDACTION_REGIONS = 500
const MAX_FLOAT32 = 3.402823466e38
const STRUCTURAL_OPS = new Set<Op['op']>([
  'rotatePages',
  'deletePage',
  'setPageOrder',
  'insertBlankPage',
  // page margins change the page box (spec S11)
  'setPageMargin',
  'clearPageMargin',
])

function regionsValidForPageCount(regions: readonly RedactionInput[], pageCount: number): boolean {
  if (regions.length === 0 || regions.length > MAX_REDACTION_REGIONS) return false
  for (const region of regions) {
    if (
      !Number.isInteger(region.pageIndex) ||
      region.pageIndex < 0 ||
      region.pageIndex >= pageCount
    ) {
      return false
    }
    const r = region.rect
    if (!Array.isArray(r) || r.length !== 4 || !r.every(Number.isFinite)) return false
    if (r.some((n) => Math.abs(n) > MAX_FLOAT32)) return false
    if (r[0] === r[2] || r[1] === r[3]) return false
  }
  return true
}

function classifyRedactionError(err: unknown): Extract<PdfRedactionApplyResult, { ok: false }> {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()
  if (lower.includes('form field')) return { ok: false, reason: 'form-field', message }
  if (lower.includes('shared image')) return { ok: false, reason: 'shared-image', message }
  if (lower.includes('image form xobject')) return { ok: false, reason: 'form-xobject', message }
  if (
    err instanceof RangeError ||
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('allocation failed') ||
    lower.includes('pdf engine worker failed')
  ) {
    return { ok: false, reason: 'oom', message }
  }
  return { ok: false, reason: 'failed', message }
}

export function createPdfEditSession(options: PdfEditSessionOptions): PdfEditSession {
  const { host, unlockProbe } = options
  const engine = options.engine ?? getPdfEngine
  let model = options.model
  let docSession = options.session
  let extras: PdfRequestExtras = {}
  let saving: Promise<boolean> | null = null
  let applyingRedaction = false
  let modelLost = false
  let annotationPrompt: PdfAnnotationPrompt | null = null
  let signedWritePrompt: PdfSignedWritePrompt | null = null
  let signatureHandler: PdfSignatureHandler | null = null
  let pendingRedactions = 0
  let redactionCopySessionId: string | null = null
  const contextProviders = new Set<PdfOpContextProvider>()
  const modelListeners = new Set<() => void>()
  const gate = createRecoveryGate({ now: options.now })
  const notifyModelListeners = () => {
    for (const listener of [...modelListeners]) listener()
  }

  /** PC App.tsx `editOpContext` over the mobile state. */
  const opContext = (s: EditSnapshot): OpContext => {
    const fieldNames = new Set<string>(s.formFields.map((f) => f.input.name))
    const radioGroups = new Set<string>(
      s.formFields.filter((f) => f.input.kind === 'radio').map((f) => f.input.name),
    )
    for (const provide of contextProviders) {
      const part = provide()
      for (const name of part.fieldNames ?? []) fieldNames.add(name)
      for (const name of part.radioGroups ?? []) radioGroups.add(name)
    }
    return {
      readOnly: model.readOnlyReason !== null,
      pageCount: model.pages.length + s.blankPages.length,
      deleted: s.deleted,
      claimedImages: new Set(
        s.imageEdits.flatMap((e) =>
          e.input.kind === 'insertImage'
            ? []
            : [`${e.input.pageIndex}:${imageRectKey(e.input.oldRect)}`],
        ),
      ),
      fieldNames,
      radioGroups,
      savedAnnotsInUse: savedAnnotsInUse(s),
      pageGeom: (index) =>
        grownPageGeom(
          pdfPageGeom(model, index, s.rotations.get(index) ?? 0),
          growthOf(s.margins?.get(index)),
        ),
    }
  }

  const store = createPdfEditStore({ context: opContext, newId: newEditId })
  // pages added while editing have a geometry before the save writes them (spec S11 "note
  // pages"): every `pdfPageGeom` of this session's documents answers for them, live
  const blankGeometry = (index: number) => pendingPageGeometry(store.getSnapshot(), index)
  setPendingPageGeometry(model, blankGeometry)
  /** Open inputs a feature has not committed yet (a text box being typed in). */
  const drafts = new Set<PdfOpenDraft>()
  const openDraft = (): PdfOpenDraft | undefined => [...drafts].at(-1)
  /** The draft Redo opens again, and where in the history it closed. Undo and redo lead back to
      that place; a step made since has another redo in front of it, even once it is undone. */
  let closedDraft: {
    readonly over: EditSnapshot
    readonly nextRedo: EditSnapshot | undefined
    readonly reopen: () => boolean
  } | null = null
  const canReopen = () =>
    closedDraft !== null &&
    closedDraft.over === store.getSnapshot() &&
    closedDraft.nextRedo === store.nextRedo()
  const reopenDraft = (): boolean => {
    if (!closedDraft || !canReopen() || services.isSaving()) return false
    const { reopen } = closedDraft
    closedDraft = null
    return reopen()
  }
  // a restored recovery copy is unsaved until it is written somewhere; an open draft is unsaved too
  const unsaved = () => store.hasEdits() || model.fromRecovery || drafts.size > 0
  /** False when one was refused: it is still open, and leaving it out would lose what was typed */
  const flushDrafts = async (): Promise<boolean> => {
    for (const draft of [...drafts]) if (!(await draft.flush())) return false
    return true
  }
  store.subscribe(() => {
    gate.bump()
    host.markDirty(unsaved())
    host.contentChanged()
  })

  const t = (key: MobileStringKey, params?: Params) => host.translate(key, params)
  const toastError = (message: string) => host.showToast({ message, tone: 'error' })

  const replaceModel = (
    next: PdfOpenedDocument,
    replaceOptions?: { readonly previousAlreadyDestroyed?: boolean },
  ) => {
    const previous = model
    if (previous === next) return
    model = next
    setPendingPageGeometry(next, blankGeometry)
    notifyModelListeners()
    options.onModelReplaced?.(next, previous)
    if (!replaceOptions?.previousAlreadyDestroyed) {
      // after the Workspace re-rendered with the new document
      setTimeout(() => void previous.destroy().catch(() => {}), 0)
    }
  }

  const openFromBytes = (
    bytes: Uint8Array,
    session: MobileDocSession,
    isUntitled: boolean,
    previous: PdfOpenedDocument,
  ) =>
    openPdfModel({
      bytes,
      fileName: session.name,
      writable: session.writable,
      isUntitled,
      fromRecovery: false,
      // the same file again: the password that opened it, once
      askPassword: async ({ wrong }) => (wrong ? null : previous.password),
      unlockProbe,
    })

  /** What a save had to leave out, by page (null when nothing): the text and image edits, then
      the ink tools' changes (rewrites, text boxes, margins, moves: skipped and said, decision 0259).
      `shown` is the page order the save wrote: the person sees the pages by it from here on */
  const skippedNotice = (result: PdfSaveResult, shown: readonly number[]): string | null => {
    const pageNumber = (pageIndex: number) => shown.indexOf(pageIndex) + 1 || pageIndex + 1
    const pagesOf = (skipped: readonly { pageIndex: number }[]) =>
      [...new Set(skipped.map((s) => pageNumber(s.pageIndex)))].sort((a, b) => a - b).join(', ')
    const edits = [
      ...result.skippedTextEdits,
      ...result.skippedTextInserts,
      ...result.skippedImageEdits,
    ]
    const ink = [
      ...(result.skippedRewrites ?? []),
      ...(result.skippedFreeTexts ?? []),
      ...(result.skippedPageMargins ?? []),
      ...(result.skippedAnnotMoves ?? []),
    ]
    const parts: string[] = []
    if (edits.length > 0) parts.push(t('pdfEditSaveSkipped', { pages: pagesOf(edits) }))
    if (ink.length > 0) parts.push(t('pdfInkSaveSkipped', { pages: pagesOf(ink) }))
    return parts.length > 0 ? parts.join(' ') : null
  }

  const reportSaveError = (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    const verify = VERIFY_FAILED.exec(message)
    toastError(
      verify
        ? t('pdfEditSaveVerifyFailed', { pages: verify[1]!.split(',').join(', ') })
        : t('pdfEditSaveFailed'),
    )
  }

  /** Writes the bytes to the file (or a new one); the session they now live in, or null. */
  const writeBytes = async (
    doc: ActiveDocState,
    bytes: Uint8Array,
    saveAs: boolean,
  ): Promise<MobileDocSession | null> => {
    const client = host.client
    const bytesBase64 = bytesToBase64(bytes)
    if (saveAs) {
      let next: MobileDocSession
      try {
        next = await client.saveAsFileBytes({
          sessionId: doc.session.sessionId,
          suggestedName: pdfFileName(doc.session.name),
          format: 'pdf',
          bytesBase64,
        })
      } catch (err) {
        if (!(isMobileCommandError(err) && err.code === 'USER_CANCELLED')) {
          toastError(t('pdfEditSaveFailed'))
        }
        return null
      }
      await client.recoveryDiscard(doc.session.docKey).catch(() => {})
      docSession = next
      host.updateSession({ session: next, dirty: false, isUntitled: false })
      return next
    }
    try {
      await client.saveFileBytes(doc.session.sessionId, bytesBase64)
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'READ_ONLY_URI') {
        // the file cannot be written back: the same bytes go to a new file
        host.setNotice(t('readonlyShareNotice'))
        return writeBytes(doc, bytes, true)
      }
      toastError(t('pdfEditSaveFailed'))
      return null
    }
    await client.recoveryDiscard(doc.session.docKey).catch(() => {})
    host.markDirty(drafts.size > 0)
    return doc.session
  }

  /** Opens a lost document again. The host's own way first: it stops when the person has left the
      document meanwhile, and `openSession` would put it over what they went to. */
  const openAgain = (session: MobileDocSession): Promise<void> =>
    host.reopen ? host.reopen() : host.openSession(session)

  /**
   * The file holds new bytes this session cannot show: its model is the file before the write, and
   * a save made from it would undo what was just written. The session ends for good (as after a
   * redaction) and the file is opened again. Not awaited: the save this ends is still running.
   */
  const loseModel = (session: MobileDocSession) => {
    modelLost = true
    store.setLocked(true)
    store.reset()
    gate.invalidate()
    host.markDirty(false)
    notifyModelListeners()
    toastError(t('pdfEditReloadFailed'))
    setTimeout(() => void openAgain(session).catch(() => {}), 0)
  }

  /** The file now holds `bytes`: show what it holds, with no pending edits and a fresh undo
      history. False when it could not be opened again. */
  const reloadAfterWrite = async (
    bytes: Uint8Array,
    session: MobileDocSession,
    isUntitled: boolean,
  ): Promise<boolean> => {
    const previous = model
    try {
      replaceModel(await openFromBytes(bytes, session, isUntitled, previous))
    } catch {
      loseModel(session)
      return false
    }
    store.reset()
    gate.invalidate()
    host.markDirty(drafts.size > 0)
    return true
  }

  const saveOnce = async (doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean> => {
    docSession = doc.session
    const current = model
    const edits = store.getSnapshot()
    const hasEdits = store.hasEdits()
    let saveAs = forceSaveAs || current.isUntitled || !doc.session.writable || doc.session.ephemeral
    if (!saveAs && !hasEdits) {
      // nothing changed: the file is not written (spec 3.11)
      if (!current.fromRecovery) host.markDirty(drafts.size > 0)
      return true
    }
    if (!saveAs && hasIntactSignature(current.originalBytes)) {
      const choice = (await signedWritePrompt?.({ canCopy: true })) ?? null
      if (choice === null) return false
      if (choice === 'copy') saveAs = true
    }
    let annotations: PdfAnnotationChoice = 'keep'
    // PC: a protected document's copy keeps its annotations without asking
    if (forceSaveAs && !current.encrypted && annotationPrompt) {
      const picked = await annotationPrompt()
      if (picked === null) return false
      annotations = picked
    }
    assertAnnotationChoice({ inPlace: !saveAs, encrypted: current.encrypted, annotations })

    store.setLocked(true)
    try {
      let bytes: Uint8Array
      let skipped: string | null = null
      try {
        if (!hasEdits && annotations === 'keep') {
          // a clean copy is the source bytes (PC `copyOnly`)
          bytes = current.originalBytes
        } else {
          const request = buildSavePdfRequest(edits, current, extras)
          const result = await engine().saveBytes(
            current.originalBytes,
            annotations === 'keep' ? request : { ...request, annotations },
          )
          bytes = result.bytes
          skipped = skippedNotice(result, visiblePageList(edits, current.pages.length))
        }
      } catch (err) {
        reportSaveError(err)
        return false
      }
      const session = await writeBytes(doc, bytes, saveAs)
      if (!session) return false
      // one toast at a time: what the save left out says more than "saved", so it comes last;
      // a file that could not be opened again has said so, and "saved" would cover it
      if (await reloadAfterWrite(bytes, session, false)) host.showToast(skipped ?? t('savedNotice'))
      await host.refreshHome().catch(() => {})
      return true
    } finally {
      if (!modelLost) store.setLocked(false)
    }
  }

  const save = async (doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean> => {
    if (modelLost) return false
    const running = () => saving
    for (;;) {
      // one save at a time: a second one starts from what the first left
      for (let other = running(); other; other = running()) await other.catch(() => false)
      // what is still being typed belongs to this save; text the document refuses stops it, and
      // its message stays on screen (only awaited when a box is open, so a save without drafts
      // still marks itself as writing at once)
      if (drafts.size === 0) break
      if (!(await flushDrafts())) return false
      if (!running()) break
    }
    if (modelLost || applyingRedaction) return false
    const run = saveOnce(doc, forceSaveAs)
    saving = run
    try {
      return await run
    } finally {
      if (saving === run) saving = null
    }
  }

  const docState = (): ActiveDocState => ({
    session: docSession,
    dirty: store.hasEdits() || model.fromRecovery,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
    isUntitled: model.isUntitled,
  })

  const isRedactedCopy = () =>
    redactionCopySessionId !== null &&
    docSession.sessionId === redactionCopySessionId &&
    docSession.writable &&
    !docSession.ephemeral &&
    !model.isUntitled

  const applyRedactions = async (
    regions: readonly RedactionInput[],
    applyOptions?: PdfRedactionApplyOptions,
  ): Promise<PdfRedactionApplyResult> => {
    if (modelLost) return { ok: false, reason: 'reload-failed' }
    if (applyingRedaction) return { ok: false, reason: 'busy' }
    const signal = applyOptions?.signal
    if (signal?.aborted) return { ok: false, reason: 'cancelled' }
    if (unsaved()) return { ok: false, reason: 'save-first' }

    applyingRedaction = true
    let aborted = false
    let onAbort: (() => void) | null = null
    let storeLocked = false
    try {
      while (saving) await saving.catch(() => false)
      if (modelLost) return { ok: false, reason: 'reload-failed' }
      if (signal?.aborted) return { ok: false, reason: 'cancelled' }
      if (unsaved()) return { ok: false, reason: 'save-first' }

      const current = model
      if (!regionsValidForPageCount(regions, current.pages.length)) {
        return { ok: false, reason: 'invalid-regions' }
      }

      const eng = engine()
      onAbort = () => {
        aborted = true
        eng.dispose()
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      store.setLocked(true)
      storeLocked = true

      applyOptions?.onStage?.('checking')
      // Release cached text index before PDFium WASM allocates heap memory.
      current.searchIndex.clear()

      applyOptions?.onStage?.('applying')
      const request = buildRedactionSaveRequest(regions, current, extras)
      let bytes: Uint8Array
      try {
        const result = await eng.saveBytes(current.originalBytes, request)
        bytes = result.bytes
      } catch (err) {
        if (aborted || signal?.aborted) return { ok: false, reason: 'cancelled' }
        return classifyRedactionError(err)
      } finally {
        // Release the PDFium WASM worker before base64 IPC encoding to split memory peaks (Q3).
        eng.dispose()
      }

      if (aborted || signal?.aborted) return { ok: false, reason: 'cancelled' }

      // Past worker phase: stop button is hidden and saving cannot be cancelled mid-write.
      if (onAbort) {
        signal?.removeEventListener('abort', onAbort)
        onAbort = null
      }
      applyOptions?.onStage?.('saving')
      const previousDocKey = docSession.docKey
      const inPlace = isRedactedCopy()
      const bytesBase64 = bytesToBase64(bytes)
      let nextSession: MobileDocSession
      let savedAsNew = false

      const classifySaveAsError = (
        err: unknown,
      ): Extract<PdfRedactionApplyResult, { ok: false }> => {
        if (isMobileCommandError(err)) {
          if (err.code === 'USER_CANCELLED') return { ok: false, reason: 'cancelled' }
          if (err.messageKey === 'mobile.saveAs.sameAsOriginal') {
            return { ok: false, reason: 'same-target', message: err.message }
          }
        }
        return {
          ok: false,
          reason: 'failed',
          message: err instanceof Error ? err.message : String(err),
        }
      }

      if (inPlace) {
        try {
          await host.client.saveFileBytes(docSession.sessionId, bytesBase64)
          nextSession = docSession
        } catch (err) {
          if (isMobileCommandError(err) && err.code === 'READ_ONLY_URI') {
            try {
              nextSession = await host.client.saveAsFileBytes({
                sessionId: docSession.sessionId,
                suggestedName: redactedPdfFileName(docSession.name),
                format: 'pdf',
                bytesBase64,
                forbidSameTarget: true,
              })
              savedAsNew = true
              docSession = nextSession
              redactionCopySessionId = nextSession.sessionId
              host.updateSession({ session: nextSession, dirty: false, isUntitled: false })
            } catch (saveAsErr) {
              return classifySaveAsError(saveAsErr)
            }
          } else {
            return {
              ok: false,
              reason: 'failed',
              message: err instanceof Error ? err.message : String(err),
            }
          }
        }
      } else {
        try {
          nextSession = await host.client.saveAsFileBytes({
            sessionId: docSession.sessionId,
            suggestedName: redactedPdfFileName(docSession.name),
            format: 'pdf',
            bytesBase64,
            forbidSameTarget: true,
          })
          savedAsNew = true
          docSession = nextSession
          redactionCopySessionId = nextSession.sessionId
          host.updateSession({ session: nextSession, dirty: false, isUntitled: false })
        } catch (err) {
          return classifySaveAsError(err)
        }
      }

      // Discard recovery copy for the pre-redaction document so restoring never undoes redaction.
      await host.client.recoveryDiscard(previousDocKey).catch(() => {})
      if (nextSession.docKey !== previousDocKey) {
        await host.client.recoveryDiscard(nextSession.docKey).catch(() => {})
      }

      // Destroy previous PDF.js document before reopening so two instances do not overlap in memory.
      current.searchIndex.clear()
      await current.destroy().catch(() => {})
      try {
        const nextModel = await openFromBytes(bytes, nextSession, false, current)
        replaceModel(nextModel, { previousAlreadyDestroyed: true })
      } catch {
        // Previous model is already destroyed: lock this session permanently, notify viewer to
        // close, show error, and attempt reopening the saved redacted copy in a fresh instance.
        modelLost = true
        store.reset()
        gate.invalidate()
        pendingRedactions = 0
        host.markDirty(false)
        notifyModelListeners()
        toastError(t('pdfEditReloadFailed'))
        await host.refreshHome().catch(() => {})
        await openAgain(nextSession).catch(() => {})
        return { ok: false, reason: 'reload-failed' }
      }
      store.reset()
      gate.invalidate()
      pendingRedactions = 0
      host.markDirty(false)
      await host.refreshHome().catch(() => {})
      return { ok: true, savedAsNew, session: nextSession }
    } finally {
      applyingRedaction = false
      if (onAbort) signal?.removeEventListener('abort', onAbort)
      if (storeLocked && !modelLost) store.setLocked(false)
    }
  }

  const services: PdfEditServices = {
    dispatch: (ops, dispatchOptions) => {
      if (pendingRedactions > 0 && ops.some((op) => STRUCTURAL_OPS.has(op.op))) {
        const failures = ops
          .map((op, index) => ({ index, op }))
          .filter(({ op }) => STRUCTURAL_OPS.has(op.op))
          .map(({ index, op }) => ({
            index,
            op,
            error: 'structural page operations are blocked while redactions are pending',
          }))
        toastError(t('pdfRedactStructureBlocked'))
        return { ops: [], records: [], failures, touched: new Set() }
      }
      return store.dispatch(ops, dispatchOptions)
    },
    getEdits: () => store.getSnapshot(),
    undo: () => openDraft()?.undo() || store.undo(),
    redo: () => openDraft()?.redo() || reopenDraft() || store.redo(),
    takeBack: (coalesceKey) => store.takeBack(coalesceKey),
    historyMoves: () => store.historyMoves(),
    canUndo: () => drafts.size > 0 || store.canUndo(),
    canRedo: () => drafts.size > 0 || canReopen() || store.canRedo(),
    getModel: () => model,
    getSession: () => docSession,
    saveNow: () => save(docState(), false),
    async reopenFromBytes(bytes) {
      const previous = model
      let next: PdfOpenedDocument
      try {
        next = await openFromBytes(bytes, docSession, previous.isUntitled, previous)
      } catch (err) {
        loseModel(docSession)
        throw err
      }
      replaceModel(next)
      store.reset()
      gate.invalidate()
      host.markDirty(drafts.size > 0)
    },
    async writeFileBytes(bytes) {
      // a page import has no edits to save first, so this can be the first write over the file
      if (
        hasIntactSignature(model.originalBytes) &&
        (await signedWritePrompt?.({ canCopy: false })) !== 'overwrite'
      ) {
        return false
      }
      try {
        await host.client.saveFileBytes(docSession.sessionId, bytesToBase64(bytes))
      } catch {
        toastError(t('pdfEditSaveFailed'))
        return false
      }
      await host.client.recoveryDiscard(docSession.docKey).catch(() => {})
      return true
    },
    async requestSignature(target) {
      if (signatureHandler) {
        await signatureHandler(target)
        return
      }
      host.showToast(t('pdfEditSignatureUnavailable'))
    },
    registerSignatureHandler(handler) {
      signatureHandler = handler
      return () => {
        if (signatureHandler === handler) signatureHandler = null
      }
    },
    pickPdfFile: () => pickPdfFile(),
    engine: () => engine(),
    setRequestExtras(patch) {
      extras = { ...extras, ...patch }
    },
    registerOpContext(provider) {
      contextProviders.add(provider)
      return () => contextProviders.delete(provider)
    },
    registerDraft(draft) {
      drafts.add(draft)
      closedDraft = null
      host.markDirty(true)
      return () => {
        if (!drafts.delete(draft)) return
        host.markDirty(unsaved())
      }
    },
    keepClosedDraft(reopen) {
      closedDraft = { over: store.getSnapshot(), nextRedo: store.nextRedo(), reopen }
    },
    settleDrafts: () => (drafts.size > 0 ? flushDrafts() : null),
    draftChanged() {
      gate.bump()
      host.contentChanged()
    },
    isSaving: () => saving !== null || applyingRedaction,
    newId: newEditId,
    hasPendingEdits: () => unsaved(),
    isRedactedCopy,
    setPendingRedactions(count) {
      pendingRedactions = Math.max(0, Math.floor(count))
    },
    hasPendingRedactions: () => pendingRedactions > 0,
    applyRedactions,
    showToast: (input) => host.showToast(input),
    dismissToast: (id) => host.dismissToast?.(id),
    translate: (key, params) => host.translate(key, params),
  }

  return {
    store,
    services,
    getModel: () => model,
    subscribeModel(listener) {
      modelListeners.add(listener)
      return () => modelListeners.delete(listener)
    },
    isLost: () => modelLost,
    getSession: () => docSession,
    isSaving: () => saving !== null || applyingRedaction,
    hasPendingRedactions: () => pendingRedactions > 0,
    isRedactedCopy,
    setAnnotationPrompt(prompt) {
      annotationPrompt = prompt
    },
    setSignedWritePrompt(prompt) {
      signedWritePrompt = prompt
    },
    save,

    async share(doc) {
      if (modelLost) return
      if (drafts.size > 0 && !(await flushDrafts())) return
      docSession = doc.session
      const current = model
      if (!store.hasEdits()) {
        await sharePdfOriginal(host.client, doc.session, current).catch(() => {})
        return
      }
      try {
        // unsaved edits are shared as the document would be saved
        const bytes = await engine().applyEdits(
          current.originalBytes,
          buildSavePdfRequest(store.getSnapshot(), current, extras),
        )
        await host.client.shareFile({
          sessionId: doc.session.sessionId,
          suggestedName: doc.session.name,
          mode: 'edited',
          bytesBase64: bytesToBase64(bytes),
        })
      } catch {
        toastError(t('pdfEditShareFailed'))
      }
    },

    async exportPdf(doc, target) {
      if (modelLost) return null
      if (drafts.size > 0 && !(await flushDrafts())) return null
      docSession = doc.session
      const current = model
      // Encrypted PDFs never write decrypted plain copies to disk (spec 3.11).
      if (current.encrypted) {
        toastError(t('homePrintProtected'))
        return null
      }
      if (!store.hasEdits()) {
        if (target === 'print' && !doc.isUntitled) {
          return { kind: 'session-original', fileName: doc.session.name }
        }
        return { kind: 'bytes', bytes: current.originalBytes, fileName: doc.session.name }
      }
      const bytes = await engine().applyEdits(
        current.originalBytes,
        buildSavePdfRequest(store.getSnapshot(), current, extras),
      )
      return { kind: 'bytes', bytes, fileName: doc.session.name }
    },

    async writeRecovery(doc) {
      if (modelLost || applyingRedaction) return
      docSession = doc.session
      const current = model
      // an encrypted document never leaves a plain or protected copy behind (spec 3.11)
      if (current.encrypted || !(store.hasEdits() || drafts.size > 0)) return
      const flush = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      const due = () => gate.due({ busy: saving !== null, flush })
      if (!due()) return
      // a box still being typed in is in the copy as it would be added, and stays open
      let edits = store.getSnapshot()
      if (drafts.size > 0) {
        const typed: Op[] = []
        for (const draft of [...drafts]) typed.push(...(await draft.peek().catch(() => [])))
        if (model !== current || !due()) return
        edits = store.preview(typed)
      }
      if (!snapshotHasEdits(edits)) return
      await gate.run(async () => {
        const bytes = await engine().applyEdits(
          current.originalBytes,
          buildSavePdfRequest(edits, current, extras),
        )
        if (model !== current) return 'superseded'
        const outcome = await host.client.recoveryWrite({
          docKey: doc.session.docKey,
          format: 'pdf',
          title: doc.session.name,
          bytesBase64: bytesToBase64(bytes),
        })
        return outcome.ok === false ? 'failed' : 'written'
      })
    },
  }
}
