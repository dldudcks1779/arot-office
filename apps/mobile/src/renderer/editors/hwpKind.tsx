import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { PRODUCT_NAME } from '@genoffice/i18n'
import {
  createMobileHwpApi,
  type MobileHwpEditorPort,
  type MobileHwpSaveOutcome,
} from '@genoffice/mobile-bridge/hwp'
import {
  isMobileCommandError,
  type MobileClient,
  type MobileDocFormat,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import { wrapSkillWithViewEditGate } from '@genoffice/mobile-bridge/view-edit-gate'
import type { DocumentProfile, Place } from '@genoffice/doc-rules'
import { documentFontChoices, fontChoiceStrings } from '../assets/fonts/fontChoices'
import { DocCheckSheet } from '../components/DocCheckSheet'
import { HwpPageThumbSheet, type HwpPagePreviewData } from '../components/HwpPageThumbSheet'
import { HomePageGridIcon } from '../components/icons/home'
import { MemoSheet } from '../components/MemoSheet'
import { IconFlowView, IconPageView, IconTable } from '../components/MobileIcons'
import { PageNumberSheet } from '../components/PageNumberSheet'
import { Sheet } from '../components/Sheet'
import { Button, Icon, iconPx, PageIndicator } from '../ds'
import { FontChoices } from '../ds/FontChoices'
import { translateMobile } from '../i18n'
import { translateHwpTable } from '../i18n/hwpTable'
import type { MobileStringKey } from '../i18n/strings'
import { useEditorCovered } from '../shell/EditorLayer'
import { rememberedLayout, rememberLayout } from '../shell/layoutMemory'
import { systemFontScale, useViewportLayout } from '../shell/useViewportLayout'
import { pickHwpStudioMatch } from './hwpSearchJump'
import {
  EditorShell,
  type EditorFormatGroup,
  type EditorQuickActionItem,
} from '../shell/EditorShell'
import type { HwpSelection } from '../../../../hwp/src/renderer/ai/hwp-skill'
import type {
  AgentPlace,
  AgentSelectionResult,
} from '../../../../hwp/studio-plugin/agent-plugin.mjs'
import type {
  EditorAiUndo,
  EditorDocument,
  EditorHost,
  EditorKind,
  EditorWorkspaceProps,
} from './editorKind'
import type { FlowFormatAction, FlowMemo, HwpFontSelection } from './flowEditing'
import { createFlowSyncedPort } from './flowSyncedPort'
import { HwpCellSplitSheet } from './HwpCellSplitSheet'
import { HwpFlowView, type HwpFlowViewHandle } from './HwpFlowView'
import { HwpMobileEditor, type HwpMobileEditorHandle, type HwpQuickAction } from './HwpMobileEditor'
import { HwpTableSheet } from './HwpTableSheet'
import { needsHwpPassword, openedWithPassword, unlockHwpWithPrompt } from './hwpPassword'
import { isPluginRead } from './hwpPluginReads'
import {
  hwpTableReasonKey,
  type MobileTableActionRequest,
  type MobileTableState,
  type SplitCellsParams,
} from './hwpTableModel'
import type { StudioPlace } from './hwpStudioView'
import type { ClosedInput } from './inputGate'
import {
  applyPageNumber,
  readPageNumber,
  type PageNumberDocument,
  type PageNumberSetting,
} from './pageNumbers'
import { pickImageFile, readPicture } from './pickPicture'
import { openFlowDocument, releaseRhwpEngine } from './rhwpEngine'

/** The engine calls a whole-document change uses. */
type WholeDocument = PageNumberDocument & {
  exportHwp(): Uint8Array
  exportHwpx(): Uint8Array
  free(): void
}

/** Text scale of the HWP flow view (document sizes are in pt). */
const FLOW_ZOOM_DEFAULT = 1.2
const FLOW_ZOOM_MIN = 0.8
const FLOW_ZOOM_MAX = 2.4
const FLOW_ZOOM_STEP = 0.15

/** The flow view's text scale, as before one value for the whole app: the next document keeps it. */
let lastFlowZoom: number | null = null

/** Until the user picks a size, the text is as large as the system's font size asks for. */
function firstFlowZoom(): number {
  const zoom = FLOW_ZOOM_DEFAULT * systemFontScale()
  return +Math.min(FLOW_ZOOM_MAX, Math.max(FLOW_ZOOM_MIN, zoom)).toFixed(2)
}

/**
 * A failed save check, as before one flag for the whole app: it stays set until a
 * save succeeds, also when another document is opened in between.
 */
let hwpVerifyFailed = false
function setHwpVerifyFailed(next: boolean): void {
  hwpVerifyFailed = next
}

/** Values of one open document that outlive its Workspace. */
interface HwpKeptState {
  /** What the page editor was mounted with, or the next one will be: other bytes load it anew. */
  readonly hwpBytes: Uint8Array | null
  /** The latest bytes of the document that were made. */
  readonly flowBytes: Uint8Array | null
  // HWP reading layout: reflowed "flow" view or the page editor (design system 5.3).
  readonly hwpLayout: 'page' | 'flow'
  // Mount rhwp-studio lazily so reading in flow view does not spin up a second 28 MB WASM engine.
  readonly studioMounted: boolean
  /** The page editor's frame was lost; the document can only be opened again. */
  readonly lost: boolean
  readonly flowAiBusy: boolean
  readonly lostRecovery: 'saving' | 'failed' | null
  readonly flowZoom: number
}

function createKeptState<T extends object>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: (): T => value,
    set(patch: Partial<T>): void {
      value = { ...value, ...patch }
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const hwpEditorKind: EditorKind = {
  id: 'hwp',
  formats: ['hwp', 'hwpx'],
  openExtensions: ['hwp', 'hwpx'],
  createFormats: ['hwp', 'hwpx'],
  editable: true,
  hasAi: true,
  aiEditing: 'text',
  recoveryFormat: (format: MobileDocFormat) => format,
  async open({ session, client, isUntitled, recoveryBytesBase64, initialLocation }) {
    const hwpApi = createMobileHwpApi(client)
    const read = recoveryBytesBase64
      ? {
          bytes: Uint8Array.from(atob(recoveryBytesBase64), (c) => c.charCodeAt(0)),
          trackingDropped: false,
          encrypted: false,
          distribution: false,
        }
      : isUntitled
        ? {
            bytes: new Uint8Array(),
            trackingDropped: false,
            encrypted: false,
            distribution: false,
          }
        : await hwpApi.readDocument(session)
    // A document with an open password is shown once the right password opens it.
    const opened = needsHwpPassword(read)
      ? await unlockHwpWithPrompt({ session, client, hwpApi })
      : read
    return {
      encrypted: opened.encrypted,
      distribution: opened.distribution,
      trackingDropped: opened.trackingDropped,
      noticeKey: opened.trackingDropped ? 'hwpTrackingDroppedNotice' : null,
      start: (host) => startHwpDocument(host, session, opened.bytes, opened, initialLocation),
    }
  },
}

/** Id of the table-delete undo toast, so leaving edit mode takes down only that toast. */
const TABLE_DELETE_UNDO_TOAST = 'hwp-table-delete-undo'

function startHwpDocument(
  host: EditorHost,
  openedSession: MobileDocSession,
  openedBytes: Uint8Array,
  protection: { readonly encrypted: boolean; readonly distribution: boolean },
  initialLocation?: DocumentJumpTarget,
): EditorDocument {
  // asked now: a save gives the document another session
  const passwordOpened = openedWithPassword(openedSession.sessionId)
  let pendingSearchJump = initialLocation?.kind === 'hwp' ? initialLocation : null
  const tNow = host.translate
  let tableDeleteUndoToken = 0
  let activeTableDeleteUndoToken: number | null = null
  const showToast: EditorHost['showToast'] = (input) => {
    activeTableDeleteUndoToken = null
    host.showToast(input)
  }
  const dismissTableDeleteUndo = () => {
    if (activeTableDeleteUndoToken === null) return
    activeTableDeleteUndoToken = null
    host.dismissToast?.(TABLE_DELETE_UNDO_TOAST)
  }
  const setNoticeBanner = host.setNotice
  const refreshHomeData = host.refreshHome

  /** The page editor's frame was lost. This never goes back. */
  let lost = false
  let disposed = false
  const lostError = () => new Error('the page editor was lost')
  const stillHere = () => {
    if (lost) throw lostError()
  }
  const refuseLost = (): boolean => {
    if (lost) showToast({ message: tNow('hwpLostNotice'), tone: 'error' })
    return lost
  }

  /** Recovery copies begun in an earlier round are not written any more. */
  let copyRound = 0
  /** Counts the times the recovery copy was thrown away. */
  let copiesDropped = 0
  const written = <T,>(result: T): T => {
    // a copy that was begun before a save is not newer than the file
    copyRound += 1
    return result
  }
  /** The last gate of what leaves this document; a write that has begun goes on to its end. */
  const gatedClient: MobileClient = {
    ...host.client,
    saveFileBytes: async (...args) => {
      stillHere()
      return written(await host.client.saveFileBytes(...args))
    },
    saveAsFileBytes: async (...args) => {
      stillHere()
      return written(await host.client.saveAsFileBytes(...args))
    },
    shareFile: async (...args) => {
      stillHere()
      return host.client.shareFile(...args)
    },
  }
  const hwpApi = createMobileHwpApi(gatedClient)
  /** Saves and recovery copies under way. */
  const running = new Set<Promise<unknown>>()
  const tracked = <T,>(work: Promise<T>): Promise<T> => {
    running.add(work)
    const done = () => void running.delete(work)
    work.then(done, done)
    return work
  }

  // The session of this document as App's active document has it; this object
  // lives only while the document is the active one.
  let currentSession = openedSession
  const activeDocRef = {
    get current(): { readonly session: MobileDocSession } | null {
      return { session: currentSession }
    },
  }
  const updateSessionMetadata = (meta: {
    session: MobileDocSession
    dirty: boolean
    isUntitled: boolean
  }) => {
    currentSession = meta.session
    host.updateSession(meta)
  }

  const initialLayout: 'page' | 'flow' =
    rememberedLayout(window.localStorage, openedSession.docKey) ?? 'page'

  const kept = createKeptState<HwpKeptState>({
    hwpBytes: openedBytes,
    flowBytes: openedBytes,
    // Page view is the default on both phones and tablets; per-document user choices
    // (switching to reading view) are remembered via layoutMemory.
    hwpLayout: initialLayout,
    // Mount studio immediately for page view or blank untitled documents; defer in flow view.
    studioMounted: initialLayout === 'page' || openedBytes.byteLength === 0,
    lost: false,
    flowAiBusy: false,
    lostRecovery: null,
    flowZoom: lastFlowZoom ?? firstFlowZoom(),
  })
  const setFlowZoom = (next: (zoom: number) => number) => {
    const flowZoom = next(kept.get().flowZoom)
    lastFlowZoom = flowZoom
    kept.set({ flowZoom })
  }

  const hwpEditorRef: { current: HwpMobileEditorHandle | null } = { current: null }
  const flowRef: { current: HwpFlowViewHandle | null } = { current: null }
  const studioEditedRef = { current: false }
  let studioReady = false
  /** An AI run has asked the page editor for a change. */
  let aiTouched = false
  let aiOperation = false
  /** Counts the hidden page editors that were lost. */
  let studioDrops = 0
  let studioWaiters: Array<{
    resolve: (ed: HwpMobileEditorHandle) => void
    reject: (err: Error) => void
  }> = []
  const resolveStudioWaiters = (ed: HwpMobileEditorHandle) => {
    const list = studioWaiters
    studioWaiters = []
    for (const waiter of list) waiter.resolve(ed)
  }
  const rejectStudioWaiters = (err: Error) => {
    const list = studioWaiters
    studioWaiters = []
    for (const waiter of list) waiter.reject(err)
  }
  const hwpLayoutRef = {
    get current(): 'page' | 'flow' {
      return kept.get().hwpLayout
    },
  }
  const suppressStudioDirtyRef = { current: false }
  const flowRefreshTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null }

  /** The bytes last made by the flow view: they are in it already. */
  let flowTaken: Uint8Array | null = null

  /** Snapshots flow edits into kept bytes so later studio mounts or flow-only saves see them. */
  const snapshotCurrentBytes = (format: 'hwp' | 'hwpx'): Uint8Array => {
    const flow = flowRef.current
    if (flow?.hasPendingEdits()) {
      const exported = flow.takeBytes(format)
      if (exported) {
        flowTaken = exported
        kept.set({ hwpBytes: exported, flowBytes: exported })
        return exported
      }
    }
    return kept.get().hwpBytes ?? new Uint8Array()
  }

  /** The page editor that holds the document is gone: the bytes kept here are older than it. */
  const pageEditorLost = () =>
    kept.get().studioMounted &&
    !hwpEditorRef.current &&
    (kept.get().hwpLayout === 'page' || studioEditedRef.current)

  /** Lightweight port backed by flow/kept bytes when rhwp-studio has not been mounted yet. */
  const flowOnlyPort = (flags: {
    readonly encrypted: boolean
    readonly distribution: boolean
  }): MobileHwpEditorPort => ({
    async isPasswordProtected() {
      return flags.encrypted || flags.distribution
    },
    async exportHwp() {
      return snapshotCurrentBytes('hwp')
    },
    async exportHwpx() {
      return snapshotCurrentBytes('hwpx')
    },
    async exportHwpVerify() {
      throw new Error('HWP verification requires the page editor.')
    },
    async measureTabs() {
      return []
    },
    async getPlainText() {
      return ''
    },
    async replaceText() {
      return false
    },
    async notifySaved() {},
  })

  /** Mounts rhwp-studio on demand (e.g. for .hwp verify save, DocCheck, or AI from flow view). */
  const ensureStudioMounted = (): Promise<HwpMobileEditorHandle> => {
    if (lost) return Promise.reject(lostError())
    if (studioReady && hwpEditorRef.current) {
      return Promise.resolve(hwpEditorRef.current)
    }
    const doc = activeDocRef.current
    if (doc && flowRef.current?.hasPendingEdits()) {
      snapshotCurrentBytes(doc.session.format === 'hwpx' ? 'hwpx' : 'hwp')
    }
    if (!kept.get().studioMounted) {
      kept.set({ studioMounted: true })
    }
    return new Promise<HwpMobileEditorHandle>((resolve, reject) => {
      studioWaiters.push({ resolve, reject })
    })
  }

  /**
   * The page editor loads other bytes of the document: what it has until then is not the latest.
   * Waited for in a loop, right where it is needed: another call may have the next one under way.
   */
  let loadingStudio: Promise<void> | null = null

  const loadIntoStudio = (studio: HwpMobileEditorHandle, bytes: Uint8Array): Promise<void> => {
    suppressStudioDirtyRef.current = true
    const load = studio.loadBytes(bytes).finally(() => {
      if (loadingStudio !== load) return
      loadingStudio = null
      suppressStudioDirtyRef.current = false
    })
    loadingStudio = load
    return load
  }

  /**
   * Hands edits made in the flow view to the page editor (the one save/share/AI read). Done only
   * when the page editor has them, also those another call is handing over.
   */
  const flushFlowToStudio = async () => {
    while (loadingStudio) await loadingStudio.catch(() => {})
    const flow = flowRef.current
    const studio = hwpEditorRef.current
    const doc = activeDocRef.current
    if (!flow || !studio || !doc || !flow.hasPendingEdits()) return
    const bytes = flow.takeBytes(doc.session.format === 'hwpx' ? 'hwpx' : 'hwp')
    if (!bytes) return
    flowTaken = bytes
    kept.set({ flowBytes: bytes })
    try {
      await loadIntoStudio(studio, bytes)
      // what it had of its own is gone
      studioEditedRef.current = false
    } catch (err) {
      flow.keepPending()
      throw err
    }
  }

  /** The page editor's port, after any pending flow edits have been handed over. */
  const hwpPort = createFlowSyncedPort(() => hwpEditorRef.current?.getSavePort(), flushFlowToStudio)

  /**
   * Rebuilds the flow view from the page editor after it changed the document. Bytes that arrive
   * after the document was changed, opened for editing or shown otherwise are not the latest any
   * more and are dropped; the page editor has the changes and is asked again.
   */
  const refreshFlowFromStudio = async (closed?: ClosedInput | null): Promise<boolean> => {
    const doc = activeDocRef.current
    const port = hwpEditorRef.current?.getSavePort()
    if (!doc || !port || (doc.session.format !== 'hwp' && doc.session.format !== 'hwpx')) {
      return false
    }
    const asked = { changes, editStarts, layout: hwpLayoutRef.current }
    const superseded = () =>
      changingWhole !== null || (aiOperation && closed === undefined) || asked.changes !== changes
    let input = closed ?? null
    let built = false
    try {
      const bytes = doc.session.format === 'hwpx' ? await port.exportHwpx() : await port.exportHwp()
      // another holder has the view closed and will fill it
      if (superseded()) return false
      if (!input && flowRef.current) {
        // what is being composed there is taken for a change
        input = await flowRef.current.closeInput()
        if (!input) return false
      }
      if (
        disposed ||
        lost ||
        superseded() ||
        (input && !input.held()) ||
        (closed === undefined && asked.editStarts !== editStarts) ||
        // typed in the flow view before they were asked for
        flowRef.current?.hasPendingEdits() ||
        asked.layout !== hwpLayoutRef.current
      ) {
        return false
      }
      studioEditedRef.current = false
      // the flow view is built anew and opens when it is there
      input?.releaseOnLoad()
      kept.set({ flowBytes: bytes })
      built = true
    } catch {
      // Keep the last flow; the page view still shows the edits.
    } finally {
      if (!built) input?.release()
    }
    return built
  }

  /** Counts the layouts asked for: a later one ends what an earlier one still waits for. */
  let layoutAsked = 0
  /** The input of the view that is being left. */
  let leavingInput: ClosedInput | null = null
  /** A change to the whole document is under way. */
  let changingWhole: Promise<void> | null = null

  /**
   * Leaves a view with its input closed from before its bytes are made until `swap`, which does
   * not wait: nothing comes in that is not in them. The input is open again whenever the view
   * stays.
   */
  const leaveView = async (
    view: { closeInput(): Promise<ClosedInput | null> },
    makeBytes: () => Promise<() => void>,
  ): Promise<boolean> => {
    const asked = layoutAsked
    const input = await view.closeInput()
    if (!input) return false
    if (disposed || lost || asked !== layoutAsked) {
      input.release()
      return false
    }
    leavingInput = input
    let left = false
    try {
      // what was typed up to then is known
      await hwpEditorRef.current?.settleDirty()
      const at = changes
      const swap = await makeBytes()
      await hwpEditorRef.current?.settleDirty()
      // changed all the same (by the AI): the view stays
      if (!disposed && !lost && asked === layoutAsked && input.held() && at === changes) {
        swap()
        left = true
      }
    } catch {
      // no bytes: the view stays
    } finally {
      if (!left) input.release()
      if (leavingInput === input) leavingInput = null
    }
    return left
  }

  const leavePageEditor = async (hwpx: boolean): Promise<boolean> => {
    const studio = hwpEditorRef.current
    if (!studio) return false
    return leaveView(studio, async () => {
      let bytes = kept.get().flowBytes
      if (studioEditedRef.current || (bytes?.byteLength ?? 0) === 0) {
        const port = studio.getSavePort()
        bytes = hwpx ? await port.exportHwpx() : await port.exportHwp()
      }
      return () => {
        studioEditedRef.current = false
        // Release the page studio iframe so only one WASM stays alive.
        studioReady = false
        kept.set({ hwpBytes: bytes, flowBytes: bytes, hwpLayout: 'flow', studioMounted: false })
      }
    })
  }

  const leaveFlowView = async (hwpx: boolean): Promise<boolean> => {
    const show = () => kept.set({ hwpLayout: 'page', studioMounted: true })
    const flow = flowRef.current
    if (!flow) {
      show()
      return true
    }
    return leaveView(flow, async () => {
      if (studioReady && hwpEditorRef.current) await flushFlowToStudio()
      else snapshotCurrentBytes(hwpx ? 'hwpx' : 'hwp')
      return show
    })
  }

  const switchHwpLayout = async (next: 'page' | 'flow') => {
    if (refuseLost() || aiOperation) return
    const doc = activeDocRef.current
    layoutAsked += 1
    leavingInput?.release()
    leavingInput = null
    if (changingWhole) {
      const asked = layoutAsked
      while (changingWhole) await changingWhole.catch(() => {})
      if (disposed || asked !== layoutAsked || refuseLost()) return
    }
    if (!doc || next === hwpLayoutRef.current) return
    const hwpx = doc.session.format === 'hwpx'
    const left = next === 'page' ? await leaveFlowView(hwpx) : await leavePageEditor(hwpx)
    if (left) rememberLayout(window.localStorage, doc.session.docKey, next)
  }

  /** Counts the changes of the document, wherever they were made. */
  let changes = 0
  /** Counts the times editing began. */
  let editStarts = 0
  /** [Back] or [Done] waits for the page editor's answer. */
  let leaving = false
  const noteChange = () => {
    changes += 1
    dismissTableDeleteUndo()
    host.markDirty(true)
  }

  // HWP / HWPX save pipeline
  const saveDocumentInternal = async (
    doc: Parameters<NonNullable<EditorDocument['save']>>[0],
    forceSaveAs = false,
    again = false,
  ): Promise<boolean> => {
    const { session } = doc
    if (refuseLost()) return false
    if (pageEditorLost()) {
      setNoticeBanner(tNow('saveStateFailed'))
      return false
    }
    const flags = { encrypted: doc.encrypted, distribution: doc.distribution }
    const targetFormat: 'hwp' | 'hwpx' =
      forceSaveAs && hwpVerifyFailed ? 'hwpx' : session.format === 'hwpx' ? 'hwpx' : 'hwp'
    let port: MobileHwpEditorPort
    if (studioReady && hwpEditorRef.current) {
      port = hwpPort
    } else if (targetFormat === 'hwpx') {
      port = flowOnlyPort(flags)
    } else {
      try {
        await ensureStudioMounted()
      } catch {
        return false
      }
      port = hwpPort
    }
    const suggestedName =
      targetFormat === 'hwpx' && session.name.toLowerCase().endsWith('.hwp')
        ? `${session.name.slice(0, -4)}.hwpx`
        : session.name
    // A change after this is taken for one that is not in the file, however late the save ends.
    // The bytes are made later, so what came in between is in the file and still called unsaved;
    // never the other way round.
    let saved: number | null = changes
    const beginSave = async () => {
      try {
        if (port === hwpPort) await hwpEditorRef.current?.beginSave()
        saved = changes
      } catch {
        // It keeps counting from before: the file is written, but not taken for all there is.
        saved = null
      }
    }
    const savePort: MobileHwpEditorPort = {
      ...port,
      exportHwp: () => beginSave().then(() => port.exportHwp()),
      exportHwpx: () => beginSave().then(() => port.exportHwpx()),
    }
    const drops = studioDrops
    /** Its hidden page editor was lost before the file was written: the flow view has it all. */
    const dropped = () => !again && !lost && !disposed && studioDrops !== drops
    let outcome: MobileHwpSaveOutcome
    try {
      outcome =
        forceSaveAs || !session.writable || session.ephemeral
          ? await hwpApi.saveAsDocument(session, suggestedName, targetFormat, savePort, flags)
          : await hwpApi.saveDocument(session, savePort, flags)
    } catch (err) {
      if (lost) return false
      if (dropped()) return saveDocumentInternal(doc, forceSaveAs, true)
      throw err
    }
    // the page editor was lost before the file was written
    if (lost && outcome.kind !== 'saved') return false
    // closed meanwhile: it says nothing and asks nothing more
    if (disposed && outcome.kind !== 'saved') return false
    if (
      outcome.kind !== 'saved' &&
      (outcome.reason === 'unanswered' || outcome.reason === 'verify') &&
      dropped()
    ) {
      return saveDocumentInternal(doc, forceSaveAs, true)
    }

    if (outcome.kind === 'saved') {
      setHwpVerifyFailed(false)
      if (outcome.session) {
        updateSessionMetadata({
          session: outcome.session,
          dirty: changes !== saved,
          isUntitled: false,
        })
      } else {
        host.markDirty(changes !== saved)
      }
      showToast(tNow('savedNotice'))
      await refreshHomeData()
      return true
    }

    if (outcome.reason === 'protected') {
      setNoticeBanner(tNow('hwpProtectedSaveError'))
    } else if (outcome.reason === 'unanswered') {
      showToast({ message: tNow('checkFailed'), tone: 'error' })
    } else if (outcome.reason === 'verify') {
      setHwpVerifyFailed(true)
      setNoticeBanner(tNow('hwpVerifyFailedPrompt'))
    } else if (outcome.reason === 'backup-failed') {
      setNoticeBanner(tNow('hwpBackupFailedError'))
    } else if (outcome.reason === 'read-only') {
      setNoticeBanner(tNow('readonlyShareNotice'))
      if (!forceSaveAs) return saveDocumentInternal(doc, true)
    }
    return false
  }

  const handleHwpDirty = () => {
    if (lost) return
    if (suppressStudioDirtyRef.current) return
    studioEditedRef.current = true
    noteChange()
    // the page editor changed while the flow is on screen (e.g. AI): follow it
    if (hwpLayoutRef.current === 'flow' && !aiOperation) {
      if (flowRefreshTimerRef.current) clearTimeout(flowRefreshTimerRef.current)
      flowRefreshTimerRef.current = setTimeout(() => void refreshFlowFromStudio(), 500)
    }
  }

  const handleFlowEdit = () => {
    noteChange()
  }

  const startAiOperation = async () => {
    if (aiOperation) throw new Error('an AI edit is in progress')
    aiOperation = true
    let input: ClosedInput | null = null
    const finish = (reloading = false) => {
      if (!reloading) input?.release()
      aiOperation = false
      kept.set({ flowAiBusy: false })
    }
    try {
      layoutAsked += 1
      leavingInput?.release()
      leavingInput = null
      while (changingWhole) await changingWhole.catch(() => {})
      const flow = flowRef.current
      if (flow) {
        input = await flow.closeInput()
        if (!input) throw new Error('something is still being composed')
      }
      stillHere()
      if (disposed) throw new Error('HWP document closed')
      kept.set({ flowAiBusy: hwpLayoutRef.current === 'flow' })
      return {
        finish,
        async publish() {
          if (lost || disposed || hwpLayoutRef.current !== 'flow') return false
          const refreshed = await refreshFlowFromStudio(input)
          if (!refreshed && !lost && !disposed) {
            // Studio still has the AI changes. Leave the stale reading view before reopening input.
            kept.set({ hwpLayout: 'page', studioMounted: true })
          }
          return refreshed
        },
      }
    } catch (err) {
      finish()
      throw err
    }
  }

  const handleStudioDocumentEdited = () => {
    if (lost || suppressStudioDirtyRef.current) return
    dismissTableDeleteUndo()
  }

  const handleStudioReady = () => {
    studioReady = true
    if (hwpEditorRef.current) {
      resolveStudioWaiters(hwpEditorRef.current)
      const jump = pendingSearchJump
      if (jump && hwpLayoutRef.current === 'page') {
        pendingSearchJump = null
        const editor = hwpEditorRef.current
        if (jump.offset !== undefined) {
          void editor
            .callPlugin('reveal', {
              sec: jump.section,
              para: jump.para,
              offset: jump.offset,
              length: jump.length ?? 0,
            })
            .catch(() => {})
        } else {
          // Nested table cells / textboxes omit body paragraph offsets; locate exact section
          // occurrence in reading order (body + tables + textboxes) via studio `findMatches`.
          void (async () => {
            try {
              const found = (await editor.callPlugin('findMatches', {
                query: jump.query,
                caseSensitive: false,
              })) as {
                ok?: boolean
                matches?: Array<{ kind?: string; sec?: number }>
              } | null
              const list = Array.isArray(found?.matches) ? found.matches : []
              const target = pickHwpStudioMatch(list, {
                section: jump.section,
                sectionOccurrence: jump.sectionOccurrence,
                occurrence: jump.occurrence,
              })
              if (target) {
                await editor.callPlugin('revealFindMatch', target)
                return
              }
            } catch {
              // Fall back to outer anchor paragraph reveal.
            }
            await editor
              .callPlugin('reveal', {
                sec: jump.section,
                para: jump.para,
                offset: 0,
                length: 0,
              })
              .catch(() => {})
          })()
        }
      }
    }
  }

  const handleFlowReady = () => {
    const jump = pendingSearchJump
    if (!jump || hwpLayoutRef.current !== 'flow') return
    pendingSearchJump = null
    if (
      jump.offset === undefined &&
      flowRef.current?.revealText(jump.query, {
        section: jump.section,
        sectionOccurrence: jump.sectionOccurrence,
        occurrence: jump.occurrence,
      })
    ) {
      return
    }
    flowRef.current?.reveal({
      sec: jump.section,
      para: jump.para,
      path: null,
    })
  }

  /**
   * The flow view is on screen and has the latest of the document: only the page editor under it is
   * let go. The next one that is needed starts from what the flow view has.
   */
  const dropHiddenStudio = (): boolean => {
    const { hwpLayout, flowBytes } = kept.get()
    if (hwpLayout !== 'flow' || !flowRef.current || !flowBytes?.byteLength) return false
    if (studioEditedRef.current || aiTouched) return false
    studioDrops += 1
    studioReady = false
    rejectStudioWaiters(lostError())
    kept.set({ hwpBytes: flowBytes, studioMounted: false })
    return true
  }

  let lostFlowCopy: { session: MobileDocSession; port: MobileHwpEditorPort; round: number } | null =
    null
  const lostFlowFlags = { encrypted: false, distribution: false }
  const lostFlowApi = createMobileHwpApi({
    ...host.client,
    recoveryWrite: async (params) => {
      if (disposed || lostFlowCopy?.round !== copiesDropped) {
        throw new Error('the copy is out of date')
      }
      return host.client.recoveryWrite(params)
    },
  })
  const saveLostFlowCopy = () => {
    const copy = lostFlowCopy
    if (!copy || kept.get().lostRecovery === 'saving') return
    kept.set({ lostRecovery: 'saving' })
    const write = lostFlowApi.writeRecovery(copy.session, copy.port, lostFlowFlags)
    const settle = (ok: boolean) => {
      if (disposed || lostFlowCopy !== copy) return
      if (ok) lostFlowCopy = null
      kept.set({ lostRecovery: ok ? null : 'failed' })
    }
    void tracked(
      write.then(
        ({ ok }) => settle(ok),
        () => settle(false),
      ),
    )
  }

  /** Keep this snapshot until the recovery store confirms it has the bytes. */
  const keepFlowEdits = () => {
    const flow = flowRef.current
    if (!flow || protection.encrypted || protection.distribution) return
    const session = currentSession
    const format = session.format === 'hwpx' ? 'hwpx' : 'hwp'
    const bytes = flow.hasPendingEdits() ? flow.takeBytes(format) : loadingStudio ? flowTaken : null
    if (!bytes) return
    lostFlowCopy = {
      session,
      round: copiesDropped,
      port: {
        ...flowOnlyPort(lostFlowFlags),
        exportHwp: async () => bytes,
        exportHwpx: async () => bytes,
      },
    }
    noteChange()
    saveLostFlowCopy()
  }

  /**
   * The page editor is empty and stays unavailable. Only the known reading-view bytes can be
   * saved for recovery or shared as a copy.
   */
  const handleFrameLost = () => {
    if (lost || disposed) return
    if (dropHiddenStudio()) return
    keepFlowEdits()
    lost = true
    studioReady = false
    if (flowRefreshTimerRef.current) clearTimeout(flowRefreshTimerRef.current)
    rejectStudioWaiters(lostError())
    kept.set({ lost: true, studioMounted: false })
  }

  const handleHwpError = (msg: string) => {
    rejectStudioWaiters(new Error(msg))
    setNoticeBanner(msg)
  }

  /**
   * A change to the whole document (page setup and the like): the current bytes,
   * with flow edits handed over first, changed in an engine copy, then loaded back
   * into the flow view (and page editor if mounted). Undo history restarts.
   * Input is closed all the while: nothing comes in that is not in the bytes.
   */
  const changeWholeDocument = async (change: (doc: WholeDocument) => void) => {
    while (changingWhole) await changingWhole.catch(() => {})
    if (aiOperation) throw new Error('an AI edit is in progress')
    // a view that is being left stays
    layoutAsked += 1
    leavingInput?.release()
    leavingInput = null
    const run = changeWithInputClosed(change).finally(() => {
      changingWhole = null
    })
    changingWhole = run
    return run
  }

  const changeWithInputClosed = async (change: (doc: WholeDocument) => void) => {
    const active = activeDocRef.current
    if (!active) throw new Error('no HWP document is open')
    const hwpx = active.session.format === 'hwpx'
    const closed: ClosedInput[] = []
    let loaded = false
    try {
      // the page editor also under the flow view: the AI works in it
      for (const view of [flowRef.current, hwpEditorRef.current]) {
        if (!view) continue
        const input = await view.closeInput()
        if (!input) throw new Error('something is still being composed')
        closed.push(input)
      }
      const studio = studioReady ? hwpEditorRef.current : null
      await hwpEditorRef.current?.settleDirty()
      const at = changes
      const bytes = studio
        ? hwpx
          ? await hwpPort.exportHwpx()
          : await hwpPort.exportHwp()
        : snapshotCurrentBytes(hwpx ? 'hwpx' : 'hwp')
      const engine = (await openFlowDocument(bytes)) as unknown as WholeDocument
      let changed: Uint8Array
      try {
        change(engine)
        changed = hwpx ? engine.exportHwpx() : engine.exportHwp()
      } finally {
        engine.free()
        if (hwpLayoutRef.current === 'page') releaseRhwpEngine()
      }
      while (loadingStudio) await loadingStudio.catch(() => {})
      stillHere()
      if (disposed || at !== changes || closed.some((input) => !input.held())) {
        throw new Error('the document changed meanwhile')
      }
      if (studio) {
        try {
          await loadIntoStudio(studio, changed)
        } catch (err) {
          // it may still end: the page editor starts anew with what it had
          if (!lost) {
            studioReady = false
            kept.set({ hwpBytes: bytes })
          }
          throw err
        }
        stillHere()
        // closed while it was loaded
        if (disposed) return
        kept.set({ flowBytes: changed })
      } else {
        kept.set({ hwpBytes: changed, flowBytes: changed })
      }
      loaded = true
      studioEditedRef.current = false
      noteChange()
    } finally {
      // the flow view is built anew from it and opens when it is there
      const building = loaded && flowRef.current ? closed.shift() : undefined
      building?.releaseOnLoad()
      for (const input of closed) input.release()
    }
  }

  /** What the document is made of, read by the page editor plugin after flow edits are handed over. */
  const readDocumentProfile = async (): Promise<DocumentProfile> => {
    const studio = await ensureStudioMounted()
    await flushFlowToStudio()
    return (await studio.callPlugin('documentProfile')) as DocumentProfile
  }

  /** Shows a checked place: in the flow view by its block, on the page through the plugin. */
  const revealCheckedPlace = (place: Place) =>
    revealAgentPlace({
      sec: place.anchor.section ?? 0,
      para: place.anchor.para,
      path: place.anchor.path?.map((step) => ({
        controlIndex: step.controlIndex,
        cellIndex: step.cellIndex,
        cellParaIndex: step.cellParaIndex ?? 0,
      })),
      offset: 0,
      length: 0,
    })

  const revealAgentPlace = ({ sec, para, path, offset }: AgentPlace) => {
    if (hwpLayoutRef.current === 'flow') {
      flowRef.current?.reveal({
        sec,
        para,
        path: path && path.length > 0 ? path : null,
      })
      return
    }
    void hwpEditorRef.current
      ?.callPlugin('reveal', {
        sec,
        para,
        ...(path && path.length > 0 ? { path } : {}),
        offset,
        // a place, not a selection: the marks already show the changed text
        length: 0,
      })
      .catch(() => {})
  }

  /** The check's one fix: a Korean-word-processor-only font replaced everywhere. */
  const replaceCheckedFont = async (from: string, to: string) => {
    const studio = await ensureStudioMounted()
    const input = (await flowRef.current?.closeInput()) ?? undefined
    if (flowRef.current && !input) throw new Error('something is still being composed')
    let built = false
    try {
      await flushFlowToStudio()
      await studio.callPlugin('replaceFont', from, to)
      studioEditedRef.current = true
      noteChange()
      built = await refreshFlowFromStudio(input)
    } finally {
      if (!built) input?.release()
    }
  }

  /** Flow view: pick a picture and put it in line at the caret. */
  const insertFlowPicture = async () => {
    const file = await pickImageFile()
    if (!file) return
    try {
      const picture = await readPicture(file)
      if (!flowRef.current?.insertPicture(picture)) {
        showToast({ message: tNow('insertImageNeedsCaret'), tone: 'error' })
      }
    } catch {
      showToast({ message: tNow('insertImageFailed'), tone: 'error' })
    }
  }

  function HwpWorkspace({ frame, mode, canEdit, lang, theme }: EditorWorkspaceProps) {
    const {
      hwpBytes,
      flowBytes,
      hwpLayout,
      studioMounted,
      lost,
      flowZoom,
      flowAiBusy,
      lostRecovery,
    } = useSyncExternalStore(kept.subscribe, kept.get)
    const canEditActive = canEdit && !flowAiBusy
    // under the settings: as under the flow view, no keyboard and no selection handles
    const covered = useEditorCovered()
    const studioHidden = covered || hwpLayout === 'flow'
    const tNow = useCallback(
      (key: Parameters<typeof translateMobile>[1]) => translateMobile(lang, key),
      [lang],
    )

    // After switching to page view and unmounting HwpFlowView, tear down the disposable
    // flow WASM iframe so flow and page WASM instances do not occupy memory simultaneously.
    useEffect(() => {
      if (hwpLayout === 'page') {
        releaseRhwpEngine()
      }
    }, [hwpLayout])

    const [memoOpen, setMemoOpen] = useState(false)
    const [memos, setMemos] = useState<readonly FlowMemo[]>([])
    /** Opens the memo sheet with the memos as the flow editor has them now. */
    const openMemos = useCallback(() => {
      setMemos(flowRef.current?.memos() ?? [])
      setMemoOpen(true)
    }, [])
    /** Runs a memo change and lists the memos again. */
    const memoAction = useCallback((run: (view: HwpFlowViewHandle) => boolean): boolean => {
      const view = flowRef.current
      if (!view) return false
      const ok = run(view)
      setMemos(view.memos())
      return ok
    }, [])

    // At once: bytes asked for before are not to come over what is typed now.
    useLayoutEffect(() => {
      if (mode === 'edit') editStarts += 1
    }, [mode])

    // The flow view keeps what it has when the bytes were made by itself: built anew, it would
    // lose the caret and what is typed while it loads.
    const flowShownRef = useRef(flowBytes)
    if (hwpLayout !== 'flow' || flowBytes !== flowTaken) flowShownRef.current = flowBytes

    // After editing in the page editor, rebuild the flow view from the edited document.
    // Only on a mode change, as before: not when the workspace mounts again.
    const seenModeRef = useRef(mode)
    useEffect(() => {
      if (seenModeRef.current === mode) return
      seenModeRef.current = mode
      if (mode === 'view' && studioEditedRef.current) void refreshFlowFromStudio()
    }, [mode])

    const [reopening, setReopening] = useState(false)
    /** Leaves the editor once the app knows of what was typed last. */
    const nowRef = useRef<{
      frame: EditorWorkspaceProps['frame']
      mode: typeof mode
      canEdit: boolean
    } | null>(null)
    useLayoutEffect(() => {
      nowRef.current = { frame, mode, canEdit: canEditActive }
      return () => {
        nowRef.current = null
      }
    }, [frame, mode, canEditActive])
    const afterDirtyCheck = (leave: 'onBack' | 'onDone') => {
      if (leaving) return
      const asked = hwpEditorRef.current?.settleDirty() ?? null
      if (!asked) {
        frame[leave]()
        return
      }
      leaving = true
      const { sessionId } = currentSession
      void asked.then(() =>
        // the app has taken the report over by the next task
        setTimeout(() => {
          leaving = false
          const now = nowRef.current
          if (disposed || now?.mode !== mode || currentSession.sessionId !== sessionId) return
          now.frame[leave]()
        }, 0),
      )
    }

    const [docCheckOpen, setDocCheckOpen] = useState(false)
    const [pageThumbOpen, setPageThumbOpen] = useState(false)
    const [place, setPlace] = useState<StudioPlace | null>(null)
    const [fitted, setFitted] = useState(true)
    const [tableState, setTableState] = useState<MobileTableState | null>(null)
    const [tableSheetOpen, setTableSheetOpen] = useState(false)
    const [cellSplitOpen, setCellSplitOpen] = useState(false)
    /** The shell's format sheet ([Aa]); the block menu of the page view opens it too. */
    const [formatSheetOpen, setFormatSheetOpen] = useState(false)
    const [fontSelection, setFontSelection] = useState<HwpFontSelection | null>(null)
    const [fontPickerOpen, setFontPickerOpen] = useState(false)
    const choosingFont = useRef(false)
    const fontLabels = fontChoiceStrings(lang)
    const selectedFont = fontSelection?.families.length === 1 ? fontSelection.families[0] : null
    const fontStatus =
      selectedFont ??
      ((fontSelection?.families.length ?? 0) > 1 ? fontLabels.mixed : fontLabels.defaultFont)

    useEffect(() => {
      if (mode === 'edit' && canEditActive && !lost && !covered) return
      setFontPickerOpen(false)
      setFontSelection(null)
    }, [canEditActive, covered, lost, mode])

    useEffect(() => {
      if (!formatSheetOpen || mode !== 'edit' || !canEditActive || lost || covered) return
      setFontSelection(null)
      if (hwpLayout === 'flow') {
        setFontSelection(flowRef.current?.fontSelection?.() ?? null)
        return
      }
      const studio = hwpEditorRef.current
      if (!studio) return
      let cancelled = false
      void studio
        .callPlugin('readMobileSelectionFonts')
        .then((answer) => {
          const target = answer as {
            revision: number
            selected: string
            families: readonly string[]
          } | null
          if (cancelled || !target || !Array.isArray(target.families)) return
          setFontSelection({
            families: target.families,
            async apply(family) {
              if (hwpEditorRef.current !== studio || hwpLayoutRef.current !== 'page') return false
              const result = (await studio.callPlugin(
                'setMobileSelectionFont',
                target,
                family,
              )) as {
                ok?: boolean
              } | null
              if (result?.ok) handleHwpDirty()
              return result?.ok === true
            },
          })
        })
        .catch(() => {})
      return () => {
        cancelled = true
      }
    }, [canEditActive, covered, formatSheetOpen, hwpLayout, lost, mode])

    const openFontPicker = useCallback(() => {
      setFormatSheetOpen(false)
      setFontPickerOpen(true)
    }, [])
    const chooseFont = (family: string) => {
      if (choosingFont.current) return
      const now = nowRef.current
      if (!fontSelection || disposed || kept.get().lost || now?.mode !== 'edit' || !now.canEdit)
        return
      choosingFont.current = true
      void Promise.resolve()
        .then(() => fontSelection.apply(family))
        .catch(() => {})
        .finally(() => {
          choosingFont.current = false
          setFontPickerOpen(false)
        })
    }
    const { isTablet: isWideTableDock } = useViewportLayout()

    const exitTableCellSelection = useCallback(() => {
      void hwpEditorRef.current?.runTableAction({ action: 'exitCellSelect' }).catch(() => {})
    }, [])

    const closeTableUi = useCallback(
      (exitCellSelect = false) => {
        setCellSplitOpen(false)
        setTableSheetOpen(false)
        dismissTableDeleteUndo()
        if (exitCellSelect) exitTableCellSelection()
      },
      [exitTableCellSelection],
    )

    useEffect(() => {
      if (mode !== 'edit' || !canEditActive || hwpLayout !== 'page' || lost) {
        setCellSplitOpen(false)
        setTableSheetOpen(false)
        setTableState(null)
        dismissTableDeleteUndo()
      }
    }, [mode, canEditActive, hwpLayout, lost])

    useEffect(() => {
      if (tableState === null) {
        setCellSplitOpen(false)
        setTableSheetOpen(false)
      }
    }, [tableState])

    // The sheet lies over the lower half, where the keyboard would come up again over its
    // buttons; the docked panel stands beside the page and leaves the typing alone.
    const tableSheetCovers = tableSheetOpen && !isWideTableDock
    useEffect(() => {
      if (tableSheetCovers) hwpEditorRef.current?.hideKeyboard()
    }, [tableSheetCovers])

    const handleTableAction = useCallback(
      (request: MobileTableActionRequest) => {
        void (async () => {
          const studio = hwpEditorRef.current
          const before = nowRef.current
          if (
            !studio ||
            disposed ||
            kept.get().lost ||
            !before ||
            before.mode !== 'edit' ||
            !before.canEdit ||
            hwpLayoutRef.current !== 'page'
          ) {
            return
          }
          const res = await studio.runTableAction(request)
          if (!res) return
          if (request.action === 'deleteTable' && res.ok) {
            setCellSplitOpen(false)
            setTableSheetOpen(false)
            const after = nowRef.current
            if (
              disposed ||
              kept.get().lost ||
              !after ||
              after.mode !== 'edit' ||
              !after.canEdit ||
              hwpLayoutRef.current !== 'page'
            ) {
              return
            }
            const token = ++tableDeleteUndoToken
            activeTableDeleteUndoToken = token
            host.showToast({
              id: TABLE_DELETE_UNDO_TOAST,
              message: translateHwpTable(lang, 'tableDeletedToast'),
              action: {
                label: translateHwpTable(lang, 'undo'),
                onPress: () => {
                  if (activeTableDeleteUndoToken !== token) return
                  activeTableDeleteUndoToken = null
                  const now = nowRef.current
                  if (
                    disposed ||
                    kept.get().lost ||
                    !now ||
                    now.mode !== 'edit' ||
                    !now.canEdit ||
                    hwpLayoutRef.current !== 'page'
                  ) {
                    return
                  }
                  hwpEditorRef.current?.runAction('undo')
                },
              },
            })
            return
          }
          if (!res.ok) {
            const key = hwpTableReasonKey(res.reason)
            if (key) {
              showToast({ message: translateHwpTable(lang, key), tone: 'error' })
            }
          }
        })().catch(() => {})
      },
      [lang],
    )

    const handleSplitCells = useCallback(
      (params: SplitCellsParams) => {
        handleTableAction({
          action: 'splitCells',
          rows: params.rows,
          cols: params.cols,
          equalHeight: params.equalHeight,
          mergeFirst: params.mergeFirst,
        })
      },
      [handleTableAction],
    )

    const openPageThumbs = useCallback(async () => {
      await ensureStudioMounted()
      await flushFlowToStudio()
      setPageThumbOpen(true)
    }, [])

    const getHwpPageCount = useCallback(async (): Promise<number> => {
      while (loadingStudio) await loadingStudio.catch(() => {})
      const studio = hwpEditorRef.current
      if (!studio) return 0
      const count = await studio.callPlugin('pageCount')
      return typeof count === 'number' && Number.isFinite(count) ? count : 0
    }, [])

    const getPageOnScreen = useCallback(async (): Promise<number | null> => {
      // in the reading view the page editor's scroll place is not what is on screen
      if (hwpLayoutRef.current !== 'page') return null
      return (await hwpEditorRef.current?.pageOnScreen()) ?? null
    }, [])

    const loadHwpPreviewPage = useCallback(
      async (pageIndex: number): Promise<HwpPagePreviewData | null> => {
        while (loadingStudio) await loadingStudio.catch(() => {})
        const studio = hwpEditorRef.current
        if (!studio) return null
        const res = (await studio.callPlugin('previewPage', pageIndex)) as HwpPagePreviewData | null
        return res && typeof res.svg === 'string' ? res : null
      },
      [],
    )

    const jumpToHwpPage = useCallback((pageIndex: number) => {
      void (async () => {
        if (hwpLayoutRef.current !== 'page') {
          await switchHwpLayout('page')
        }
        const studio = await ensureStudioMounted()
        // Allow one animation frame for the studio frame to become visible after switching from flow view.
        await new Promise<void>((resolve) => setTimeout(resolve, 16))
        if (await studio.scrollToPage(pageIndex)) return
        const found = (await studio.callPlugin('pageTarget', pageIndex)) as {
          target?: { section: number; paragraph: number }
        } | null
        if (!found?.target) return
        const { section, paragraph } = found.target
        await studio.callPlugin('reveal', { sec: section, para: paragraph, offset: 0, length: 0 })
      })().catch(() => {})
    }, [])

    const [pageNumberOpen, setPageNumberOpen] = useState(false)
    const [pageNumberNow, setPageNumberNow] = useState<PageNumberSetting | null>(null)

    /** Opens the page number sheet with the document's current setting. */
    const openPageNumbers = useCallback(async () => {
      const active = activeDocRef.current
      if (!active) return
      try {
        const hwpx = active.session.format === 'hwpx'
        const bytes =
          studioReady && hwpEditorRef.current
            ? hwpx
              ? await hwpPort.exportHwpx()
              : await hwpPort.exportHwp()
            : snapshotCurrentBytes(hwpx ? 'hwpx' : 'hwp')
        const engine = (await openFlowDocument(bytes)) as unknown as WholeDocument
        try {
          setPageNumberNow(readPageNumber(engine))
        } finally {
          engine.free()
          if (hwpLayoutRef.current === 'page') releaseRhwpEngine()
        }
      } catch {
        setPageNumberNow(null)
      }
      setPageNumberOpen(true)
    }, [])

    const applyPageNumbers = useCallback(
      async (setting: PageNumberSetting) => {
        setPageNumberOpen(false)
        try {
          await changeWholeDocument((doc) => applyPageNumber(doc, setting))
          showToast(tNow('pageNumberDone'))
        } catch {
          showToast({ message: tNow('pageNumberFailed'), tone: 'error' })
        }
      },
      [tNow],
    )

    const { quickActions, formatGroups } = useMemo((): {
      quickActions: EditorQuickActionItem[]
      formatGroups: EditorFormatGroup[]
    } => {
      const fontAction: EditorQuickActionItem = {
        id: 'hwpFont',
        label: fontSelection ? `${fontLabels.font} · ${fontStatus}` : fontLabels.font,
        disabled: !fontSelection,
        onPress: openFontPicker,
      }
      if (hwpLayout === 'flow') {
        // editing in the flow view: character and paragraph formats; tables and pictures need the page view
        const flow = (
          id: 'undo' | 'redo' | FlowFormatAction,
          label: MobileStringKey,
        ): EditorQuickActionItem => ({
          id,
          label: tNow(label),
          onPress: () => {
            const view = flowRef.current
            if (!view) return
            if (id === 'undo') view.undo()
            else if (id === 'redo') view.redo()
            else view.runFormat(id)
          },
        })
        return {
          quickActions: [
            flow('undo', 'undo'),
            flow('redo', 'redo'),
            flow('bold', 'bold'),
            flow('italic', 'italic'),
            flow('underline', 'underline'),
            flow('bulletList', 'bulletList'),
            flow('numberedList', 'numberedList'),
            flow('fontBigger', 'fontBigger'),
            flow('fontSmaller', 'fontSmaller'),
          ],
          formatGroups: [
            {
              id: 'text',
              title: tNow('fmtGroupText'),
              items: [
                fontAction,
                flow('bold', 'bold'),
                flow('italic', 'italic'),
                flow('underline', 'underline'),
                flow('strikethrough', 'strikethrough'),
                flow('fontBigger', 'fontBigger'),
                flow('fontSmaller', 'fontSmaller'),
              ],
            },
            {
              id: 'paragraph',
              title: tNow('fmtGroupParagraph'),
              items: [
                flow('alignLeft', 'alignLeft'),
                flow('alignCenter', 'alignCenter'),
                flow('alignRight', 'alignRight'),
                flow('alignJustify', 'alignJustify'),
                flow('lineSpacingWider', 'lineSpacingWider'),
                flow('lineSpacingNarrower', 'lineSpacingNarrower'),
                flow('bulletList', 'bulletList'),
                flow('numberedList', 'numberedList'),
              ],
            },
            {
              id: 'insert',
              title: tNow('fmtGroupInsert'),
              items: [
                {
                  id: 'image',
                  label: tNow('insertImage'),
                  onPress: () => void insertFlowPicture(),
                },
                { id: 'memos', label: tNow('memoAdd'), onPress: openMemos },
                {
                  id: 'pageNumber',
                  label: tNow('pageNumber'),
                  onPress: () => void openPageNumbers(),
                },
                // tables are placed on the page
                {
                  id: 'pageView',
                  label: tNow('pageView'),
                  onPress: () => void switchHwpLayout('page'),
                },
              ],
            },
          ],
        }
      }
      const hwp = (id: HwpQuickAction, label: MobileStringKey): EditorQuickActionItem => ({
        id,
        label: tNow(label),
        onPress: () => hwpEditorRef.current?.runAction(id),
      })
      const tableAction: EditorQuickActionItem[] =
        mode === 'edit' && canEditActive && tableState !== null
          ? [
              {
                id: 'tableStructure',
                label: translateHwpTable(lang, 'tableButton'),
                icon: <IconTable size={iconPx('m')} />,
                showLabel: true,
                expanded: tableSheetOpen,
                onPress: () => setTableSheetOpen((open) => !open),
              },
            ]
          : []
      return {
        quickActions: [
          ...tableAction,
          hwp('undo', 'undo'),
          hwp('redo', 'redo'),
          hwp('bold', 'bold'),
          hwp('italic', 'italic'),
          hwp('underline', 'underline'),
          hwp('bulletList', 'bulletList'),
          hwp('numberedList', 'numberedList'),
          hwp('fontBigger', 'fontBigger'),
          hwp('fontSmaller', 'fontSmaller'),
          hwp('insertTable', 'insertTable'),
        ],
        formatGroups: [
          {
            id: 'text',
            title: tNow('fmtGroupText'),
            items: [
              fontAction,
              hwp('bold', 'bold'),
              hwp('italic', 'italic'),
              hwp('underline', 'underline'),
              hwp('strikethrough', 'strikethrough'),
              hwp('fontBigger', 'fontBigger'),
              hwp('fontSmaller', 'fontSmaller'),
            ],
          },
          {
            id: 'paragraph',
            title: tNow('fmtGroupParagraph'),
            items: [
              hwp('alignLeft', 'alignLeft'),
              hwp('alignCenter', 'alignCenter'),
              hwp('alignRight', 'alignRight'),
              hwp('alignJustify', 'alignJustify'),
              hwp('lineSpacingWider', 'lineSpacingWider'),
              hwp('lineSpacingNarrower', 'lineSpacingNarrower'),
              hwp('bulletList', 'bulletList'),
              hwp('numberedList', 'numberedList'),
            ],
          },
          {
            id: 'insert',
            title: tNow('fmtGroupInsert'),
            items: [
              hwp('insertTable', 'insertTable'),
              { ...hwp('insertImage', 'insertImage'), id: 'image' },
              {
                id: 'pageNumber',
                label: tNow('pageNumber'),
                onPress: () => void openPageNumbers(),
              },
            ],
          },
        ],
      }
    }, [
      canEditActive,
      fontLabels.font,
      fontSelection,
      fontStatus,
      hwpLayout,
      lang,
      mode,
      openFontPicker,
      openMemos,
      openPageNumbers,
      tNow,
      tableSheetOpen,
      tableState,
    ])

    const viewTools = useMemo((): EditorQuickActionItem[] => {
      if (hwpLayout === 'flow') {
        return [
          {
            id: 'fontSmaller',
            label: tNow('fontSmaller'),
            onPress: () =>
              setFlowZoom((z) => Math.max(FLOW_ZOOM_MIN, +(z - FLOW_ZOOM_STEP).toFixed(2))),
          },
          {
            id: 'fontBigger',
            label: tNow('fontBigger'),
            onPress: () =>
              setFlowZoom((z) => Math.min(FLOW_ZOOM_MAX, +(z + FLOW_ZOOM_STEP).toFixed(2))),
          },
          { id: 'memos', label: tNow('memoTitle'), onPress: openMemos },
          {
            id: 'pageView',
            label: tNow('pageView'),
            shortLabel: tNow('pageViewShort'),
            showLabel: true,
            onPress: () => void switchHwpLayout('page'),
          },
        ]
      }
      return [
        {
          id: 'pageThumbs',
          label: tNow('homePageThumbnails'),
          icon: <HomePageGridIcon size={iconPx('m')} />,
          // below 840px the page pill opens them
          only: 'wide',
          onPress: () => void openPageThumbs(),
        },
        {
          id: 'fitWidth',
          label: tNow('fitToWidth'),
          showLabel: true,
          visible: !fitted,
          onPress: () => {
            hwpEditorRef.current?.fitToWidth()
          },
        },
        {
          id: 'flowView',
          label: tNow('flowView'),
          shortLabel: tNow('flowViewShort'),
          showLabel: true,
          onPress: () => void switchHwpLayout('flow'),
        },
      ]
    }, [fitted, hwpLayout, openMemos, openPageThumbs, tNow])

    return (
      <>
        <EditorShell
          {...frame}
          {...(flowAiBusy && !lost
            ? {
                mode: 'view' as const,
                noticeBanner: tNow('hwpFlowAiBusy'),
                canEdit: false,
                onDismissNotice: undefined,
              }
            : {})}
          {...(lost
            ? {
                mode: 'view' as const,
                canEdit: false,
                onDismissNotice: undefined,
                noticeBanner: tNow(
                  lostRecovery === 'saving'
                    ? 'saveStateSaving'
                    : lostRecovery === 'failed'
                      ? 'hwpFlowRecoveryFailed'
                      : 'hwpLostNotice',
                ),
                noticeAction:
                  lostRecovery === 'failed' ? (
                    <div className="mobile-row-actions">
                      <Button onClick={saveLostFlowCopy} data-testid="hwp-lost-retry-recovery">
                        {tNow('aiRetry')}
                      </Button>
                      <Button
                        onClick={() => {
                          const copy = lostFlowCopy
                          if (!copy) return
                          void lostFlowApi
                            .shareDocument(copy.session, copy.port, lostFlowFlags)
                            .catch(() =>
                              showToast({ message: tNow('hwpFlowRecoveryFailed'), tone: 'error' }),
                            )
                        }}
                        data-testid="hwp-lost-share-recovery"
                      >
                        {tNow('share')}
                      </Button>
                    </div>
                  ) : lostRecovery === 'saving' ? null : (
                    <Button
                      busy={reopening}
                      onClick={() => {
                        setReopening(true)
                        void host.reopen?.().finally(() => setReopening(false))
                      }}
                      data-testid="hwp-lost-reopen"
                    >
                      {tNow('hwpLostReopen')}
                    </Button>
                  ),
              }
            : {})}
          onBack={() => afterDirtyCheck('onBack')}
          onEnterEdit={() => {
            hwpEditorRef.current?.startEditAtTap()
            frame.onEnterEdit()
          }}
          onDone={() => {
            closeTableUi(true)
            hwpEditorRef.current?.closeDialogs()
            afterDirtyCheck('onDone')
          }}
          onExitEdit={() => {
            closeTableUi(true)
            hwpEditorRef.current?.closeDialogs()
            frame.onExitEdit()
          }}
          quickActions={quickActions}
          formatGroups={formatGroups}
          formatOpen={formatSheetOpen}
          onFormatOpenChange={setFormatSheetOpen}
          moreItems={[
            {
              id: 'pageThumbs',
              label: tNow('homePageThumbnails'),
              icon: <HomePageGridIcon size={iconPx('m')} />,
              onPress: () => void openPageThumbs(),
            },
            {
              id: 'docCheck',
              label: tNow('checkTitle'),
              icon: (
                <Icon size="m">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <polyline points="8.5 15 11 17.5 15.5 12.5" />
                </Icon>
              ),
              onPress: () => setDocCheckOpen(true),
            },
          ]}
          morePairs={[
            {
              id: 'hwpView',
              label: tNow('viewModeLabel'),
              section: 'document',
              actions: [
                {
                  id: 'pageView',
                  label: tNow('pageView'),
                  active: hwpLayout === 'page',
                  icon: <IconPageView size={iconPx('s')} />,
                  onPress: () => void switchHwpLayout('page'),
                },
                {
                  id: 'flowView',
                  label: tNow('flowView'),
                  active: hwpLayout === 'flow',
                  icon: <IconFlowView size={iconPx('s')} />,
                  onPress: () => void switchHwpLayout('flow'),
                },
              ],
            },
          ]}
          viewTools={lost ? [] : viewTools}
          onFitToWidth={() => {
            hwpEditorRef.current?.fitToWidth()
          }}
        >
          {hwpLayout === 'flow' && !lost && (
            <HwpFlowView
              ref={flowRef}
              bytes={flowShownRef.current}
              title={frame.docTitle}
              lang={lang}
              zoom={flowZoom}
              minZoom={FLOW_ZOOM_MIN}
              maxZoom={FLOW_ZOOM_MAX}
              onZoomChange={(next) =>
                setFlowZoom(() => Math.min(FLOW_ZOOM_MAX, Math.max(FLOW_ZOOM_MIN, next)))
              }
              editable={mode === 'edit' && canEditActive}
              openDocument={openFlowDocument}
              onUnavailable={() => kept.set({ hwpLayout: 'page', studioMounted: true })}
              onEdit={handleFlowEdit}
              onReady={handleFlowReady}
              onEditRefused={() => showToast({ message: tNow('flowEditRefused'), tone: 'error' })}
            />
          )}
          {/* The page editor mounts on demand (page view, AI, DocCheck, or .hwp save) so reading
              in flow view does not spin up a second 28 MB WASM instance. */}
          {studioMounted && !lost && (
            <div
              className="mobile-hwp-stage-row"
              data-hidden={hwpLayout === 'flow' ? 'true' : undefined}
              inert={hwpLayout === 'flow' || undefined}
            >
              <div
                className="mobile-hwp-layer"
                data-hidden={hwpLayout === 'flow' ? 'true' : undefined}
              >
                <HwpMobileEditor
                  ref={hwpEditorRef}
                  fileName={frame.docTitle}
                  documentBytes={hwpBytes}
                  mode={mode}
                  canEdit={canEditActive}
                  hidden={studioHidden}
                  lang={lang}
                  theme={theme}
                  onDirty={handleHwpDirty}
                  onReady={handleStudioReady}
                  onError={handleHwpError}
                  onFrameLost={handleFrameLost}
                  onPlaceChange={setPlace}
                  onFitChange={setFitted}
                  tableState={tableState}
                  tableSheetOpen={tableSheetOpen}
                  cellSplitOpen={cellSplitOpen}
                  onTableStateChange={setTableState}
                  onDocumentEdited={handleStudioDocumentEdited}
                  onTableAction={handleTableAction}
                  onOpenTableSheet={() => setTableSheetOpen(true)}
                  onOpenCellSplit={() => setCellSplitOpen(true)}
                  onExitCellSelect={exitTableCellSelection}
                  formatSheetOpen={formatSheetOpen || fontPickerOpen}
                  onOpenFormatSheet={() => setFormatSheetOpen(true)}
                />
              </div>
              {isWideTableDock && hwpLayout === 'page' && mode === 'edit' && canEditActive && (
                <HwpTableSheet
                  open={tableSheetOpen}
                  docked={true}
                  state={tableState}
                  lang={lang}
                  onClose={() => setTableSheetOpen(false)}
                  onAction={handleTableAction}
                  onOpenSplit={() => setCellSplitOpen(true)}
                />
              )}
            </div>
          )}
          {hwpLayout === 'page' && mode === 'view' && place && !lost && (
            <PageIndicator
              icon={<HomePageGridIcon size={iconPx('s')} />}
              text={`${place.page} / ${place.count}`}
              label={translateMobile(lang, 'pdfViewPageIndicator', {
                page: place.page,
                count: place.count,
              })}
              onPress={() => void openPageThumbs()}
              testId="hwp-page-number"
            />
          )}
        </EditorShell>
        <Sheet
          open={
            fontPickerOpen && fontSelection !== null && mode === 'edit' && canEditActive && !covered
          }
          title={fontLabels.font}
          closeLabel={tNow('cancel')}
          onClose={() => setFontPickerOpen(false)}
          testId="hwp-font-sheet"
          modal={false}
        >
          <div className="mobile-format-panel" onPointerDown={(event) => event.preventDefault()}>
            <FontChoices
              label={fontLabels.font}
              options={documentFontChoices(selectedFont, fontSelection?.families)}
              value={selectedFont}
              onChange={chooseFont}
            />
          </div>
        </Sheet>
        <MemoSheet
          open={memoOpen && hwpLayout === 'flow'}
          onClose={() => setMemoOpen(false)}
          memos={memos}
          canEdit={mode === 'edit' && canEditActive}
          defaultAuthor={PRODUCT_NAME}
          onAdd={(text, author) => memoAction((view) => view.addMemo(text, author))}
          onReply={(id, text, author) => memoAction((view) => view.replyMemo(id, text, author))}
          onEdit={(id, text) => memoAction((view) => view.editMemo(id, text))}
          onRemove={(id) => memoAction((view) => view.removeMemo(id))}
          onReveal={(id) => flowRef.current?.revealMemo(id)}
        />
        <DocCheckSheet
          open={docCheckOpen}
          onClose={() => setDocCheckOpen(false)}
          format={frame.docFormat === 'hwpx' ? 'hwpx' : 'hwp'}
          readProfile={readDocumentProfile}
          onReveal={revealCheckedPlace}
          onReplaceFont={mode === 'edit' && canEditActive ? replaceCheckedFont : undefined}
        />
        <PageNumberSheet
          open={pageNumberOpen}
          onClose={() => setPageNumberOpen(false)}
          current={pageNumberNow}
          onApply={(setting) => void applyPageNumbers(setting)}
        />
        <HwpPageThumbSheet
          open={pageThumbOpen}
          onClose={() => setPageThumbOpen(false)}
          getPageCount={getHwpPageCount}
          getCurrentPage={getPageOnScreen}
          loadPreviewPage={loadHwpPreviewPage}
          onSelectPage={jumpToHwpPage}
        />
        {!isWideTableDock && (
          <HwpTableSheet
            open={
              tableSheetOpen && mode === 'edit' && canEditActive && hwpLayout === 'page' && !lost
            }
            docked={false}
            state={tableState}
            lang={lang}
            onClose={() => setTableSheetOpen(false)}
            onAction={handleTableAction}
            onOpenSplit={() => setCellSplitOpen(true)}
          />
        )}
        <HwpCellSplitSheet
          open={cellSplitOpen && mode === 'edit' && canEditActive && hwpLayout === 'page' && !lost}
          state={tableState}
          lang={lang}
          onClose={() => setCellSplitOpen(false)}
          onApply={handleSplitCells}
        />
      </>
    )
  }

  return {
    lost: () => lost,
    hasVolatileRecovery: () => lostFlowCopy !== null,

    async settled() {
      while (running.size > 0) await Promise.allSettled([...running])
    },

    dropRecovery() {
      copyRound += 1
      copiesDropped += 1
    },

    save: (doc, forceSaveAs) => tracked(saveDocumentInternal(doc, forceSaveAs)),

    async share(doc) {
      if (refuseLost()) return
      const flags = { encrypted: doc.encrypted, distribution: doc.distribution }
      const port = studioReady && hwpEditorRef.current ? hwpPort : flowOnlyPort(flags)
      // An unanswered question would pass for a protected document, which is shared as its file.
      let isProtected: boolean
      try {
        isProtected = flags.encrypted || flags.distribution || (await port.isPasswordProtected())
      } catch {
        if (!refuseLost()) showToast({ message: tNow('checkFailed'), tone: 'error' })
        return
      }
      const known = { ...port, isPasswordProtected: async () => isProtected }
      try {
        await hwpApi.shareDocument(doc.session, known, flags)
      } catch (err) {
        if (refuseLost()) return
        if (isMobileCommandError(err) && err.code === 'PASSWORD_PROTECTED') {
          setNoticeBanner(tNow('hwpProtectedShareError'))
        }
      }
    },

    async exportPdf(doc, _target, options) {
      stillHere()
      // a document opened with its password does not leave as an unprotected PDF
      if (doc.encrypted || doc.distribution || openedWithPassword(doc.session.sessionId)) {
        showToast({ message: tNow('homePrintProtected'), tone: 'error' })
        return null
      }
      await ensureStudioMounted()
      await flushFlowToStudio()
      const studio = hwpEditorRef.current
      if (!studio) throw new Error('the page editor is not ready')

      // Wait for screen fonts when the plugin exposes it, matching desktop print-flow.ts.
      await studio.callPlugin('printFontsReady').catch(() => {})

      type PrintPagesBatch = {
        pageCount: number
        from: number
        pages: Array<{ svg: string; width: number; height: number }>
      }
      const { assembleImagesToPdf, renderSvgPageToJpeg } = await import('./shared/pdfExport')
      const rendered: Array<{
        bytes: Uint8Array
        mime: 'image/jpeg' | 'image/png'
        widthPt: number
        heightPt: number
      }> = []

      let total = 0
      const fontCssCache = new Map<string, string>()
      const MAX_BATCHES = 1000
      for (let call = 0; call < MAX_BATCHES; call += 1) {
        const batch = (await studio.callPlugin('printPages', rendered.length)) as PrintPagesBatch
        if (!batch || !Array.isArray(batch.pages)) {
          throw new Error('printPages returned an invalid payload')
        }
        if (call > 0 && batch.pageCount !== total) {
          throw new Error('the document changed while printing')
        }
        total = batch.pageCount
        if (batch.from !== rendered.length) {
          throw new Error('print pages came back out of order')
        }
        if (total > 0 && batch.pages.length === 0) {
          throw new Error('printPages stopped returning pages before the end of the document')
        }
        for (const page of batch.pages) {
          rendered.push(
            await renderSvgPageToJpeg(page.svg, page.width, page.height, [], {
              pageCount: total,
              fontCssCache,
            }),
          )
          options?.onProgress?.(rendered.length, total)
        }
        if (rendered.length >= total) break
      }
      fontCssCache.clear()

      const bytes = await assembleImagesToPdf(rendered)
      stillHere()
      return { kind: 'bytes', bytes, fileName: doc.session.name }
    },

    async writeRecovery(doc) {
      if (lost || pageEditorLost()) return
      const flags = { encrypted: doc.encrypted, distribution: doc.distribution }
      const port = studioReady && hwpEditorRef.current ? hwpPort : flowOnlyPort(flags)
      const round = copyRound
      const api = createMobileHwpApi({
        ...gatedClient,
        recoveryWrite: async (params) => {
          stillHere()
          if (disposed || round !== copyRound) throw new Error('the copy is out of date')
          return host.client.recoveryWrite(params)
        },
      })
      // No copy this time when it fails.
      await tracked(api.writeRecovery(doc.session, port, flags)).catch(() => {})
    },

    keepsAiChat: !passwordOpened,

    async readAiSelection() {
      const studio = hwpEditorRef.current
      if (hwpLayoutRef.current !== 'page' || !studioReady || !studio) return null
      const picked = (await studio.callPlugin('selection')) as AgentSelectionResult | null
      // a selection the editor made itself to show a change is not the person's
      if (!picked?.ok || picked.own) return null
      const { inTable, contiguous } = picked
      const segments = picked.segments.filter((segment) => segment.length > 0)
      if (segments.length === 0) return null
      const token: HwpSelection = { segments, inTable, contiguous }
      return { text: segments.map((segment) => segment.text).join('\n'), token }
    },

    async createAiRun(ctx) {
      const operation = await startAiOperation()
      let accepting = true
      const calls = new Set<Promise<unknown>>()
      const checkToolCall = () => {
        if (!accepting || lost || disposed || changingWhole) {
          throw new Error('the AI tool can no longer change this document')
        }
      }
      const undoRefused = () =>
        showToast({ message: translateMobile(ctx.getLang(), 'aiUndoRefused'), tone: 'error' })
      try {
        await ensureStudioMounted()
        await flushFlowToStudio()
        const { createMobileHwpAgent } = await import('../ai/hwpAgent')
        const agent = createMobileHwpAgent(
          async (method, ...args) => {
            checkToolCall()
            while (loadingStudio) await loadingStudio.catch(() => {})
            checkToolCall()
            const studio = hwpEditorRef.current
            if (!studio) throw new Error('the page editor is not ready')
            if (!isPluginRead(method)) aiTouched = true
            const call = studio.callPlugin(method, ...args)
            calls.add(call)
            try {
              return await call
            } finally {
              calls.delete(call)
            }
          },
          () => ctx.getLang(),
        )
        await agent.begin()
        agent.setSelection((ctx.getSelection?.()?.token as HwpSelection | undefined) ?? null)
        if (ctx.request) agent.prepare(ctx.request)
        aiTouched = false
        const skill = wrapSkillWithViewEditGate(agent.skill, {
          isMutatingTool: (name) => agent.editTools.has(name),
          getMode: () => ctx.getMode(),
          getCapabilities: () => ctx.getCapabilities(),
          switchToEdit: () => ctx.switchToEdit(),
        })
        return {
          skill,
          layOut: agent.layOut,
          systemSuffix: agent.systemSuffix,
          documentState: agent.documentState,
          async finish() {
            if (!accepting) return
            accepting = false
            let reloading = false
            try {
              if (calls.size > 0) await Promise.allSettled(calls)
              const changed = agent.finish()
              if (disposed || lost) return
              if (changed || aiTouched) {
                studioEditedRef.current = true
                noteChange()
              }
              if (studioEditedRef.current) reloading = await operation.publish()
              if (!changed || disposed || lost) return
              const entry: EditorAiUndo = {
                summary: translateMobile(ctx.getLang(), 'aiChangedPlaces', {
                  count: changed.places,
                }),
                changes: {
                  lines: changed.lines,
                  show: (index) => {
                    const place = changed.placeOf(index)
                    if (place) revealAgentPlace(place)
                  },
                  clearMarks: () =>
                    void hwpEditorRef.current?.callPlugin('clearMarks').catch(() => {}),
                },
                undo: () => {
                  void (async () => {
                    const undo = await startAiOperation()
                    let rebuilt = false
                    try {
                      ctx.setUndo(null)
                      await flushFlowToStudio()
                      accepting = true
                      aiTouched = true
                      const outcome = await changed.undo()
                      if (outcome !== 'refused') {
                        studioEditedRef.current = true
                        rebuilt = await undo.publish()
                      }
                      // what went back is marked as changed too: there is nothing to look at any more
                      if (outcome === 'reverted') entry.changes?.clearMarks?.()
                      else undoRefused()
                      // nothing went back: the card must not say that it did
                      if (outcome === 'refused') ctx.setUndo(entry)
                    } finally {
                      accepting = false
                      aiTouched = false
                      undo.finish(rebuilt)
                    }
                  })().catch(undoRefused)
                },
              }
              ctx.setUndo(entry)
            } finally {
              aiTouched = false
              operation.finish(reloading)
            }
          },
        }
      } catch (err) {
        accepting = false
        aiTouched = false
        operation.finish()
        throw err
      }
    },

    async changesKnown() {
      await hwpEditorRef.current?.settleDirty()
    },

    Workspace: HwpWorkspace,

    dispose() {
      disposed = true
      lostFlowCopy = null
      dismissTableDeleteUndo()
      hwpEditorRef.current?.openInput()
      flowRef.current?.openInput()
      leavingInput = null
      if (flowRefreshTimerRef.current) {
        clearTimeout(flowRefreshTimerRef.current)
        flowRefreshTimerRef.current = null
      }
      rejectStudioWaiters(new Error('HWP document closed'))
      studioReady = false
      hwpEditorRef.current = null
      flowRef.current = null
      kept.set({ hwpBytes: null, flowBytes: null, studioMounted: false })
      releaseRhwpEngine()
    },
  }
}
