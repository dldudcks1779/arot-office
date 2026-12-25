/**
 * The PowerPoint kind (T5 reader + V8 speaker-notes editing): edits speaker notes and saves
 * back to .pptx with the PC engine; slide bodies remain read-only. The AI only reads the deck
 * (slide text and speaker notes, hidden runs as `{{label}}`, see pptxAiText.ts) and has no
 * tool that changes it. The engine, Konva, the PC slide drawing code, the AI text reader and
 * the Workspace are not imported here: they load with dynamic imports, so the app's first
 * chunk only gains this file and the opening placeholder.
 *
 * Opening order (like the HWP kind): `open()` only reads the bytes through the bridge (or takes
 * a recovery copy's bytes); the deck is opened inside the document after the session switch, and
 * the Workspace shows the refusal (toast, then back) when the engine does not take the file.
 */
import { lazy, Suspense, useEffect, type ComponentType } from 'react'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import { isMobileCommandError, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { EditorShell } from '../../../shell/EditorShell'
import type { EditorDocument, EditorHost, EditorKind, EditorWorkspaceProps } from '../../editorKind'
import type { PptxController } from './pptxDocument'
import { PptxOpening, PPTX_OPENING_DELAY_MS } from './PptxOpening'

export interface PptxKindOptions {
  /** Wait before a changed slide is saved as the reading position (default 1 s). */
  readonly positionDelayMs?: number
  /** Opening that takes longer than this shows the placeholder (default 300 ms). */
  readonly openingDelayMs?: number
  /** Pause after typing before a note draft is snapshotted into undo history (default 600 ms). */
  readonly undoDelayMs?: number
}

const BASE64_CHUNK = 0x8000

/** Encodes bytes to base64 in 32 KB chunks to avoid call-stack limits on large decks. */
export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK) {
    const slice = bytes.subarray(offset, offset + BASE64_CHUNK)
    parts.push(String.fromCharCode(...slice))
  }
  return btoa(parts.join(''))
}

export function createPptxEditorKind(options: PptxKindOptions = {}): EditorKind {
  return {
    id: 'pptx',
    formats: ['pptx'],
    openExtensions: ['pptx'],
    labelKey: 'readersPptxKindLabel',
    editable: true,
    hasAi: true,
    aiEditing: 'readOnly',
    recoveryFormat: (format) => format,
    async open({ session, client, recoveryBytesBase64, initialLocation }) {
      let base64: string | null =
        recoveryBytesBase64 ?? (await client.readFileBytes(session.sessionId)).bytesBase64
      return {
        noticeKey: null,
        start(host) {
          const taken = base64
          base64 = null
          return startPptxDocument(host, session, taken, options, initialLocation)
        },
        discard() {
          base64 = null
        },
      }
    },
  }
}

export const pptxEditorKind: EditorKind = createPptxEditorKind()

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function startPptxDocument(
  host: EditorHost,
  session: MobileDocSession,
  base64: string | null,
  options: PptxKindOptions,
  initialLocation?: DocumentJumpTarget,
): EditorDocument {
  const openingDelayMs = options.openingDelayMs ?? PPTX_OPENING_DELAY_MS
  const startedAt = now()
  let pending: string | null = base64
  let disposed = false
  let controller: PptxController | null = null
  /** the reader's code could not be loaded: the deck cannot be read */
  let unreadable = false
  let recoveryGen = 0
  const inFlight = new Set<Promise<unknown>>()

  const track = <T,>(work: Promise<T>): Promise<T> => {
    inFlight.add(work)
    const done = () => void inFlight.delete(work)
    work.then(done, done)
    return work
  }

  const controllerReady: Promise<PptxController | null> = import('./pptxDocument').then(
    (mod) => {
      const created = mod.createPptxController({
        client: host.client,
        docKey: session.docKey,
        // closed before the module arrived: open nothing
        base64: disposed ? null : pending,
        positionDelayMs: options.positionDelayMs,
        undoDelayMs: options.undoDelayMs,
        onNotesChanged: () => {
          if (disposed) return
          host.markDirty(true)
          host.contentChanged()
        },
      })
      pending = null
      controller = created
      if (disposed) {
        created.dispose()
      } else if (initialLocation?.kind === 'pptx') {
        const jump = initialLocation
        void created.waitReady().then((status) => {
          if (disposed || status !== 'ready' || created.slideCount() === 0) return
          const slideIdx = Math.max(0, Math.min(created.slideCount() - 1, jump.slideIndex))
          created.goTo(slideIdx)
          if (jump.inNotes) created.setNotesOpen(true)
        })
      }
      return created
    },
    () => {
      // the reader's code could not be loaded (e.g. a missing chunk): the Workspace says so
      pending = null
      unreadable = true
      return null
    },
  )

  const reportSaveError = (err: unknown): void => {
    const key =
      isMobileCommandError(err) && err.code === 'FILE_TOO_LARGE'
        ? 'readersPptxSaveTooLarge'
        : 'readersPptxSaveFailed'
    host.showToast({ message: host.translate(key), tone: 'error' })
  }

  const saveDocument = async (doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean> => {
    const ready = await controllerReady
    if (!ready || disposed) return false
    const status = await ready.waitReady()
    if (status !== 'ready' || ready.slideCount() === 0 || disposed) return false

    await ready.flushActiveDraft()
    const savedRev = ready.editRevision()
    let bytesBase64: string
    try {
      bytesBase64 = bytesToBase64(await ready.saveBytes({ flushDraft: false }))
    } catch (err) {
      reportSaveError(err)
      return false
    }

    const { session: activeSession } = doc
    if (forceSaveAs || !activeSession.writable || activeSession.ephemeral) {
      try {
        const nextSession = await host.client.saveAsFileBytes({
          sessionId: activeSession.sessionId,
          suggestedName: activeSession.name,
          format: 'pptx',
          bytesBase64,
        })
        const stillDirty = ready.editRevision() !== savedRev
        if (stillDirty) host.contentChanged()
        host.updateSession({ session: nextSession, dirty: stillDirty, isUntitled: false })
        host.showToast(host.translate('savedNotice'))
        await host.refreshHome()
        return true
      } catch (err) {
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return false
        reportSaveError(err)
        return false
      }
    }

    try {
      await host.client.saveFileBytes(activeSession.sessionId, bytesBase64)
      const stillDirty = ready.editRevision() !== savedRev
      host.markDirty(stillDirty)
      if (stillDirty) host.contentChanged()
      host.showToast(host.translate('savedNotice'))
      await host.refreshHome()
      return true
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'READ_ONLY_URI') {
        host.setNotice(host.translate('readonlyShareNotice'))
        return saveDocument(doc, true)
      }
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return false
      reportSaveError(err)
      return false
    }
  }

  /** Shown when the reading screen's code could not be loaded: the deck cannot be opened. */
  function LoadFailed({ frame }: EditorWorkspaceProps) {
    useEffect(() => {
      host.showToast(host.translate('readersErrPptxOpen'))
      frame.onBack()
      // once per mount
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return null
  }

  // One lazy component per document: once loaded, a Workspace that mounts again renders at once.
  const LoadedWorkspace = lazy(
    async (): Promise<{ default: ComponentType<EditorWorkspaceProps> }> => {
      const [ready, mod] = await Promise.all([
        controllerReady,
        import('./PptxWorkspace').catch(() => null),
      ])
      if (!ready || !mod) return { default: LoadFailed }
      const Bound: ComponentType<EditorWorkspaceProps> = (props) => (
        <mod.PptxWorkspace
          {...props}
          controller={ready}
          host={host}
          openingDelayMs={openingDelayMs}
        />
      )
      return { default: Bound }
    },
  )

  function PptxWorkspaceHost(props: EditorWorkspaceProps) {
    return (
      <Suspense
        fallback={
          <EditorShell
            {...props.frame}
            canEdit={false}
            quickActions={[]}
            showDefaultEditToolbar={false}
            onFitToWidth={() => {}}
          >
            <PptxOpening lang={props.lang} since={startedAt} delayMs={openingDelayMs} />
          </EditorShell>
        }
      >
        <LoadedWorkspace {...props} />
      </Suspense>
    )
  }

  return {
    editable: true,
    // hidden only for a deck that cannot be read
    keepsAiChat: true,
    get aiAvailable() {
      return !unreadable && controller?.status() !== 'failed'
    },
    save(doc, forceSaveAs) {
      return track(saveDocument(doc, forceSaveAs))
    },
    writeRecovery(doc) {
      const gen = recoveryGen
      return track(
        (async () => {
          const ready = await controllerReady
          if (!ready || disposed || gen !== recoveryGen) return
          const status = await ready.waitReady()
          if (status !== 'ready' || ready.slideCount() === 0 || disposed || gen !== recoveryGen) {
            return
          }
          const bytes = await ready.saveBytes({ flushDraft: false })
          if (disposed || gen !== recoveryGen) return
          await host.client.recoveryWrite({
            docKey: doc.session.docKey,
            format: 'pptx',
            title: doc.session.name,
            bytesBase64: bytesToBase64(bytes),
          })
        })(),
      )
    },
    async changesKnown() {
      const ready = await controllerReady
      if (!ready || disposed) return
      await ready.flushActiveDraft()
    },
    dropRecovery() {
      recoveryGen += 1
    },
    async settled() {
      await Promise.allSettled([...inFlight])
    },
    async share(doc) {
      try {
        if (!doc.dirty) {
          await host.client.shareFile({
            sessionId: doc.session.sessionId,
            suggestedName: doc.session.name,
            mode: 'original',
          })
          return
        }
        const ready = await controllerReady
        if (!ready || disposed) return
        const status = await ready.waitReady()
        if (status !== 'ready' || disposed) return
        const bytes = await ready.saveBytes({ flushDraft: true })
        await host.client.shareFile({
          sessionId: doc.session.sessionId,
          suggestedName: doc.session.name,
          mode: 'edited',
          bytesBase64: bytesToBase64(bytes),
        })
      } catch (err) {
        // A cancelled share sheet is not an error; any other failure leaves the reader as it is
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
        console.warn('pptx share failed', err)
      }
    },
    async createAiRun(ctx) {
      // Reads the whole deck, redacted, before anything is sent: a hidden mark that cannot be
      // pinned down throws here (the AI panel shows it as a connection error) and nothing goes out.
      const ready = await controllerReady
      if (!ready || disposed) throw new Error('the presentation is not open')
      if ((await ready.waitReady()) !== 'ready' || disposed) {
        throw new Error('the presentation could not be read')
      }
      const [{ createPptxAiReader, readPptxForAi }, { createReadOnlyDocSkill }] = await Promise.all(
        [import('./pptxAiText'), import('../../../ai/readOnlyDocSkill')],
      )
      if (disposed) throw new Error('the presentation is not open')
      const deck = readPptxForAi({
        slideCount: ready.slideCount(),
        current: ready.current(),
        isHidden: (index) => ready.isHidden(index),
        partXml: (index) => ready.partXml(index),
        notesDraft: (index) => ready.notesDraft(index),
        marksAtOpen: (index) => ready.marksAtOpen(index),
      })
      const skill = createReadOnlyDocSkill(createPptxAiReader(deck), {
        id: 'pptx-read-only',
        lang: () => ctx.getLang(),
      })
      return { skill }
    },
    async exportPdf(doc) {
      const ready = await controllerReady
      if (!ready) return null
      const { exportPptxToPdf } = await import('./pptxPdfExport')
      const bytes = await exportPptxToPdf(ready, doc.session.name)
      return { kind: 'bytes', bytes, fileName: doc.session.name }
    },
    Workspace: PptxWorkspaceHost,
    dispose() {
      if (disposed) return
      disposed = true
      recoveryGen += 1
      pending = null
      controller?.dispose()
    },
  }
}
