// The T6 app layer, drawn once by App above every screen: it puts the home runtime in place, asks
// before a file opens in an editor that is off, takes files other apps send while the app runs,
// shows the receive screen, the read-only strip with [Edit a copy], the first-run guide, "what's
// new" once after an update, a newer version in the store, and the first-use tips
// (spec 3.8–3.10, 3.12–3.14).
import { useCallback, useEffect, useRef, useState } from 'react'
import { checkAppUpdate, type IncomingBatch } from '@genoffice/mobile-bridge/home'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { EditorKind } from '../editors/editorKind'
import { useMobileLocale } from '../i18n'
import { useAppInfo } from '../settings/sections/settingsHooks'
import { editorLabel } from '../settings/sections/homeSettingsModel'
import { HomeConfirmDialog } from './actions'
import {
  isRecording,
  runAppUpdate,
  shouldTellOnHome,
  updateNoticeKey,
  updateToast,
} from './appUpdate'
import { setEditorOffHandler } from './editorGate'
import {
  markWhatsNewSeen,
  WHATS_NEW_ENTRIES,
  whatsNewToShow,
  type WhatsNewEntry,
} from './help/whatsNew'
import { WhatsNewSheet } from './help/WhatsNewSheet'
import type { HomeHost } from './homeHost'
import { setActiveDocKey, setHomeRuntime } from './homeRuntime'
import {
  incomingStartup,
  subscribeIncomingBatches,
  subscribeIncomingShortcut,
  receiveIncomingDocument,
  takePendingShortcut,
  takeQueuedIncomingBatch,
  type IncomingStartup,
} from './incoming'
import { FirstRunOverlay } from './layer/FirstRunOverlay'
import { OpeningOverlay } from './layer/OpeningOverlay'
import { ReceiveScreen } from './layer/ReceiveScreen'
import { TipLayer } from './layer/TipLayer'
import {
  ensureLoaded,
  getHomePrefs,
  PDF_TOOLS_ID,
  setEditorOn,
  updateHomePrefs,
  useHomePrefs,
} from './prefsStore'
import { cancelStaleDocSearchesOnAttach } from '../search/searchStore'
import { ScanFlow } from '../tools/scan'
import { isAnyScanFlowOpen } from '../tools/scan/draftLockRegistry'

export type HomeAppScreen = 'home' | 'editor' | 'settings'

/** What the layer needs of the open document. */
export interface HomeAppDoc {
  readonly session: MobileDocSession
}

export interface HomeAppLayerProps {
  readonly host: HomeHost
  readonly screen: HomeAppScreen
  /** The home shows its settings tab: the welcome guide and "what's new" wait. */
  readonly settingsTabOpen?: boolean
  readonly activeDoc: HomeAppDoc | null
  readonly mode: DocumentMode
}

interface EditorOffAsk {
  readonly kind: EditorKind
  readonly resolve: (open: boolean) => void
}

export function HomeAppLayer({
  host,
  screen,
  settingsTabOpen = false,
  activeDoc,
  mode,
}: HomeAppLayerProps) {
  const { t } = useMobileLocale()
  const homeShown = screen === 'home' && !settingsTabOpen
  const { prefs, loaded, isEditorOn } = useHomePrefs()
  const client = host.client
  const info = useAppInfo(client)
  const hostRef = useRef(host)
  hostRef.current = host

  // --- runtime -------------------------------------------------------------------------------
  useEffect(() => {
    setHomeRuntime(host)
  }, [host])
  useEffect(() => () => setHomeRuntime(null), [])
  useEffect(() => {
    void ensureLoaded(client)
    cancelStaleDocSearchesOnAttach(client)
  }, [client])
  const docKey = activeDoc?.session.docKey ?? null
  useEffect(() => {
    setActiveDocKey(docKey)
  }, [docKey])

  // --- editor that is off: ask before opening (spec 3.10) ---------------------------------------
  const [ask, setAsk] = useState<EditorOffAsk | null>(null)
  const askRef = useRef<EditorOffAsk | null>(null)
  askRef.current = ask
  const [turningOn, setTurningOn] = useState(false)
  useEffect(
    () =>
      setEditorOffHandler(
        (kind) =>
          new Promise<boolean>((resolve) => {
            // a newer question replaces an unanswered one, which stays closed
            askRef.current?.resolve(false)
            const next = { kind, resolve }
            askRef.current = next
            setAsk(next)
          }),
      ),
    [],
  )
  const answerAsk = useCallback(
    async (open: boolean) => {
      const current = ask
      if (!current || turningOn) return
      if (!open) {
        setAsk(null)
        current.resolve(false)
        return
      }
      setTurningOn(true)
      try {
        await setEditorOn(current.kind.id, true, hostRef.current.client)
        setAsk(null)
        current.resolve(true)
      } catch {
        setAsk(null)
        current.resolve(false)
        hostRef.current.showToast({ message: t('homeActFailed'), tone: 'error' })
      } finally {
        setTurningOn(false)
      }
    },
    [ask, turningOn, t],
  )

  // --- files other apps send (spec 3.8) ----------------------------------------------------
  const [batch, setBatch] = useState<IncomingBatch | null>(null)
  const [startup, setStartup] = useState<IncomingStartup>(incomingStartup)
  const pullBatch = useCallback(() => {
    setBatch((current) => current ?? takeQueuedIncomingBatch())
    setStartup(incomingStartup())
  }, [])
  useEffect(() => {
    pullBatch()
    return subscribeIncomingBatches(pullBatch)
  }, [pullBatch])
  const closeBatch = useCallback(() => {
    setBatch(null)
    // the next waiting batch, if any
    setTimeout(pullBatch, 0)
  }, [pullBatch])

  // App takes what is waiting at start; files sent while the app runs are taken on return or
  // immediately when Android delivers an intent to the already-visible activity (onNewIntent).
  useEffect(() => {
    if (typeof document === 'undefined') return
    const pullIncoming = () => {
      void receiveIncomingDocument(
        hostRef.current.client,
        (session) => hostRef.current.openSession(session),
        (key) => hostRef.current.showToast({ message: t(key), tone: 'error' }),
        async (text) => hostRef.current.openUntitledCopy?.({ format: 'md', ...text }),
      )
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') pullIncoming()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('ieum:incoming-document', pullIncoming)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('ieum:incoming-document', pullIncoming)
    }
  }, [t])

  // Opening a document from the receive screen (or from a tool's result) closes it.
  const openSessionId = activeDoc?.session.sessionId ?? null
  const receiveBaseRef = useRef<string | null>(null)
  useEffect(() => {
    if (!batch) return
    receiveBaseRef.current = openSessionId
    // only when a batch arrives; later document changes are compared against it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch])
  useEffect(() => {
    if (batch && openSessionId !== null && openSessionId !== receiveBaseRef.current) closeBatch()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSessionId])

  // --- app-icon shortcut ("Scan") -----------------------------------------------------------
  const [shortcutScanOpen, setShortcutScanOpen] = useState(false)
  const isEditorOnRef = useRef(isEditorOn)
  isEditorOnRef.current = isEditorOn
  const tRef = useRef(t)
  tRef.current = t
  useEffect(() => {
    if (!loaded) return
    const consumeShortcut = () => {
      const action = takePendingShortcut()
      if (action !== 'scan') return
      if (!isEditorOnRef.current(PDF_TOOLS_ID)) {
        hostRef.current.showToast(tRef.current('scanShortcutDisabledToast'))
        return
      }
      if (!isAnyScanFlowOpen()) {
        setShortcutScanOpen(true)
      }
    }
    consumeShortcut()
    return subscribeIncomingShortcut(consumeShortcut)
  }, [loaded])

  // --- first run (spec 3.13) --------------------------------------------------------------
  // closed in this run even if saving fails; opens again when Help sets the field back to false
  const [firstRunClosed, setFirstRunClosed] = useState(false)
  useEffect(() => {
    if (prefs.firstRunDone) setFirstRunClosed(false)
  }, [prefs.firstRunDone])
  // A document received at start-up opens first; the guide waits until the home shows again.
  const [leftHomeSinceStart, setLeftHomeSinceStart] = useState(false)
  useEffect(() => {
    if (!homeShown) setLeftHomeSinceStart(true)
  }, [homeShown])
  const showFirstRun =
    homeShown &&
    loaded &&
    !prefs.firstRunDone &&
    !firstRunClosed &&
    batch === null &&
    ask === null &&
    !shortcutScanOpen &&
    startup !== 'pending' &&
    (startup === 'none' || leftHomeSinceStart)
  const finishFirstRun = useCallback(() => {
    setFirstRunClosed(true)
    void updateHomePrefs({ firstRunDone: true }, hostRef.current.client).catch(() => {})
  }, [])

  // --- what's new, once on the home after an update (spec 3.12) -------------------------------
  const [whatsNew, setWhatsNew] = useState<readonly WhatsNewEntry[] | null>(null)
  const whatsNewCheckedRef = useRef(false)
  // Set with the sheet's state in one pass, so what waits for it sees whether the sheet is up.
  const [whatsNewDecided, setWhatsNewDecided] = useState(false)
  useEffect(() => {
    if (whatsNewCheckedRef.current) return
    if (!homeShown || !loaded || !prefs.firstRunDone) return
    const lastSeen = prefs.lastSeenVersion
    // a missing field reads as the current version: nothing to show or write
    if (lastSeen === null) {
      whatsNewCheckedRef.current = true
      setWhatsNewDecided(true)
      return
    }
    if (!info) return
    whatsNewCheckedRef.current = true
    setWhatsNewDecided(true)
    if (lastSeen === info.version) return
    const entries = whatsNewToShow(lastSeen, info.version, WHATS_NEW_ENTRIES)
    if (entries.length > 0) setWhatsNew(entries)
    void markWhatsNewSeen(info.version, hostRef.current.client).catch(() => {})
  }, [homeShown, loaded, prefs.firstRunDone, prefs.lastSeenVersion, info])

  // --- a newer version in the store, once per run and once per version ------------------------
  // Waits for the welcome guide and for "what's new" to decide, and holds the toast while that
  // sheet is open, so the home shows one notice at a time.
  const updateCheckedRef = useRef(false)
  const whatsNewOpenRef = useRef(false)
  whatsNewOpenRef.current = whatsNew !== null
  const heldUpdateRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (updateCheckedRef.current) return
    if (!homeShown || !loaded || !prefs.firstRunDone || showFirstRun || !whatsNewDecided) return
    updateCheckedRef.current = true
    if (!prefs.updateNotice) return
    void (async () => {
      const check = await checkAppUpdate(hostRef.current.client)
      if (!shouldTellOnHome(check, getHomePrefs())) return
      // Told the next time the app starts instead.
      if (await isRecording(hostRef.current.client)) return
      const tell = () => {
        const host = hostRef.current
        host.showToast(
          updateToast(check, t, () => void runAppUpdate(host.client, t, host.showToast)),
        )
        const key = updateNoticeKey(check)
        if (key) void updateHomePrefs({ updateNoticeShown: key }, host.client).catch(() => {})
      }
      if (whatsNewOpenRef.current) heldUpdateRef.current = tell
      else tell()
    })()
  }, [homeShown, loaded, prefs.firstRunDone, prefs.updateNotice, showFirstRun, whatsNewDecided, t])
  useEffect(() => {
    if (whatsNew !== null || !heldUpdateRef.current) return
    const tell = heldUpdateRef.current
    heldUpdateRef.current = null
    tell()
  }, [whatsNew])

  // --- tips (spec 3.14) -------------------------------------------------------------------
  const tipsActive =
    screen === 'editor' && activeDoc !== null && batch === null && ask === null && !showFirstRun

  const askName = ask ? editorLabel(ask.kind, t) : ''
  return (
    <>
      {screen === 'home' && <OpeningOverlay />}
      <TipLayer active={tipsActive} mode={mode} client={client} />
      {batch && <ReceiveScreen key={batch.id} batch={batch} host={host} onClose={closeBatch} />}
      {shortcutScanOpen && <ScanFlow host={host} onClose={() => setShortcutScanOpen(false)} />}
      {showFirstRun && <FirstRunOverlay host={host} onFinish={finishFirstRun} />}
      <WhatsNewSheet
        open={whatsNew !== null && homeShown}
        entries={whatsNew ?? []}
        onClose={() => setWhatsNew(null)}
      />
      <HomeConfirmDialog
        open={ask !== null}
        title={t('homeRunEditorOffTitle', { name: askName })}
        message={t('homeRunEditorOffBody')}
        confirmLabel={t('homeRunEditorOffConfirm')}
        platform={info?.platform ?? 'other'}
        onConfirm={() => void answerAsk(true)}
        onCancel={() => void answerAsk(false)}
        testId="home-run-editor-off"
      />
    </>
  )
}
