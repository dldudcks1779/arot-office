import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { normalizeLang, type Lang } from '@genoffice/i18n'
import {
  createMobileSessionController,
  type ActiveDocState,
  type UnsavedSwitchChoice,
} from '@genoffice/mobile-bridge/session-state'
import {
  commitMobileSession,
  createMobileClient,
  createTauriMobileTransport,
  discardMobileSession,
  isMobileCommandError,
  invokeMobileCommand,
  type HwpBackupEntry,
  type MobileAppPrefs,
  type MobileAppPrefsPatch,
  type MobileClient,
  type MobileDocFormat,
  type MobileDocSession,
  type MobileRestoreTarget,
  type RecentDocEntry,
  type RecoveryEntry,
} from '@genoffice/mobile-bridge/transport'
import { initialDocumentMode, type DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import { useMobileAi } from './ai/useMobileAi'
import { HomeScreen } from './components/HomeScreen'
import { ToastHost, useToast } from './components/Toast'
import { UnsavedModal } from './components/UnsavedModal'
import { PdfExportProgress } from './components/PdfExportProgress'
import { PdfExportResultSheet } from './components/PdfExportResultSheet'
import type {
  EditorDocument,
  EditorHost,
  EditorKind,
  EditorPdfExportResult,
} from './editors/editorKind'
import { findEditorKind, openableExtensions } from './editors/registry'
import { AppVoiceNotices } from './editors/voice/home/HomeVoiceNotes'
import { homeActErrorKeyOf } from './home/actions'
import { confirmEditorOn } from './home/editorGate'
import { HomeAppLayer } from './home/HomeAppLayer'
import type { HomeHost, UntitledCopy } from './home/homeHost'
import { receiveIncomingDocument } from './home/incoming'
import { ensureLoaded } from './home/prefsStore'
import { MobileLocaleProvider, translateMobile, type MobileStringKey } from './i18n'
import { DEFAULT_PREFS, detectSystemLang, resolveInitialLang } from './settings/defaultPrefs'
import { SettingsContent, SettingsScreen } from './settings/SettingsScreen'
import type { SettingsPageId } from './settings/settingsPages'
import { documentClient, type DocumentLease } from './documentClient'
import { orderRecovery } from './recoveryOrder'
import { BackStackProvider } from './shell/backStack'
import { EditorLayer } from './shell/EditorLayer'
import type { EditorSaveState } from './shell/EditorShell'
import { useViewportLayout } from './shell/useViewportLayout'
import { documentOpenErrorKey } from './editors/docx/read/errors'
import { dismissStartupSplash, readStartupValue, rememberStartupPrefs } from './startup'
import { applyDocumentTheme, useNativeSystemDark } from './theme'

function editorSaveState(saving: boolean, dirty: boolean): EditorSaveState {
  if (saving) return 'saving'
  return dirty ? 'dirty' : 'saved'
}

/** How long the end of a save is waited for after its file was written. */
export const SAVE_RESULT_MS = 2000
/**
 * How long leaving a document waits for its Save As. The system's file picker may never answer: on
 * iOS one that cannot be presented says nothing, on Android one that another request came after.
 */
export const SAVE_AS_WAIT_MS = 10_000

/** Whether `work` ended within `ms`. */
const endsWithin = (work: Promise<unknown>, ms: number): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    const done = () => {
      clearTimeout(timer)
      resolve(true)
    }
    work.then(done, done)
  })
const RECOVERY_IDLE_MS = 2000
const RECOVERY_PERIODIC_MS = 30000

type ScreenView = 'home' | 'editor' | 'settings'

/** A PDF being made (progress overlay) or made and kept in memory (result sheet). */
type PdfFlow =
  | {
      readonly phase: 'making'
      readonly id: number
      /** The opening it is made of. */
      readonly seq: number
      readonly done?: number
      readonly total?: number
    }
  | {
      readonly phase: 'result'
      readonly id: number
      readonly seq: number
      readonly sessionId: string
      readonly fileName: string
      readonly bytes: Uint8Array
      readonly noticeKey?: MobileStringKey
      /** A share or save is on its way. */
      readonly busy: boolean
    }

/** A PDF made of the document that is still open. */
interface MadePdf {
  readonly id: number
  readonly doc: ActiveDocState
  readonly opened: OpenedDocument
  readonly exported: EditorPdfExportResult
}

/** The active document, the kind that opened it and which open it was (the Workspace key). */
interface OpenedDocument {
  readonly kind: EditorKind
  readonly doc: EditorDocument
  readonly seq: number
  readonly lease: DocumentLease
}

export interface MobileAppProps {
  readonly client?: MobileClient
}

export function MobileApp({ client: injectedClient }: MobileAppProps) {
  const {
    client,
    copy: copyForRecovery,
    know: knowSession,
  } = useMemo(
    () => orderRecovery(injectedClient ?? createMobileClient(createTauriMobileTransport())),
    [injectedClient],
  )
  // Publishes data-window and --m-kb on <html> for every screen, not only the editor.
  const viewport = useViewportLayout()
  const windowClassRef = useRef(viewport.windowClass)
  windowClassRef.current = viewport.windowClass

  const [screen, setScreen] = useState<ScreenView>('home')
  // The home's [Settings] tab. 'settings' of ScreenView is the Back screen over an open document.
  const [settingsTabOpen, setSettingsTabOpen] = useState(false)
  // the page the Back screen opens at: the AI panel and [Original backups] go straight to theirs
  const [settingsPage, setSettingsPage] = useState<SettingsPageId>('root')
  const openSettingsOver = useCallback((page: SettingsPageId) => {
    setSettingsPage(page)
    setScreen('settings')
  }, [])
  // The open document was restored in the settings tab: closing it goes back there, once.
  const returnToSettingsTabRef = useRef(false)
  const [startupReady, setStartupReady] = useState(false)
  const [prefs, setPrefs] = useState<MobileAppPrefs>(() => ({
    ...DEFAULT_PREFS,
    lang: detectSystemLang(),
  }))
  const [recentDocs, setRecentDocs] = useState<RecentDocEntry[]>([])
  const [recoveryEntries, setRecoveryEntries] = useState<RecoveryEntry[]>([])
  const [interruptedSafWrite, setInterruptedSafWrite] = useState(false)
  const [backups, setBackups] = useState<HwpBackupEntry[]>([])
  const [permissionDeniedRecentId, setPermissionDeniedRecentId] = useState<string | null>(null)

  const [activeDoc, setActiveDoc] = useState<ActiveDocState | null>(null)
  const [mode, setMode] = useState<DocumentMode>('view')
  const [openedDoc, setOpenedDoc] = useState<OpenedDocument | null>(null)
  const openedDocRef = useRef<OpenedDocument | null>(null)
  const openSeqRef = useRef(0)
  /** The opening whose [Done] is saving. */
  const doneRef = useRef<number | null>(null)
  // Bumped on every content change the document reports: restarts the recovery idle timer.
  const [contentVersion, setContentVersion] = useState(0)
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null)
  const { toast, showToast, dismissToast } = useToast()
  /** The opening whose save is under way. */
  const [savingSeq, setSavingSeq] = useState<number | null>(null)
  const saveAsNoticeFor = useRef<number | null>(null)

  const [unsavedPromptDoc, setUnsavedPromptDoc] = useState<string | null>(null)
  const unsavedResolverRef = useRef<((choice: UnsavedSwitchChoice) => void) | null>(null)

  const lang: Lang = normalizeLang(prefs.lang)
  const langRef = useRef(lang)
  langRef.current = lang

  const modeRef = useRef(mode)
  modeRef.current = mode
  const activeDocRef = useRef(activeDoc)
  activeDocRef.current = activeDoc

  const canEditActive =
    activeDoc && openedDoc
      ? !activeDoc.encrypted &&
        !activeDoc.distribution &&
        openedDoc.kind.editable &&
        openedDoc.doc.editable !== false
      : false

  /** Tells once per opening that a received file saves to a new file ([Edit] or the AI). */
  function noticeSaveAsReceived(doc: ActiveDocState | null, opened: OpenedDocument | null) {
    if (
      doc &&
      opened &&
      !doc.isUntitled &&
      (!doc.session.writable || doc.session.ephemeral) &&
      saveAsNoticeFor.current !== opened.seq
    ) {
      saveAsNoticeFor.current = opened.seq
      showToast(translateMobile(langRef.current, 'homeRunSaveAsReceived'))
    }
  }

  function enterEdit() {
    if (!activeDoc || !openedDoc || !canEditActive) return
    noticeSaveAsReceived(activeDoc, openedDoc)
    setMode('edit')
  }

  const ai = useMobileAi({
    client,
    aiEnabled: prefs.aiEnabled,
    // the AI edits whatever [Edit] edits; a received file then saves to a new file
    canMutate: canEditActive,
    getActiveDoc: () => activeDocRef.current,
    getOpenedDocument: () => openedDocRef.current?.doc ?? null,
    getAiEditing: () => openedDocRef.current?.kind.aiEditing,
    getMode: () => modeRef.current,
    setModeEdit: () => {
      noticeSaveAsReceived(activeDocRef.current, openedDocRef.current)
      setMode('edit')
      modeRef.current = 'edit'
    },
    getLang: () => langRef.current,
    openSettings: () => openSettingsOver('ai'),
    showNotice: (message, action) => showToast(action ? { message, action } : message),
  })
  const { refreshAiState, resetForDocument: resetAiForDocument } = ai

  const nativeSystemDark = useNativeSystemDark()

  useLayoutEffect(() => {
    if (!startupReady) return
    applyDocumentTheme(document, prefs.theme, nativeSystemDark)
    dismissStartupSplash(document)
  }, [startupReady, prefs.theme, nativeSystemDark])

  // Resolves after the first home render is committed: the home layer registers its gates and
  // dialogs in its own effects, which run before this one. A received document waits for it,
  // or a gate (an editor that is off) would find no dialog to ask with.
  const homeShownRef = useRef<{ resolve: () => void; promise: Promise<void> } | null>(null)
  if (!homeShownRef.current) {
    let resolve = () => {}
    const promise = new Promise<void>((r) => {
      resolve = r
    })
    homeShownRef.current = { resolve, promise }
  }
  useEffect(() => {
    if (startupReady) homeShownRef.current?.resolve()
  }, [startupReady])

  const homeDataSeqRef = useRef(0)
  const refreshHomeData = useCallback(
    async (initial = false) => {
      const seq = ++homeDataSeqRef.current
      const recentRead = client.listRecentDocs()
      const recentReady = (
        initial ? readStartupValue(recentRead) : recentRead.catch(() => null)
      ).then((recent) => {
        if (seq === homeDataSeqRef.current) setRecentDocs(recent ?? [])
      })
      const otherLists = Promise.all([
        client.recoveryList().catch(() => []),
        client.hwpBackupList().catch(() => []),
      ]).then(([recovery, bk]) => {
        if (seq !== homeDataSeqRef.current) return
        setRecoveryEntries(recovery)
        setBackups(bk)
      })
      if (initial) await recentReady
      else await Promise.all([recentReady, otherLists])
    },
    [client],
  )

  const requestUnsavedChoice = useCallback(
    async (doc: ActiveDocState): Promise<UnsavedSwitchChoice> => {
      return new Promise((resolve) => {
        unsavedResolverRef.current = resolve
        setUnsavedPromptDoc(doc.session.name)
      })
    },
    [],
  )

  const resolveUnsavedChoice = useCallback((choice: UnsavedSwitchChoice) => {
    setUnsavedPromptDoc(null)
    const resolver = unsavedResolverRef.current
    unsavedResolverRef.current = null
    resolver?.(choice)
  }, [])

  const savesRef = useRef(new Set<Promise<unknown>>())
  const savesAsRef = useRef(new Set<Promise<unknown>>())
  /** Of those, what was waited for in vain. */
  const gaveUpRef = useRef(new WeakSet<Promise<unknown>>())
  const writeRecoveryRef = useRef<() => Promise<void>>(async () => {})
  /** The recovery copy the open document came from: it stays until that document is in a file. */
  const restoredFromRef = useRef<{ seq: number; docKey: string } | null>(null)
  const saveDocumentInternal = useCallback(
    async (doc: ActiveDocState, forceSaveAs = false): Promise<boolean> => {
      // a kind without saving does not save
      const opening = openSeqRef.current
      const run = openedDocRef.current?.doc.save?.(doc, forceSaveAs)
      if (!run) return false
      savesRef.current.add(run)
      let saved: boolean
      try {
        saved = await run
      } finally {
        savesRef.current.delete(run)
      }
      const now = sessionControllerRef.current?.getActive()
      // a copy begun while the save was ending would stay behind a document that has it all
      if (saved && openSeqRef.current === opening && now && !now.dirty) {
        void client.recoveryDiscard(doc.session.docKey).catch(() => {})
        const restored = restoredFromRef.current
        if (restored?.seq === opening) {
          restoredFromRef.current = null
          await client.recoveryDiscard(restored.docKey).catch(() => {})
        }
      }
      return saved
    },
    [client],
  )

  /** Saves the active document and keeps the app bar's save state in step. */
  const runSave = useCallback(
    async (doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean> => {
      const opening = openSeqRef.current
      setSavingSeq(opening)
      try {
        return await saveDocumentInternal(doc, forceSaveAs)
      } finally {
        setSavingSeq((seq) => (seq === opening ? null : seq))
      }
    },
    [saveDocumentInternal],
  )

  /** [완료]: write the original only when there are changes, then go back to view mode. */
  const handleDone = useCallback(async () => {
    const doc = activeDocRef.current
    const opening = openSeqRef.current
    if (doc?.dirty) {
      // pressed again while its save is written: not another save
      if (doneRef.current === opening) return
      doneRef.current = opening
      try {
        const ok = await runSave(doc, false)
        if (!ok) return
      } finally {
        if (doneRef.current === opening) doneRef.current = null
      }
    }
    // the save may have ended after another document was opened
    if (openSeqRef.current !== opening) return
    setMode('view')
  }, [runSave])

  const saveDocumentRef = useRef(saveDocumentInternal)
  saveDocumentRef.current = saveDocumentInternal

  /**
   * What a document is not left before: the writes a lost one has begun, and a Save As, whose end
   * would put the new file in the place of the document that opened meanwhile.
   */
  const settleWrites = useCallback(async () => {
    const awaited = () => [...savesAsRef.current].filter((work) => !gaveUpRef.current.has(work))
    if (awaited().length > 0) showToast(translateMobile(langRef.current, 'saveStateSaving'))
    for (let works = awaited(); works.length > 0; works = awaited()) {
      if (!(await endsWithin(Promise.allSettled(works), SAVE_AS_WAIT_MS))) {
        for (const work of works) gaveUpRef.current.add(work)
        continue
      }
      // and its editor has taken the result over, unless that does not come
      await endsWithin(Promise.allSettled([...savesRef.current]), SAVE_RESULT_MS)
    }
    const doc = openedDocRef.current?.doc
    if (!doc?.lost?.()) return
    const settled = Promise.resolve(doc.settled?.())
    if (savesAsRef.current.size > 0) await endsWithin(settled, SAVE_RESULT_MS)
    else await settled
  }, [showToast])

  /**
   * Once no Save As is under way. A late one still takes the active place on the native side; until
   * then the document that was left stays in it, and the one that is open in the other place.
   */
  const afterSavesAs = useCallback(
    (run: () => void) => {
      const late = [...savesAsRef.current]
      if (late.length === 0) {
        run()
        return
      }
      void Promise.allSettled(late).then((results) => {
        run()
        const open = sessionControllerRef.current?.getActive()?.session.sessionId
        for (const result of results) {
          const saved = result.status === 'fulfilled' ? (result.value as MobileDocSession) : null
          if (!saved?.sessionId || saved.sessionId === open) continue
          void discardMobileSession(client, saved.sessionId).catch(() => {})
        }
        // it deleted the copy of its document, which may be open again
        void writeRecoveryRef.current()
      })
    },
    [client],
  )

  const sessionControllerRef = useRef<ReturnType<typeof createMobileSessionController> | null>(null)
  if (!sessionControllerRef.current) {
    sessionControllerRef.current = createMobileSessionController({
      confirmUnsavedSwitch: async (current) => {
        const doc = openedDocRef.current?.doc
        if (!doc?.lost?.()) {
          const choice = await requestUnsavedChoice(current)
          await settleWrites()
          return choice
        }
        await settleWrites()
        return doc.hasVolatileRecovery?.() ? requestUnsavedChoice(current) : 'discard'
      },
      saveCurrentDocument: (current) => saveDocumentRef.current(current, false),
      discardRecovery: async (docKey) => {
        const doc = openedDocRef.current?.doc
        if (doc?.lost?.()) return
        doc?.dropRecovery?.()
        await client.recoveryDiscard(docKey).catch(() => {})
      },
      onResetAiMemory: (_prev, nextDocKey) => {
        resetAiForDocument(nextDocKey)
      },
      onSessionChanged: (next) => {
        setActiveDoc(next)
      },
    })
  }

  /** Refusal of a file whose format no registered editor opens (spec: open gate). */
  const notifyNotOpenable = useCallback(
    (error?: unknown) => {
      const key = documentOpenErrorKey(error) ?? 'formatNotOpenable'
      showToast({ message: translateMobile(langRef.current, key), tone: 'error' })
    },
    [showToast],
  )

  const openLoadedSessionRef = useRef<(session: MobileDocSession) => Promise<boolean>>(
    async () => false,
  )

  const reopenLostRef = useRef<() => Promise<void>>(async () => {})

  /**
   * What App lends an open document (reads the latest state through refs). What it says about itself
   * counts only while it is the open one: a save may end after another document was opened.
   */
  const editorHostOf = useCallback(
    (opening: number, client: MobileClient): EditorHost => ({
      client,
      markDirty: (dirty) => {
        if (openSeqRef.current !== opening) return
        const before = sessionControllerRef.current?.getActive()
        sessionControllerRef.current?.markDirty(dirty)
        // undone back to what the file holds: the copy of the undone changes is not an unsaved
        // document any more. A document that was lost keeps its copy.
        if (dirty || !before?.dirty || openedDocRef.current?.doc.lost?.()) return
        void client.recoveryDiscard(before.session.docKey).catch(() => {})
      },
      updateSession: (meta) => {
        knowSession(meta.session)
        if (openSeqRef.current === opening)
          sessionControllerRef.current?.updateSessionMetadata(meta)
      },
      setNotice: (text) => {
        if (openSeqRef.current === opening) setNoticeBanner(text)
      },
      showToast: (input) => showToast(input),
      dismissToast: (id) => {
        if (openSeqRef.current === opening) dismissToast(id)
      },
      contentChanged: () => {
        if (openSeqRef.current === opening) setContentVersion((version) => version + 1)
      },
      refreshHome: () => refreshHomeData(),
      openSession: async (session) => {
        await openLoadedSessionRef.current(session)
      },
      reopen: () => reopenLostRef.current(),
      translate: (key, params) => translateMobile(langRef.current, key, params),
      windowClass: () => windowClassRef.current,
    }),
    [dismissToast, knowSession, refreshHomeData, showToast],
  )

  const openLoadedSession = useCallback(
    async (
      session: MobileDocSession,
      options?: {
        isUntitled?: boolean
        recoveryBytesBase64?: string
        returnToSettingsTab?: boolean
        /** Only in place of this opening (a lost document opened again). */
        replaces?: number
        /** Jump target when opened from multi-document folder search. */
        initialLocation?: DocumentJumpTarget
      },
    ): Promise<boolean> => {
      const gone = () =>
        options?.replaces !== undefined &&
        (openSeqRef.current !== options.replaces || !openedDocRef.current)
      knowSession(session)
      const controller = sessionControllerRef.current!
      const discardStaged = () => {
        // a lost document is opened again in its own session, which it keeps when that fails
        if (session.sessionId === activeDocRef.current?.session.sessionId) return
        void discardMobileSession(client, session.sessionId).catch(() => {})
      }
      const kind = findEditorKind(session.format)
      if (!kind) {
        discardStaged()
        notifyNotOpenable()
        return false
      }
      if (!(await confirmEditorOn(kind, client))) {
        discardStaged()
        return false
      }
      const isUntitled =
        options?.isUntitled ?? (!session.writable && !session.ephemeral && !session.uriHint)

      const lease: DocumentLease = { ended: false }
      const docClient = documentClient(client, lease, savesAsRef.current)
      let opened: Awaited<ReturnType<EditorKind['open']>>
      try {
        opened = await kind.open({
          session,
          client: docClient,
          isUntitled,
          lang: langRef.current,
          recoveryBytesBase64: options?.recoveryBytesBase64,
          initialLocation: options?.initialLocation,
        })
      } catch (err) {
        discardStaged()
        // the editor asked something while opening (e.g. a password) and the user cancelled
        if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return false
        throw err
      }

      await openedDocRef.current?.doc.changesKnown?.()
      await settleWrites()
      const outcome = gone()
        ? { switched: false }
        : await controller.switchTo(async () => {
            await settleWrites()
            if (gone()) return null
            // from here on the document before this one has nothing more to say
            openSeqRef.current += 1
            if (openedDocRef.current) openedDocRef.current.lease.ended = true
            return {
              session,
              encrypted: opened.encrypted,
              distribution: opened.distribution,
              trackingDropped: opened.trackingDropped,
              isUntitled,
            }
          })
      if (!outcome.switched) {
        opened.discard?.()
        discardStaged()
        return false
      }
      const seq = openSeqRef.current
      afterSavesAs(() => {
        const now = controller.getActive()
        if (openSeqRef.current !== seq || !now) return
        void commitMobileSession(client, now.session.sessionId).catch(() => {})
      })
      openedDocRef.current?.doc.dispose?.()
      const next: OpenedDocument = {
        kind,
        doc: opened.start(editorHostOf(seq, docClient)),
        seq,
        lease,
      }
      openedDocRef.current = next
      setOpenedDoc(next)
      // a read-only kind or document opens in view mode, even when untitled
      setMode(
        kind.editable && next.doc.editable !== false && !next.doc.opensInView
          ? initialDocumentMode({ isUntitled })
          : 'view',
      )
      setNoticeBanner(opened.noticeKey ? translateMobile(langRef.current, opened.noticeKey) : null)
      setScreen('editor')
      setSettingsTabOpen(false)
      returnToSettingsTabRef.current = options?.returnToSettingsTab ?? false
      await refreshHomeData()
      return true
    },
    [
      afterSavesAs,
      client,
      editorHostOf,
      knowSession,
      notifyNotOpenable,
      refreshHomeData,
      settleWrites,
    ],
  )
  openLoadedSessionRef.current = openLoadedSession

  /** Opens these bytes as a new document that is in no file yet. */
  const openUntitledCopy = useCallback(
    async ({ format, name, bytesBase64 }: UntitledCopy): Promise<boolean> => {
      const kind = findEditorKind(format)
      if (!kind) {
        notifyNotOpenable()
        return false
      }
      const session = await client.createUntitledSession(kind.recoveryFormat(format))
      const switched = await openLoadedSession(
        { ...session, name },
        { isUntitled: true, recoveryBytesBase64: bytesBase64 },
      )
      if (switched) sessionControllerRef.current?.markDirty(true)
      return switched
    },
    [client, notifyNotOpenable, openLoadedSession],
  )

  // Initial load + external Share-In / Open-With intent check.
  useEffect(() => {
    let mounted = true
    const initialPrefs = readStartupValue(client.getAppPrefs())
    const prefsReady = Promise.all([initialPrefs, ensureLoaded(client, initialPrefs)]).then(
      ([loadedPrefs]) => {
        if (!mounted || !loadedPrefs) return
        const resolvedLang = resolveInitialLang(loadedPrefs.lang)
        langRef.current = resolvedLang
        setPrefs({ ...loadedPrefs, lang: resolvedLang })
        rememberStartupPrefs(loadedPrefs.theme, resolvedLang)
      },
    )
    void Promise.all([prefsReady, refreshHomeData(true)]).then(() => {
      if (mounted) setStartupReady(true)
    })
    void (async () => {
      void refreshAiState()
      if (client.transport) {
        void invokeMobileCommand<boolean>(client.transport, 'mobile_home_interrupted_saf_write')
          .then((interrupted) => {
            if (mounted) setInterruptedSafWrite(interrupted === true)
          })
          .catch(() => {})
      }
      await Promise.all([
        prefsReady,
        // the open gate: only the registered editors' formats open
        client.setOpenableExtensions(openableExtensions()).catch(() => {}),
      ])
      if (!mounted) return
      await homeShownRef.current?.promise
      if (!mounted) return

      await receiveIncomingDocument(
        client,
        (session) => openLoadedSession(session, { isUntitled: false }),
        (key) => showToast({ message: translateMobile(langRef.current, key), tone: 'error' }),
        (text) => openUntitledCopy({ format: 'md', ...text }),
      )
    })()
    return () => {
      mounted = false
    }
  }, [client, openLoadedSession, openUntitledCopy, refreshAiState, refreshHomeData, showToast])

  // Write recovery copy on idle, periodic tick, and backgrounding. A running AI request goes on
  // while another app is in front; a connection the system cuts shows the usual notice with [Retry].
  const writeRecoveryNow = useCallback(async () => {
    const doc = activeDocRef.current
    if (!doc || !doc.dirty || doc.encrypted || doc.distribution) return
    const opened = openedDocRef.current
    // a kind without a recovery copy writes none
    if (!opened?.doc.writeRecovery) return
    await copyForRecovery(opened.seq, doc.session.docKey, async () => {
      const now = sessionControllerRef.current?.getActive()
      // still the document, and still changed, when it is made once more
      if (openedDocRef.current !== opened || !now?.dirty) return
      await opened.doc.writeRecovery?.(now)
    })
  }, [copyForRecovery])
  writeRecoveryRef.current = writeRecoveryNow

  useEffect(() => {
    if (!activeDoc?.dirty) return
    const idleTimer = setTimeout(() => {
      void writeRecoveryNow()
    }, RECOVERY_IDLE_MS)
    const periodic = setInterval(() => {
      void writeRecoveryNow()
    }, RECOVERY_PERIODIC_MS)
    return () => {
      clearTimeout(idleTimer)
      clearInterval(periodic)
    }
  }, [activeDoc?.dirty, contentVersion, writeRecoveryNow])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void writeRecoveryNow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [writeRecoveryNow])

  const handleCreateNew = useCallback(
    async (format: MobileDocFormat) => {
      const session = await client.createUntitledSession(format)
      await openLoadedSession(session, { isUntitled: true })
    },
    [client, openLoadedSession],
  )

  const openSettingsFromHome = useCallback(() => {
    void refreshAiState()
    void refreshHomeData()
    openSettingsOver('root')
  }, [openSettingsOver, refreshAiState, refreshHomeData])

  const openSettingsTab = useCallback(() => {
    void refreshAiState()
    void refreshHomeData()
    setSettingsTabOpen(true)
  }, [refreshAiState, refreshHomeData])

  /** What the home's tabs and sheets (T6, T3) may ask of the app. */
  const homeHost = useMemo<HomeHost>(
    () => ({
      client,
      openSession: async (session, options) => {
        await openLoadedSession(session, { initialLocation: options?.initialLocation })
      },
      createNew: (format) => handleCreateNew(format),
      showToast: (input) => showToast(input),
      dismissToast,
      refreshHome: refreshHomeData,
      openSettings: openSettingsFromHome,
      openUntitledCopy,
    }),
    [
      client,
      dismissToast,
      handleCreateNew,
      openLoadedSession,
      openSettingsFromHome,
      openUntitledCopy,
      refreshHomeData,
      showToast,
    ],
  )

  const notifyOpenFailure = useCallback(
    (source: 'pickOpenFile' | 'openRecent' | 'restoreRecovery', err: unknown) => {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      const known = documentOpenErrorKey(err)
      const key =
        known ??
        (source === 'pickOpenFile' && isMobileCommandError(err) && err.code === 'PERMISSION_DENIED'
          ? 'recentPermissionExpired'
          : 'incomingOpenFailed')
      console.error(
        `[mobile open] ${source} failed`,
        isMobileCommandError(err)
          ? { code: err.code, messageKey: err.messageKey }
          : { name: err instanceof Error ? err.name : typeof err },
      )
      showToast({ message: translateMobile(langRef.current, key), tone: 'error' })
    },
    [showToast],
  )

  const handlePickOpenFile = useCallback(async () => {
    try {
      const session = await client.pickOpenFile(openableExtensions())
      setPermissionDeniedRecentId(null)
      await openLoadedSession(session, { isUntitled: false })
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'USER_CANCELLED') return
      if (documentOpenErrorKey(err)) {
        notifyNotOpenable(err)
        return
      }
      notifyOpenFailure('pickOpenFile', err)
    }
  }, [client, notifyNotOpenable, notifyOpenFailure, openLoadedSession])

  const handleOpenRecent = useCallback(
    async (entry: RecentDocEntry) => {
      try {
        const session = await client.openRecentDoc(entry.id)
        setPermissionDeniedRecentId(null)
        await openLoadedSession(session, { isUntitled: false })
      } catch (err) {
        if (isMobileCommandError(err) && err.code === 'PERMISSION_DENIED') {
          setPermissionDeniedRecentId(entry.id)
          return
        }
        if (documentOpenErrorKey(err)) {
          notifyNotOpenable(err)
          return
        }
        notifyOpenFailure('openRecent', err)
      }
    },
    [client, notifyNotOpenable, notifyOpenFailure, openLoadedSession],
  )

  const handleRemoveRecent = useCallback(
    async (id: string) => {
      await client.removeRecentDoc(id).catch(() => {})
      setPermissionDeniedRecentId((prev) => (prev === id ? null : prev))
      await refreshHomeData()
    },
    [client, refreshHomeData],
  )

  const handleRestoreRecovery = useCallback(
    async (entry: RecoveryEntry) => {
      try {
        const bytesBase64 = await client.recoveryRead(entry.docKey)
        const kind = findEditorKind(entry.format)
        if (!kind) {
          notifyNotOpenable()
          return
        }
        const session = await client.createUntitledSession(kind.recoveryFormat(entry.format))
        const switched = await openLoadedSession(
          { ...session, name: entry.title },
          { isUntitled: true, recoveryBytesBase64: bytesBase64 },
        )
        if (switched) {
          restoredFromRef.current = { seq: openSeqRef.current, docKey: entry.docKey }
          sessionControllerRef.current?.markDirty(true)
        }
      } catch (err) {
        if (documentOpenErrorKey(err)) {
          notifyNotOpenable(err)
          return
        }
        notifyOpenFailure('restoreRecovery', err)
      }
    },
    [client, notifyNotOpenable, notifyOpenFailure, openLoadedSession],
  )

  const handleDiscardRecovery = useCallback(
    async (docKey: string) => {
      await client.recoveryDiscard(docKey).catch(() => {})
      await refreshHomeData()
    },
    [client, refreshHomeData],
  )

  const handleBackFromEditor = useCallback(
    async (opening = openedDocRef.current?.seq) => {
      // what is asked and waited for on the way may end after another document was opened
      const stillOpen = () =>
        openedDocRef.current?.seq === opening && openSeqRef.current === opening
      await settleWrites()
      if (!stillOpen()) return
      const closingSessionId = sessionControllerRef.current!.getActive()?.session.sessionId ?? null
      const outcome = await sessionControllerRef.current!.closeActive(stillOpen)
      if (outcome.switched) {
        if (closingSessionId) {
          afterSavesAs(() => {
            void discardMobileSession(client, closingSessionId).catch(() => {})
          })
        }
        if (openedDocRef.current) openedDocRef.current.lease.ended = true
        openedDocRef.current?.doc.dispose?.()
        openedDocRef.current = null
        setOpenedDoc(null)
        setScreen('home')
        setNoticeBanner(null)
        if (returnToSettingsTabRef.current) {
          returnToSettingsTabRef.current = false
          openSettingsTab()
        } else {
          await refreshHomeData()
        }
      }
    },
    [afterSavesAs, client, openSettingsTab, refreshHomeData, settleWrites],
  )

  reopenLostRef.current = async () => {
    const lost = openedDocRef.current
    if (!lost?.doc.lost?.()) return
    await settleWrites()
    if (lost.doc.hasVolatileRecovery?.()) return
    const doc = sessionControllerRef.current!.getActive()
    if (!doc || openedDocRef.current !== lost) return
    const { docKey } = doc.session
    const atHome =
      doc.isUntitled ||
      (doc.dirty &&
        (await client
          .recoveryList()
          .then((entries) => entries.some((entry) => entry.docKey === docKey))
          .catch(() => true)))
    if (openedDocRef.current !== lost) return
    if (atHome) {
      // the home asks what is to become of a recovery copy
      await handleBackFromEditor(lost.seq)
      return
    }
    try {
      await openLoadedSession(doc.session, {
        isUntitled: false,
        replaces: lost.seq,
        // the same document: closing it goes where it would have gone
        returnToSettingsTab: returnToSettingsTabRef.current,
      })
    } catch {
      showToast({ message: translateMobile(langRef.current, 'incomingOpenFailed'), tone: 'error' })
    }
  }

  const handleShare = useCallback(async () => {
    const doc = activeDocRef.current
    if (!doc) return
    await openedDocRef.current?.doc.share(doc)
  }, [])

  /** The flow under way, so a late end of an earlier one changes nothing. */
  const pdfFlowIdRef = useRef(0)
  const pdfFlowRef = useRef<PdfFlow | null>(null)
  /**
   * Set from the start of [인쇄] or [PDF로 내보내기] until its last await settles. The progress
   * overlay ends before the print bytes (up to 32 MB) are sent, so the flow alone cannot stop a
   * second tap from building and sending again.
   */
  const pdfBusyRef = useRef(false)
  const [pdfFlow, setPdfFlowState] = useState<PdfFlow | null>(null)
  const setPdfFlow = useCallback((next: PdfFlow | null) => {
    pdfFlowRef.current = next
    setPdfFlowState(next)
  }, [])
  /** Changes the flow only while it is still the one with this id. */
  const updatePdfFlow = useCallback(
    (id: number, change: (flow: PdfFlow) => PdfFlow | null) => {
      const flow = pdfFlowRef.current
      if (!flow || flow.id !== id) return
      setPdfFlow(change(flow))
    },
    [setPdfFlow],
  )

  // Closing or switching the document drops its PDF (and closes the sheet).
  const openedSeq = openedDoc?.seq ?? null
  useEffect(() => {
    const flow = pdfFlowRef.current
    if (flow && flow.seq !== openedSeq) setPdfFlow(null)
  }, [openedSeq, setPdfFlow])

  const pdfErrorToast = useCallback(
    (err: unknown, fallback: MobileStringKey): void => {
      let key: MobileStringKey = fallback
      if (isMobileCommandError(err)) {
        if (err.code === 'USER_CANCELLED') return
        if (err.code === 'PASSWORD_PROTECTED') key = 'homePrintProtected'
        else if (err.messageKey === 'mobile.print.tooLarge') key = 'homePrintTooLarge'
      }
      showToast({ message: translateMobile(langRef.current, key), tone: 'error' })
    },
    [showToast],
  )

  /**
   * Makes the open document's PDF under the progress overlay. Resolves with what was made, or
   * null when nothing is left to do (refused, failed, nothing made, or the document changed).
   */
  const makePdf = useCallback(
    async (target: 'print' | 'share'): Promise<MadePdf | null> => {
      const doc = activeDocRef.current
      const opened = openedDocRef.current
      if (!doc || !opened?.doc.exportPdf || pdfFlowRef.current) return null
      if (doc.encrypted || doc.distribution) {
        showToast({
          message: translateMobile(langRef.current, 'homePrintProtected'),
          tone: 'error',
        })
        return null
      }
      pdfFlowIdRef.current += 1
      const id = pdfFlowIdRef.current
      setPdfFlow({ phase: 'making', id, seq: opened.seq })
      let exported: EditorPdfExportResult | null
      try {
        exported = await opened.doc.exportPdf(doc, target, {
          onProgress: (done, total) =>
            updatePdfFlow(id, (flow) =>
              flow.phase === 'making' ? { ...flow, done, total } : flow,
            ),
        })
      } catch (err) {
        updatePdfFlow(id, () => null)
        if (openedDocRef.current === opened) pdfErrorToast(err, 'homePdfExportFailed')
        return null
      }
      // read again: the await above may have ended or replaced the flow
      const now = pdfFlowRef.current as PdfFlow | null
      const current = now?.id === id && openedDocRef.current === opened
      if (!current || !exported) {
        updatePdfFlow(id, () => null)
        return null
      }
      return { id, doc, opened, exported }
    },
    [pdfErrorToast, setPdfFlow, showToast, updatePdfFlow],
  )

  /** [PDF로 내보내기]: make the PDF, then offer [Share] and [Save] in the result sheet. */
  const runPdfExport = useCallback(async () => {
    if (pdfBusyRef.current) return
    pdfBusyRef.current = true
    try {
      const made = await makePdf('share')
      if (!made) return
      const { id, doc, opened, exported } = made
      if (exported.kind === 'session-original') {
        updatePdfFlow(id, () => null)
        try {
          await opened.doc.share(doc)
        } catch (err) {
          pdfErrorToast(err, 'homePdfShareFailed')
        }
        return
      }
      try {
        const { pdfSuggestedName } = await import('@genoffice/mobile-bridge/print')
        updatePdfFlow(id, () => ({
          phase: 'result',
          id,
          seq: opened.seq,
          sessionId: doc.session.sessionId,
          fileName: pdfSuggestedName(exported.fileName),
          bytes: exported.bytes,
          noticeKey: exported.noticeKey,
          busy: false,
        }))
      } catch (err) {
        updatePdfFlow(id, () => null)
        pdfErrorToast(err, 'homePdfExportFailed')
      }
    } finally {
      pdfBusyRef.current = false
    }
  }, [makePdf, pdfErrorToast, updatePdfFlow])

  /** [Share] or [Save] of the result sheet; the sheet stays open either way. */
  const sendPdf = useCallback(
    async (how: 'share' | 'save') => {
      const flow = pdfFlowRef.current
      if (!flow || flow.phase !== 'result' || flow.busy) return
      const { id } = flow
      updatePdfFlow(id, (now) => (now.phase === 'result' ? { ...now, busy: true } : now))
      // every send stages the bytes again
      const params = {
        sessionId: flow.sessionId,
        suggestedName: flow.fileName,
        bytes: flow.bytes,
      }
      try {
        const printBridge = await import('@genoffice/mobile-bridge/print')
        if (how === 'share') {
          await printBridge.sharePdfBytes(client, params)
        } else {
          const name = await printBridge.savePdfBytes(client, params)
          if (pdfFlowRef.current?.id === id) {
            showToast(translateMobile(langRef.current, 'homePdfSaved', { name }))
          }
        }
      } catch (err) {
        if (pdfFlowRef.current?.id === id) {
          pdfErrorToast(err, how === 'share' ? 'homePdfShareFailed' : 'homePdfSaveFailed')
        }
      } finally {
        updatePdfFlow(id, (now) => (now.phase === 'result' ? { ...now, busy: false } : now))
      }
    },
    [client, pdfErrorToast, showToast, updatePdfFlow],
  )

  /** [인쇄]: make the PDF under the same overlay, then open the system print dialog. */
  const runPdfPrint = useCallback(async () => {
    if (pdfBusyRef.current) return
    pdfBusyRef.current = true
    try {
      const made = await makePdf('print')
      if (!made) return
      const { id, doc, exported } = made
      updatePdfFlow(id, () => null)
      try {
        const printBridge = await import('@genoffice/mobile-bridge/print')
        if (exported.kind === 'session-original') {
          await printBridge.printSessionPdf(client, doc.session.sessionId)
          return
        }
        await printBridge.printPdfBytes(client, {
          sessionId: doc.session.sessionId,
          suggestedName: exported.fileName,
          bytes: exported.bytes,
        })
        if (exported.noticeKey) {
          showToast(translateMobile(langRef.current, exported.noticeKey))
        }
      } catch (err) {
        pdfErrorToast(err, 'homePrintFailed')
      }
    } finally {
      // held until the print call settles: the overlay is gone while the bytes are sent
      pdfBusyRef.current = false
    }
  }, [client, makePdf, pdfErrorToast, showToast, updatePdfFlow])

  const handleUpdatePrefs = useCallback(
    async (patch: MobileAppPrefsPatch) => {
      const updated = await client.setAppPrefs(patch)
      const resolvedLang = resolveInitialLang(updated.lang)
      langRef.current = resolvedLang
      setPrefs({ ...updated, lang: resolvedLang })
      rememberStartupPrefs(updated.theme, resolvedLang)
    },
    [client],
  )

  /** A backup action that failed; a cancelled file picker says nothing. */
  const notifyBackupError = (err: unknown) => {
    const key = homeActErrorKeyOf(err)
    if (key) showToast({ message: translateMobile(langRef.current, key), tone: 'error' })
  }

  const handleRestoreBackup = async (
    backupId: string,
    target: MobileRestoreTarget,
    returnToSettingsTab: boolean,
  ) => {
    try {
      const res = await client.hwpBackupRestore(backupId, target)
      await refreshHomeData()
      if (res.session) {
        await openLoadedSession(res.session, { isUntitled: false, returnToSettingsTab })
      }
    } catch (err) {
      notifyBackupError(err)
    }
  }

  const settingsProps = {
    prefs,
    ...ai.settingsProps,
    backups,
    onUpdatePrefs: (patch: MobileAppPrefsPatch) => void handleUpdatePrefs(patch),
    onDeleteBackup: async (backupId: string) => {
      try {
        await client.hwpBackupDelete(backupId)
        await refreshHomeData()
      } catch (err) {
        notifyBackupError(err)
      }
    },
    aiSlot: ai.settingsSlot,
  }

  const ActiveWorkspace = openedDoc?.doc.Workspace ?? null
  // only over the document it was made of
  const shownPdfFlow =
    pdfFlow && openedDoc && pdfFlow.seq === openedDoc.seq && screen !== 'home' ? pdfFlow : null

  if (!startupReady) return null

  return (
    <MobileLocaleProvider lang={lang}>
      <BackStackProvider>
        {screen === 'home' && (
          <HomeScreen
            recentDocs={recentDocs}
            recoveryEntries={recoveryEntries}
            interruptedSafWrite={interruptedSafWrite}
            permissionDeniedRecentId={permissionDeniedRecentId}
            defaultHwpFormat={prefs.hwpDefaultFormat}
            onCreateNew={(fmt) => void handleCreateNew(fmt)}
            onOpenFile={() => void handlePickOpenFile()}
            onOpenRecent={(entry) => void handleOpenRecent(entry)}
            onRemoveRecent={(id) => void handleRemoveRecent(id)}
            onRestoreRecovery={(entry) => void handleRestoreRecovery(entry)}
            onDiscardRecovery={(docKey) => void handleDiscardRecovery(docKey)}
            onOpenSettings={openSettingsFromHome}
            settingsTab={{
              open: settingsTabOpen,
              onOpen: openSettingsTab,
              onClose: () => setSettingsTabOpen(false),
              render: (goToRecent) => (
                <SettingsContent
                  {...settingsProps}
                  onReplayGuide={goToRecent}
                  onRestoreBackup={(backupId, target) =>
                    handleRestoreBackup(backupId, target, true)
                  }
                />
              ),
            }}
            host={homeHost}
          />
        )}

        {screen === 'settings' && (
          <SettingsScreen
            {...settingsProps}
            initialPage={settingsPage}
            onBack={() => setScreen(activeDoc ? 'editor' : 'home')}
            onRestoreBackup={(backupId, target) => handleRestoreBackup(backupId, target, false)}
          />
        )}

        {screen !== 'home' && activeDoc && openedDoc && ActiveWorkspace && (
          <EditorLayer key={openedDoc.seq} covered={screen === 'settings'}>
            <ActiveWorkspace
              frame={{
                client,
                docTitle: activeDoc.session.name,
                docFormat: activeDoc.session.format,
                saveState: editorSaveState(savingSeq === openedDoc.seq, activeDoc.dirty),
                mode,
                canEdit: canEditActive,
                aiEnabled:
                  prefs.aiEnabled && openedDoc.kind.hasAi && openedDoc.doc.aiAvailable !== false,
                noticeBanner,
                onDismissNotice: () => setNoticeBanner(null),
                onBack: () => void handleBackFromEditor(),
                onEnterEdit: enterEdit,
                onDone: () => void handleDone(),
                onExitEdit: () => setMode('view'),
                onSave: () => void runSave(activeDoc, false),
                ...(openedDoc.kind.editable && typeof openedDoc.doc.save === 'function'
                  ? { onSaveAs: () => void runSave(activeDoc, true) }
                  : {}),
                onShare: () => void handleShare(),
                ...(typeof openedDoc.doc.exportPdf === 'function'
                  ? {
                      onPrint: () => void runPdfPrint(),
                      ...(activeDoc.session.format !== 'pdf'
                        ? { onExportPdf: () => void runPdfExport() }
                        : {}),
                      ...(openedDoc.doc.exportPdfScope
                        ? { printScope: openedDoc.doc.exportPdfScope }
                        : {}),
                    }
                  : {}),
                onOpenBackups: () => {
                  void refreshHomeData()
                  openSettingsOver('backups')
                },
                aiPanelContent: ai.panel,
                aiPanelHeader: ai.panelHeader,
                aiPanelOpen: ai.panelOpen,
                onAiPanelOpenChange: ai.setPanelOpen,
                aiPanelReturnsFocus: ai.panelReturnsFocus,
                onAiPress: ai.takeSelection,
                aiReview: ai.review,
              }}
              mode={mode}
              canEdit={canEditActive}
              lang={lang}
              theme={prefs.theme}
            />
          </EditorLayer>
        )}

        {shownPdfFlow?.phase === 'making' && (
          <PdfExportProgress done={shownPdfFlow.done} total={shownPdfFlow.total} />
        )}
        {shownPdfFlow?.phase === 'result' && (
          <PdfExportResultSheet
            key={`pdf-export-${shownPdfFlow.id}`}
            fileName={shownPdfFlow.fileName}
            sizeBytes={shownPdfFlow.bytes.byteLength}
            noticeKey={shownPdfFlow.noticeKey}
            busy={shownPdfFlow.busy}
            onShare={() => void sendPdf('share')}
            onSave={() => void sendPdf('save')}
            onClose={() => setPdfFlow(null)}
          />
        )}

        <UnsavedModal
          canSave={!openedDoc?.doc.lost?.()}
          open={unsavedPromptDoc !== null}
          docTitle={unsavedPromptDoc ?? ''}
          onChoice={resolveUnsavedChoice}
        />
        <HomeAppLayer
          host={homeHost}
          screen={screen}
          settingsTabOpen={settingsTabOpen}
          activeDoc={activeDoc}
          mode={mode}
        />
        <AppVoiceNotices host={homeHost} screen={screen} />
        <ToastHost toast={toast} onDismiss={dismissToast} />
      </BackStackProvider>
    </MobileLocaleProvider>
  )
}
