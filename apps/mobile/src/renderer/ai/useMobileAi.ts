// Owned by track T7: App.tsx is frozen after S0, so the AI run, AI settings and AI panel live here and T7's model picker, queue, change cards and "stop and turn off?" grow in this file.
import {
  Fragment,
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react'
import {
  AgentLoop,
  composeSkills,
  SENT_WITH_DOCUMENT_NOTE,
  type AgentImage,
  type AgentMessage,
  type AgentRunStop,
  type AgentSkill,
  type ToolExecution,
} from '@genoffice/agent-core'
import {
  isQuestionToolActivity,
  runContinueNote,
  useAiInlineQuestions,
  useChatRunQueue,
} from '@genoffice/ui'
import {
  AI_PROVIDERS,
  AI_SUBSCRIPTION_NOTICE_VERSION,
  keyModelIdsOf,
} from '@genoffice/ai-provider/browser'
import type { Lang } from '@genoffice/i18n'
import {
  createMobileAgentTransport,
  createMobileAiMemoryStore,
  readMobileAiChat,
  writeMobileAiChat,
} from '@genoffice/mobile-bridge/ai-bridge'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type {
  MobileAiSettingsSnapshot,
  MobileChatGptStatus,
  MobileClient,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { AiPanelHeader } from '../components/AiPanelHeader'
import { AiSheetPanel, type AiPanelChangeCard } from '../components/AiSheetPanel'
import type {
  EditorAiChanges,
  EditorAiEditing,
  EditorAiRun,
  EditorAiSelection,
  EditorAiUndo,
  EditorDocument,
} from '../editors/editorKind'
import { findEditorKind } from '../editors/registry'
import { translateMobile } from '../i18n'
import type { SettingsScreenProps } from '../settings/SettingsScreen'
import type { MobileAiSettingsSlot } from './settingsSlot'
import { chatFromText, chatToText } from './chatStore'
import { AI_CHATS_CLEARED_EVENT } from './AiChatsRows'
import { AiChangeReview } from './AiChangeReview'
import { AiReportHost, type AiReportTarget } from './AiReportHost'
import { isMobileAiBlocked } from './blocked'
import { bindMobileFreeSolar, syncMobileFreeSolar } from './freeSolar'
import {
  mobileCurrentModel,
  mobileModelAllowed,
  mobileModelGroups,
  mobileModelSeesPictures,
} from './modelChoice'
import { noticeForStreamError, type AiNotice } from './notices'
import { OutboundConfirmHost } from './OutboundConfirmSheet'
import {
  createMobileOutboundBridge,
  guardMobileOutbound,
  type MobileOutboundBridge,
} from './outbound'
import { inAppScript } from './liveText'
import { stepName } from './stepNames'
import { useAiTurns, type AiTurn } from './turns'
import { pickPhotoFile, preparePhoto, type PendingPhoto } from './photos'
import {
  consumeMobileAiPanelRequest,
  publishMobileAiRunState,
  registerMobileAiStopAll,
} from './runState'
import {
  abortMobileAiToolCalls,
  addMobileAiAttachment,
  bindMobileAiTools,
  clearMobileAiAttachments,
  onMobileAiToolSettingsChanged,
  refreshMobileAiToolSettings,
  removeMobileAiAttachment,
  resetMobileAiTools,
} from './tools/state'

const DEFAULT_AI_SETTINGS: MobileAiSettingsSnapshot = {
  selectedProvider: 'auto',
  modelByProvider: {},
  configuredProviders: {},
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
  keyStoreUnavailable: false,
}

const DEFAULT_CHATGPT_STATUS: MobileChatGptStatus = { state: 'hidden' }

/** What the tool answer tells the model when the editor refused to send its document. */
const BLOCKED_TOOL_OUTPUT =
  'The document was not sent: the editor could not verify its hidden parts. The run was stopped.'

/**
 * Goes with every message of the conversation. A new run gets the earlier ones as
 * their bare words, without the document they were about; Solar Free, which answers
 * document work only, then refused the follow-up questions ("summarize this", 2026-12).
 */
const SENT_WITH_DOCUMENT = SENT_WITH_DOCUMENT_NOTE
/**
 * Goes before the message that follows a run the person took back: the conversation still says
 * the run did its work, and the model did it again with the next request.
 */
const REVERTED_NOTE =
  '(Note: the user undid the document changes of your previous reply. Do not make them again unless asked; the document is as it is now.)'

/** What App supplies; the getters read App's latest state through its refs. */
export interface UseMobileAiOptions {
  readonly client: MobileClient
  /** prefs.aiEnabled: off means nothing is sent and the panel shows the AI-off notice. */
  readonly aiEnabled: boolean
  /** Whether the active document may be changed (the panel's read-only hint). */
  readonly canMutate: boolean
  getActiveDoc(): ActiveDocState | null
  /** The active opened document; a document without createAiRun sends nothing. */
  getOpenedDocument(): EditorDocument | null
  /** The active kind's `aiEditing`: what the AI may do with its text (the panel's chips and notice). */
  getAiEditing?(): EditorAiEditing | undefined
  getMode(): DocumentMode
  /** Puts the document in edit mode (state and App's mode ref) when the AI edits a viewed document. */
  setModeEdit(): void
  getLang(): Lang
  /** Shows the settings screen (the AI state is refreshed first). */
  openSettings(): void
  /** Shows a message in the app's one toast, with a button when there is something to do. */
  showNotice?(message: string, action?: { label: string; onPress: () => void }): void
}

/** The AI props App passes to SettingsScreen. */
export type MobileAiSettingsProps = Pick<
  SettingsScreenProps,
  | 'aiSettings'
  | 'chatgptStatus'
  | 'onSelectProvider'
  | 'onValidateAndSaveKey'
  | 'onRemoveKey'
  | 'onChatgptSignIn'
  | 'onChatgptSignOut'
>

export interface MobileAi {
  /** The AI panel element (EditorShell's aiPanelContent). */
  readonly panel: ReactElement
  /** What sits in the panel's title row: the model in use and a new chat. */
  readonly panelHeader: ReactElement
  /** Whether the panel is open; the shell shows it and reports back. */
  readonly panelOpen: boolean
  /** false while the panel is closed to show the document: the keyboard stays away. */
  readonly panelReturnsFocus: boolean
  setPanelOpen(open: boolean): void
  /** The bar for going through the last run's changes; null when there is nothing to go through. */
  readonly review: ReactElement | null
  /** The AI is about to be opened: keeps what is selected, for the next message to be about. */
  takeSelection(): void
  readonly settingsProps: MobileAiSettingsProps
  readonly settingsSlot: MobileAiSettingsSlot
  /** Re-reads the AI settings and the ChatGPT status. */
  refreshAiState(): Promise<void>
  /**
   * Sends a message with the photos picked for it: at once when no run is
   * going (the promise settles when that run ends), else into the queue.
   */
  send(prompt: string): Promise<void>
  /** Stops the running AI request, if any, and holds the queue (stable). */
  cancel(): void
  /** Clears the conversation when the active document changes (stable). */
  resetForDocument(nextDocKey: string | null): void
}

/** One run that changed the document (decision 0151). */
interface ChangeCardEntry {
  readonly runId: number
  readonly summary: string
  /** only the most recent changing run keeps its undo */
  readonly undo: (() => boolean | void) | null
  readonly changes?: EditorAiChanges
  readonly state: 'applied' | 'reverted'
  readonly busy: boolean
}

/** What goes with a message: the photos picked for it, and the name it shows under. */
interface SendMeta {
  readonly photos: readonly PendingPhoto[]
  /** a quick request: its name is shown, not the instruction it sends */
  readonly label?: string
  /** the part of the document it is about */
  readonly scope?: EditorAiSelection
}

/** The last message sent, to send it once more. */
interface LastSent extends SendMeta {
  readonly runId: number
  readonly prompt: string
  readonly attachmentIds: readonly string[]
  /**
   * Its run broke off after changing the document, whatever the reason: sent once more from
   * the start, a request such as "delete the minutes" would go on to delete something else.
   */
  readonly carryOn?: CarryOn
}

/** How an earlier run of the request broke off, for the note that the next one goes on from. */
type CarryOn = Pick<AgentRunStop, 'faults'>

/**
 * Catches "not sent because of hidden content" (blocked.ts) where an editor
 * throws it during a run: `buildContext` rethrows so the loop fails the run
 * before anything is sent; `executeTool` stops the run and answers an error,
 * so no further model request goes out.
 */
function watchBlocked(skill: AgentSkill, onBlocked: () => void): AgentSkill {
  const buildContext = skill.buildContext
  return {
    ...skill,
    ...(buildContext
      ? {
          buildContext: () => {
            try {
              return buildContext.call(skill)
            } catch (err) {
              if (isMobileAiBlocked(err)) onBlocked()
              throw err
            }
          },
        }
      : {}),
    executeTool: async (call, signal): Promise<ToolExecution> => {
      try {
        return await skill.executeTool(call, signal)
      } catch (err) {
        if (!isMobileAiBlocked(err)) throw err
        onBlocked()
        return { output: BLOCKED_TOOL_OUTPUT, isError: true, summary: call.name }
      }
    },
  }
}

/** A longer selection goes along only this far; the model reads the rest in the document. */
const SCOPE_MAX_CHARS = 8000

/** A message about a part of the document, for an editor that gives only the words of it. */
function aboutSelection(text: string, prompt: string): string {
  const part = text.length > SCOPE_MAX_CHARS ? `${text.slice(0, SCOPE_MAX_CHARS)}…` : text
  return `The user selected this text in the document; the request is about it:\n<selected_text>\n${part}\n</selected_text>\n\n${prompt}`
}

/** The lines of a run's changes whose place can be shown. */
const showableLines = (changes: EditorAiChanges | undefined): number[] =>
  (changes?.lines ?? []).flatMap((line, index) => (line.showable ? [index] : []))

const SPREADSHEETS: ReadonlySet<string> = new Set(['xlsx', 'xlsm', 'xls', 'csv'])

/** A wide screen shows the panel beside the document (useViewportLayout writes the class). */
const panelIsDocked = () =>
  ['expanded', 'large'].includes(document.documentElement.dataset.window ?? '')

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}
const appAway = () => document.visibilityState === 'hidden'

/** Another app is in front of this one. */
function useAppAway(): boolean {
  return useSyncExternalStore(subscribeVisibility, appAway, () => false)
}

export function useMobileAi(options: UseMobileAiOptions): MobileAi {
  const { client, aiEnabled, canMutate } = options
  const optionsRef = useRef(options)
  optionsRef.current = options

  const aiMemoryRef = useRef(createMobileAiMemoryStore())
  const [aiSettings, setAiSettings] = useState<MobileAiSettingsSnapshot>(DEFAULT_AI_SETTINGS)
  const [chatgptStatus, setChatgptStatus] = useState<MobileChatGptStatus>(DEFAULT_CHATGPT_STATUS)

  const [aiMessages, setAiMessages] = useState<readonly AgentMessage[]>([])
  // the run each message of the conversation belongs to (parallel to aiMessages)
  const [messageRuns, setMessageRuns] = useState<readonly number[]>([])
  const messageRunsRef = useRef<number[]>([])
  const [aiStreaming, setAiStreaming] = useState(false)
  const [aiAutoSwitched, setAiAutoSwitched] = useState(false)
  const [notice, setNotice] = useState<AiNotice | null>(null)
  const [cards, setCards] = useState<readonly ChangeCardEntry[]>([])
  const cardsRef = useRef<readonly ChangeCardEntry[]>([])
  const [pendingPhotos, setPendingPhotos] = useState<readonly PendingPhoto[]>([])
  const pendingPhotosRef = useRef<readonly PendingPhoto[]>([])
  const [photoError, setPhotoError] = useState(false)
  const [restoreDraft, setRestoreDraft] = useState<{ text: string; nonce: number } | null>(null)
  const restoreSeqRef = useRef(0)
  const [modelSheetOpen, setModelSheetOpen] = useState(false)
  // the answer being reported, with the model in use when [Report] was pressed
  const [reportTarget, setReportTarget] = useState<AiReportTarget | null>(null)
  // the shared A2UI question card (ask_questions, decision 0164)
  const inlineQuestions = useAiInlineQuestions()
  const inlineQuestionsRef = useRef(inlineQuestions)
  inlineQuestionsRef.current = inlineQuestions
  const [lastSent, setLastSent] = useState<LastSent | null>(null)
  const turnStore = useAiTurns()
  const turnStoreRef = useRef(turnStore)
  turnStoreRef.current = turnStore
  const [scope, setScope] = useState<EditorAiSelection | null>(null)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const takeSelection = useCallback(() => {
    const gen = convGenRef.current
    void Promise.resolve(optionsRef.current.getOpenedDocument()?.readAiSelection?.() ?? null)
      .catch(() => null)
      .then((picked) => {
        // another document came meanwhile
        if (convGenRef.current === gen) setScope(picked)
      })
  }, [])
  const [panelOpen, setPanelOpenState] = useState(false)
  const panelOpenRef = useRef(false)
  const [panelReturnsFocus, setPanelReturnsFocus] = useState(true)
  const setPanelOpen = useCallback((open: boolean) => {
    panelOpenRef.current = open
    setPanelOpenState(open)
    setPanelReturnsFocus(true)
  }, [])
  /** Closes the panel to let the document be seen. */
  const yieldPanel = useCallback(() => {
    setPanelOpen(false)
    setPanelReturnsFocus(false)
  }, [setPanelOpen])

  const activeRunCancelRef = useRef<(() => void) | null>(null)
  // the truth about a run in flight (state lags a render behind)
  const runningRef = useRef(false)
  const runSeqRef = useRef(0)
  // a new conversation (document change) makes every older run's callbacks stale
  const convGenRef = useRef(0)
  // the run whose card's undo was pressed and has not been answered yet
  const undoPendingRef = useRef<number | null>(null)

  // the shared AI tools (ai/tools) read the latest AI state through these
  const aiEnabledRef = useRef(aiEnabled)
  aiEnabledRef.current = aiEnabled
  const aiSettingsRef = useRef(aiSettings)
  aiSettingsRef.current = aiSettings
  const chatgptStatusRef = useRef(chatgptStatus)
  chatgptStatusRef.current = chatgptStatus

  // decision 0062: the internet switch and the address question; the allowed
  // addresses live here for the conversation (every run gets a new guard)
  const outboundRef = useRef<MobileOutboundBridge | null>(null)
  outboundRef.current ??= createMobileOutboundBridge({
    readInternetTools: async () => {
      const settings = await refreshMobileAiToolSettings()
      return aiEnabledRef.current && settings?.internetTools === true
    },
  })
  const outbound = outboundRef.current

  useEffect(
    () =>
      bindMobileAiTools({
        client,
        getAiEnabled: () => aiEnabledRef.current,
        getAiSettings: () => aiSettingsRef.current,
        getChatgptStatus: () => chatgptStatusRef.current,
      }),
    [client],
  )
  // a switch changed in settings during a run reaches that run's guard
  useEffect(
    () =>
      onMobileAiToolSettingsChanged((settings) =>
        outbound.notifyInternetTools(aiEnabledRef.current && settings?.internetTools === true),
      ),
    [outbound],
  )

  // spec 2.3: Rust wiped unreadable AI connection slots and keeps a pending notice. It shows
  // once, and only while AI is on (off: it waits for AI to be turned on). Checks and the
  // acknowledgement run one after another, so a check never sees a notice already shown.
  const vaultRef = useRef({ pending: false, shownUnacked: false, chain: Promise.resolve() })
  const queueVault = useCallback((step: () => Promise<void>) => {
    const vault = vaultRef.current
    vault.chain = vault.chain.then(step).catch(() => {})
  }, [])
  const settleVaultNotice = useCallback(() => {
    const vault = vaultRef.current
    queueVault(async () => {
      if (!vault.pending || !aiEnabledRef.current) return
      vault.pending = false
      // a notice shown whose acknowledgement failed is acknowledged again, not shown again
      if (!vault.shownUnacked) {
        optionsRef.current.showNotice?.(
          translateMobile(optionsRef.current.getLang(), 'aiVaultResetNotice'),
        )
      }
      vault.shownUnacked = true
      await client.ackAiVaultResetNotice()
      vault.shownUnacked = false
    })
  }, [client, queueVault])
  const checkVault = useCallback(() => {
    const vault = vaultRef.current
    queueVault(async () => {
      const check = await client.aiVaultCheck()
      if (check.resetNoticePending) vault.pending = true
    })
    settleVaultNotice()
  }, [client, queueVault, settleVaultNotice])
  useEffect(() => {
    if (aiEnabled) settleVaultNotice()
  }, [aiEnabled, settleVaultNotice])

  // Solar Free's client (decision 0239): one per app client; it follows the switch and
  // the consent record of every settings snapshot, and is off while AI is off
  useEffect(
    () =>
      bindMobileFreeSolar({
        client,
        applyAiSettings: setAiSettings,
        aiEnabled: () => aiEnabledRef.current,
        settings: () => aiSettingsRef.current,
        openSettings: () => optionsRef.current.openSettings(),
      }),
    [client],
  )
  useEffect(() => syncMobileFreeSolar(aiSettings, aiEnabled), [aiSettings, aiEnabled])

  const refreshAiState = useCallback(async () => {
    checkVault()
    const [settings, cgStatus] = await Promise.all([
      client.getAiSettings().catch(() => DEFAULT_AI_SETTINGS),
      client.chatgptStatus().catch(() => DEFAULT_CHATGPT_STATUS),
    ])
    setAiSettings(settings)
    setChatgptStatus(cgStatus)
  }, [client, checkVault])

  // ── the conversation ──────────────────────────────────────────────────────

  // The conversation of a document is kept on the device and read when the AI is first used
  // on it again. Writes go one after another, so the last one is what stays.
  const chatLoadRef = useRef<Promise<void> | null>(null)
  const chatWritesRef = useRef<Promise<unknown>>(Promise.resolve())

  /** The key the open document's conversation is kept under; null when it is not kept. */
  const chatKey = useCallback((): string | null => {
    const doc = optionsRef.current.getActiveDoc()
    if (!doc || doc.isUntitled || doc.encrypted || doc.distribution) return null
    if (optionsRef.current.getOpenedDocument()?.keepsAiChat !== true) return null
    return doc.session.docKey
  }, [])

  const writeChat = useCallback(
    (key: string, text: string | null) => {
      chatWritesRef.current = chatWritesRef.current
        .then(() => writeMobileAiChat(client, key, text))
        // not kept this time; the conversation on screen is not touched by it
        .catch(() => {})
    },
    [client],
  )

  const syncConversation = useCallback(() => {
    setAiMessages(aiMemoryRef.current.getMessages())
    setMessageRuns([...messageRunsRef.current])
  }, [])

  const appendMessage = useCallback(
    (message: AgentMessage, runId: number) => {
      aiMemoryRef.current.append(message)
      messageRunsRef.current = [...messageRunsRef.current, runId]
      syncConversation()
    },
    [syncConversation],
  )

  /** Takes a run's messages out of the conversation (its message was not sent). */
  const dropRunMessages = useCallback(
    (runId: number) => {
      const messages = aiMemoryRef.current.getMessages()
      const runs = messageRunsRef.current
      const keptMessages: AgentMessage[] = []
      const keptRuns: number[] = []
      messages.forEach((message, index) => {
        if (runs[index] === runId) return
        keptMessages.push(message)
        keptRuns.push(runs[index] ?? 0)
      })
      aiMemoryRef.current.setMessages(keptMessages)
      messageRunsRef.current = keptRuns
      syncConversation()
    },
    [syncConversation],
  )

  const setPending = useCallback((next: readonly PendingPhoto[]) => {
    pendingPhotosRef.current = next
    setPendingPhotos(next)
  }, [])

  const keepChat = useCallback(() => {
    const key = chatKey()
    if (key === null) return
    const runs = messageRunsRef.current
    writeChat(
      key,
      chatToText(aiMemoryRef.current.getMessages(), (index) =>
        turnStoreRef.current.latest().get(runs[index] ?? 0),
      ),
    )
  }, [chatKey, writeChat])

  /** Reads the document's kept conversation, once, before anything new is said about it. */
  const loadChat = useCallback((): Promise<void> => {
    chatLoadRef.current ??= (async () => {
      const key = chatKey()
      if (key === null) return
      const gen = convGenRef.current
      const kept = chatFromText(await readMobileAiChat(client, key).catch(() => null))
      if (gen !== convGenRef.current || kept.length === 0) return
      if (aiMemoryRef.current.getMessages().length > 0) return
      const turns: AiTurn[] = []
      const runs: number[] = []
      for (const message of kept) {
        if (message.role === 'user' || runs.length === 0) {
          runSeqRef.current += 1
          turns.push({
            runId: runSeqRef.current,
            ...(message.label !== undefined ? { label: message.label } : {}),
            ...(message.scope !== undefined ? { scope: message.scope } : {}),
            steps: (message.steps ?? []).map((summary) => ({ name: '', summary })),
            running: false,
            liveText: '',
          })
        }
        runs.push(runSeqRef.current)
      }
      aiMemoryRef.current.setMessages(kept.map(({ role, text }) => ({ role, text })))
      messageRunsRef.current = runs
      turnStoreRef.current.restore(turns)
      syncConversation()
    })()
    return chatLoadRef.current
  }, [chatKey, client, syncConversation])
  useEffect(() => {
    if (panelOpen && aiEnabled) void loadChat()
  }, [panelOpen, aiEnabled, loadChat])

  // ── change cards (decision 0151) ──────────────────────────────────────────

  const setCardsBoth = useCallback((next: readonly ChangeCardEntry[]) => {
    cardsRef.current = next
    setCards(next)
  }, [])

  /** The editor's setUndo for one run. */
  const applyUndo = useCallback(
    (runId: number, entry: EditorAiUndo | null) => {
      const current = cardsRef.current
      if (entry) {
        const card: ChangeCardEntry = {
          runId,
          summary: entry.summary,
          undo: entry.undo,
          ...(entry.changes ? { changes: entry.changes } : {}),
          state: 'applied',
          busy: false,
        }
        // only the newest changing run can take itself back; earlier cards keep their summary
        const others = current
          .filter((c) => c.runId !== runId)
          .map((c) => (c.undo || c.busy ? { ...c, undo: null, busy: false } : c))
        setCardsBoth([...others, card].sort((a, b) => a.runId - b.runId))
        return
      }
      // a null right after the card's undo was pressed: that run was taken back
      const reverted = undoPendingRef.current === runId
      if (reverted) undoPendingRef.current = null
      setCardsBoth(
        current.map((c) =>
          c.runId !== runId
            ? c
            : reverted
              ? { ...c, state: 'reverted', undo: null, busy: false }
              : { ...c, undo: null, busy: false },
        ),
      )
    },
    [setCardsBoth],
  )

  const undoCard = useCallback(
    (runId: number) => {
      const card = cardsRef.current.find((c) => c.runId === runId)
      if (!card?.undo || card.busy || runningRef.current) return
      undoPendingRef.current = runId
      setCardsBoth(cardsRef.current.map((c) => (c.runId === runId ? { ...c, busy: true } : c)))
      let refused: boolean
      try {
        refused = card.undo() === false
      } catch {
        refused = true
      }
      if (!refused) return
      undoPendingRef.current = null
      setCardsBoth(cardsRef.current.map((c) => (c.runId === runId ? { ...c, busy: false } : c)))
    },
    [setCardsBoth],
  )

  // ── going through the changes (phone: the panel would cover them) ──────────

  const [review, setReview] = useState<{ runId: number; index: number } | null>(null)
  // the run whose changes are gone through once it ends
  const toReviewRef = useRef<number | null>(null)
  const startReview = useCallback(
    (runId: number, line?: number) => {
      const changes = cardsRef.current.find((card) => card.runId === runId)?.changes
      const shown = showableLines(changes)
      if (!changes || shown.length === 0) return
      const index = line === undefined ? 0 : Math.max(0, shown.indexOf(line))
      if (!panelIsDocked()) {
        yieldPanel()
        setReview({ runId, index })
      }
      changes.show(shown[index]!)
    },
    [yieldPanel],
  )
  useEffect(() => {
    const runId = toReviewRef.current
    if (aiStreaming || runId === null) return
    // the card may come a moment after the run (the spreadsheet waits for its last apply)
    if (!cards.some((card) => card.runId === runId && card.state === 'applied')) return
    toReviewRef.current = null
    // a closed panel says so itself; a docked one leaves the document in sight
    if (panelOpenRef.current && !panelIsDocked()) startReview(runId)
  }, [aiStreaming, cards, startReview])

  // ── the queue (PC's useChatRunQueue) ──────────────────────────────────────

  const runPromptRef = useRef<(prompt: string, meta: SendMeta) => Promise<void>>(async () => {})
  // a run going when the app is left goes on, but the next message waits for the person to
  // come back: the app starts no AI request in the background (PRIVACY.md)
  const away = useAppAway()
  const queue = useChatRunQueue<SendMeta>({
    busy: aiStreaming || away,
    submit: (text, meta) => {
      if (runningRef.current) return false
      void runPromptRef.current(text, meta)
      return true
    },
  })
  const queueRef = useRef(queue)
  queueRef.current = queue

  const clearConversation = useCallback(
    (nextDocKey: string | null) => {
      convGenRef.current += 1
      // the queue goes first, so the settle of the stopped run starts nothing
      queueRef.current.clear()
      activeRunCancelRef.current?.()
      // the stopped run's tool requests (a picture being made, a page being read) end too
      abortMobileAiToolCalls()
      aiMemoryRef.current.resetForDoc(nextDocKey)
      aiMemoryRef.current.clear()
      messageRunsRef.current = []
      inlineQuestionsRef.current.resetConversation()
      // a new conversation: the allowed addresses, the attached photos and the pages read go
      outboundRef.current?.reset()
      clearMobileAiAttachments()
      resetMobileAiTools()
      undoPendingRef.current = null
      toReviewRef.current = null
      setReview(null)
      setCardsBoth([])
      setPending([])
      setPhotoError(false)
      setRestoreDraft(null)
      setModelSheetOpen(false)
      setNotice(null)
      setAiMessages([])
      setMessageRuns([])
      setAiAutoSwitched(false)
      setLastSent(null)
      setScope(null)
      turnStoreRef.current.clear()
    },
    [setCardsBoth, setPending],
  )

  const pendingPanelDocRef = useRef<string | null>(null)
  const canOpenAiForCurrentDoc = useCallback((): boolean => {
    if (!aiEnabledRef.current) return false
    const doc = optionsRef.current.getOpenedDocument()
    if (!doc || doc.aiAvailable === false) return false
    const active = optionsRef.current.getActiveDoc()
    if (!active) return false
    const kind = findEditorKind(active.session.format)
    return Boolean(kind?.hasAi)
  }, [])

  const resetForDocument = useCallback(
    (nextDocKey: string | null) => {
      clearConversation(nextDocKey)
      // the next document's own conversation is read when the AI is used on it
      chatLoadRef.current = null
      pendingPanelDocRef.current = null
      if (nextDocKey !== null && consumeMobileAiPanelRequest()) {
        if (!aiEnabledRef.current) {
          setPanelOpen(false)
          return
        }
        const curActive = optionsRef.current.getActiveDoc()
        if (curActive?.session.docKey === nextDocKey) {
          setPanelOpen(canOpenAiForCurrentDoc())
          return
        }
        // In App.tsx, controller.switchTo calls resetForDocument right before
        // openedDocRef.current and activeDoc state update on the next commit.
        pendingPanelDocRef.current = nextDocKey
        setPanelOpen(false)
        return
      }
      setPanelOpen(false)
    },
    [canOpenAiForCurrentDoc, clearConversation, setPanelOpen],
  )

  const currentDocKey = options.getActiveDoc()?.session.docKey ?? null
  const currentOpenedDoc = options.getOpenedDocument()
  useEffect(() => {
    const target = pendingPanelDocRef.current
    if (target === null) return
    if (currentDocKey !== target || !currentOpenedDoc) return
    pendingPanelDocRef.current = null
    if (canOpenAiForCurrentDoc()) {
      setPanelOpen(true)
    }
  }, [currentDocKey, currentOpenedDoc, canOpenAiForCurrentDoc, setPanelOpen])

  // deleted in the settings, with a document open behind them
  useEffect(() => {
    const forget = () =>
      clearConversation(optionsRef.current.getActiveDoc()?.session.docKey ?? null)
    window.addEventListener(AI_CHATS_CLEARED_EVENT, forget)
    return () => window.removeEventListener(AI_CHATS_CLEARED_EVENT, forget)
  }, [clearConversation])

  /** A Stop (the panel's button): the queue holds. */
  const cancel = useCallback(() => {
    queueRef.current.hold()
    activeRunCancelRef.current?.()
    abortMobileAiToolCalls()
  }, [])

  // ── one run ───────────────────────────────────────────────────────────────

  /** `resume`: the stop of an earlier run of this request, to go on from where it left off */
  const runPrompt = async (prompt: string, meta: SendMeta, resume?: CarryOn): Promise<void> => {
    const { photos, label, scope } = meta
    // an editor without its own form of a selection gets the words with the message
    const sent = scope && scope.token === undefined ? aboutSelection(scope.text, prompt) : prompt
    const doc = optionsRef.current.getActiveDoc()
    const editorDoc = optionsRef.current.getOpenedDocument()
    if (!doc || !aiEnabledRef.current || !editorDoc?.createAiRun) return
    // a document that keeps AI away sends nothing, whatever reached here
    if (editorDoc.aiAvailable === false) return
    if (runningRef.current) {
      queueRef.current.enqueue(prompt, meta)
      return
    }
    runningRef.current = true
    const runId = ++runSeqRef.current
    const gen = convGenRef.current
    const stale = () => gen !== convGenRef.current
    let stopped = false
    let blocked = false
    let classifiedError = false
    // the reply so far, kept when the run ends without finishing it
    let partial = ''
    let answered = false
    let mutated = resume !== undefined
    let loop: AgentLoop | null = null
    let resolveRun: (() => void) | null = null
    let run: EditorAiRun | null = null
    const ownCancel = () => {
      stopped = true
      loop?.cancel()
      resolveRun?.()
    }
    activeRunCancelRef.current = ownCancel

    setAiAutoSwitched(false)
    toReviewRef.current = runId
    setReview(null)
    setNotice(null)
    setPhotoError(false)
    setAiStreaming(true)
    // the message shows at once; reading the document for the tools comes after
    const history = [...aiMemoryRef.current.getMessages()]
    const historyRuns = [...messageRunsRef.current]
    const afterUndo = (index: number): boolean =>
      cardsRef.current.some((c) => c.state === 'reverted' && c.runId === historyRuns[index - 1])
    const sentAfterUndo = afterUndo(history.length)
    appendMessage({ role: 'user', text: sent }, runId)
    // the photos of this message stay with the conversation (the tools' attachments())
    // one copy of each photo: the store keeps the same base64 string the message sends
    const attached = photos.map((p) =>
      addMobileAiAttachment({ name: p.name, mime: p.mime, base64: p.base64 }),
    )
    setLastSent({
      ...meta,
      runId,
      prompt,
      attachmentIds: attached.map((a) => a.id),
      carryOn: resume,
    })
    turnStore.start(runId, {
      ...(label !== undefined || sent !== prompt ? { label: label ?? prompt } : {}),
      ...(scope ? { scope: scope.text } : {}),
    })
    const images: AgentImage[] = photos.map((p) => ({ base64: p.base64, mime: p.mime }))

    const canEdit = optionsRef.current.canMutate
    // same rule as manual [Edit]: a received file without write permission is editable
    // (it saves to a new file); encrypted and distribution documents stay closed
    const caps = {
      writable: canEdit,
      encrypted: doc.encrypted,
      distribution: doc.distribution,
      isUntitled: Boolean(doc.isUntitled && canEdit),
    }
    const switchToEdit = () => {
      optionsRef.current.setModeEdit()
      setAiAutoSwitched(true)
    }
    const markBlocked = () => {
      if (blocked) return
      blocked = true
      loop?.cancel()
      abortMobileAiToolCalls()
    }

    try {
      // the tool settings first: the document's tools ask availability() while they are made,
      // and the guard's first tool list needs the internet switch already read
      await outbound.prime()
      if (stopped || stale()) return

      // the document's tools (read before the run; failing to prepare them is a connection error)
      try {
        run = await editorDoc.createAiRun({
          getMode: () => optionsRef.current.getMode(),
          getCapabilities: () => caps,
          switchToEdit,
          setUndo: (entry) => {
            if (!stale()) applyUndo(runId, entry)
          },
          getLang: () => optionsRef.current.getLang(),
          getSelection: () => scope ?? null,
          request: {
            // the earlier requests too: "do the same below" needs the tools they needed
            text: [...history.filter((m) => m.role === 'user').map((m) => m.text), sent].join('\n'),
            attachments: photos.map((photo) => photo.name),
            provider:
              mobileCurrentModel(aiSettingsRef.current, chatgptStatusRef.current)?.provider ?? null,
          },
        })
      } catch (err) {
        if (isMobileAiBlocked(err)) blocked = true
        else if (!stale()) setNotice({ kind: 'connection-error' })
        return
      }
      if (stopped || stale()) return

      const base: AgentSkill = run.skill
      // every document can ask through the shared question card
      inlineQuestionsRef.current.supersedeOpen()
      const composed = composeSkills(base.id, '', [
        base,
        inlineQuestionsRef.current.askQuestionsSkill,
      ])
      // the address check reads the loop's whole history, tool results included
      const watched = watchBlocked(composed, markBlocked)
      const skill = guardMobileOutbound(
        run.layOut?.(watched) ?? watched,
        outbound,
        () => loop?.messages ?? [],
      )

      const transport = createMobileAgentTransport(client, {
        onStreamError: (detail) => {
          classifiedError = true
          if (!blocked && !stale()) setNotice(noticeForStreamError(detail))
        },
      })

      await new Promise<void>((resolve) => {
        resolveRun = resolve
        const agentLoop = new AgentLoop({
          transport,
          skill,
          // a run that ends without a word would leave what was asked unanswered
          askForReply: true,
          // edits that undo each other bring the document back: no progress, the loop ends the run
          documentState: () => run?.documentState?.(),
          systemSuffix: () => run?.systemSuffix?.() ?? '',
          formatUserMessage: (instruction, context) =>
            [sentAfterUndo ? REVERTED_NOTE : '', instruction, SENT_WITH_DOCUMENT, context]
              .filter(Boolean)
              .join('\n\n'),
          events: {
            onText: (text) => {
              if (stopped || blocked || stale()) return
              partial = text
              turnStore.text(runId, inAppScript(text, optionsRef.current.getLang()) ? text : '')
            },
            onToolStart: (call) => {
              // what was written before a tool said what comes next; the step says that now
              partial = ''
              if (!stale()) turnStore.text(runId, '')
              if (!stale() && !isQuestionToolActivity(call)) turnStore.stepStarted(runId, call.name)
            },
            onToolExecuted: ({ call, execution }) => {
              if (execution.mutated) mutated = true
              if (stale() || isQuestionToolActivity(call)) return
              turnStore.stepDone(runId, {
                name: call.name,
                summary: stepName(optionsRef.current.getLang(), call.name, execution.summary),
                isError: execution.isError,
                hiddenFromSteps: execution.hiddenFromSteps,
              })
            },
            onDone: (result) => {
              // a run stopped during a tool ends with what was written before that tool
              const text = result.cancelled ? partial : result.text
              partial = ''
              answered = true
              if (text && !blocked && !stale()) {
                appendMessage({ role: 'assistant', text }, runId)
              }
              resolve()
            },
            onError: (_error, loopStop) => {
              const stop = loopStop && { ...loopStop, mutated: loopStop.mutated || mutated }
              if (mutated && !stale()) {
                setLastSent((prev) =>
                  prev?.runId === runId ? { ...prev, carryOn: stop ?? resume ?? {} } : prev,
                )
              }
              if (!blocked && !classifiedError && !stale()) {
                setNotice(
                  (prev) =>
                    prev ?? (stop ? { kind: 'run-stopped', stop } : { kind: 'connection-error' }),
                )
              }
              resolve()
            },
          },
        })
        loop = agentLoop
        if (history.length > 0) {
          agentLoop.appendHistory(
            history.map((message, index) =>
              message.role === 'user'
                ? {
                    ...message,
                    text: [afterUndo(index) ? REVERTED_NOTE : '', message.text, SENT_WITH_DOCUMENT]
                      .filter(Boolean)
                      .join('\n\n'),
                  }
                : message,
            ),
          )
        }
        if (stopped) {
          resolve()
          return
        }
        agentLoop.run(
          resume ? `${sent}\n\n${runContinueNote(resume)}` : sent,
          images.length > 0 ? images : undefined,
        )
      })
    } finally {
      if (blocked && !stale()) {
        // not sent: the message goes back into the composer, its photos back to the chips,
        // and the queue holds (the next message would be refused for the same reason)
        queueRef.current.hold()
        dropRunMessages(runId)
        turnStore.remove(runId)
        for (const photo of attached) removeMobileAiAttachment(photo.id)
        setPending([...photos, ...pendingPhotosRef.current])
        if (scope) setScope(scope)
        restoreSeqRef.current += 1
        setRestoreDraft({ text: prompt, nonce: restoreSeqRef.current })
        setNotice({ kind: 'blocked-hidden' })
      } else if (!stale()) {
        // stopped or cut off half way: what was already on screen stays
        if (partial) appendMessage({ role: 'assistant', text: partial }, runId)
        turnStore.end(runId)
        keepChat()
      }
      if (activeRunCancelRef.current === ownCancel) activeRunCancelRef.current = null
      outbound.endRun()
      try {
        await run?.finish?.()
      } catch {
        // the editor's clean-up failing must not wedge the panel
      }
      runningRef.current = false
      // broken off: the panel stays open with the notice and the way on, not the changes
      if (!answered && !stopped && toReviewRef.current === runId) toReviewRef.current = null
      setAiStreaming(false)
      // nobody is looking at the panel: say that there is something to read
      if (!panelOpenRef.current && !stopped && !stale()) {
        const lang = optionsRef.current.getLang()
        optionsRef.current.showNotice?.(
          translateMobile(lang, answered ? 'aiReplyReady' : 'aiReplyNotDone'),
          {
            label: translateMobile(lang, 'aiReplyReadyShow'),
            onPress: () => setPanelOpen(true),
          },
        )
      }
    }
  }
  runPromptRef.current = runPrompt

  /** The panel's send (composer, quick requests, resend): now, or into the queue. */
  const submitPrompt = useCallback(
    async (prompt: string, label?: string): Promise<void> => {
      if (
        !optionsRef.current.aiEnabled ||
        optionsRef.current.getOpenedDocument()?.aiAvailable === false
      ) {
        return
      }
      const meta: SendMeta = {
        photos: pendingPhotosRef.current,
        ...(label !== undefined ? { label } : {}),
        ...(scopeRef.current ? { scope: scopeRef.current } : {}),
      }
      setScope(null)
      setPending([])
      // what was said before comes first, also for the model
      if (!runningRef.current && aiMemoryRef.current.getMessages().length === 0) {
        const gen = convGenRef.current
        await loadChat()
        if (gen !== convGenRef.current) return
      }
      if (runningRef.current) {
        queueRef.current.enqueue(prompt, meta)
        return
      }
      return runPromptRef.current(prompt, meta)
    },
    [loadChat, setPending],
  )

  /** Sends the last message once more, in place of its run: nothing of that run was kept. */
  const resendLast = () => {
    if (!lastSent || runningRef.current) return
    const { runId, prompt, attachmentIds } = lastSent
    // a run that changed the document stays in the conversation with its card
    if (!cardsRef.current.some((card) => card.runId === runId)) {
      dropRunMessages(runId)
      turnStore.remove(runId)
      for (const id of attachmentIds) removeMobileAiAttachment(id)
    }
    void runPrompt(prompt, lastSent)
  }

  /** Sends the last message again for what its broken-off run left to do. */
  const continueLast = () => {
    if (!lastSent?.carryOn || runningRef.current) return
    // its photos go along again: one copy of each stays with the conversation
    for (const id of lastSent.attachmentIds) removeMobileAiAttachment(id)
    const { photos, label, scope } = lastSent
    void runPrompt(
      lastSent.prompt,
      { photos, ...(label !== undefined ? { label } : {}), ...(scope ? { scope } : {}) },
      lastSent.carryOn,
    )
  }

  const stopAll = useCallback(() => {
    queueRef.current.clear()
    activeRunCancelRef.current?.()
    abortMobileAiToolCalls()
  }, [])

  // AI-T6's "stop and turn off?" reads this store and stops through it
  useEffect(() => registerMobileAiStopAll(stopAll), [stopAll])
  useEffect(() => {
    publishMobileAiRunState({ running: aiStreaming, queued: queue.queued.length })
  }, [aiStreaming, queue.queued.length])

  // AI turned off (in settings or anywhere else): the run stops and the queue empties
  useEffect(() => {
    if (aiEnabled) return
    stopAll()
    setModelSheetOpen(false)
  }, [aiEnabled, stopAll])

  // ── the model picker ──────────────────────────────────────────────────────

  const currentModel = useMemo(
    () => mobileCurrentModel(aiSettings, chatgptStatus),
    [aiSettings, chatgptStatus],
  )
  const modelGroups = useMemo(() => mobileModelGroups(aiSettings), [aiSettings])

  const chooseModel = (provider: string, model: string) => {
    if (runningRef.current) return
    if (!mobileModelAllowed(aiSettingsRef.current, provider, model)) return
    setModelSheetOpen(false)
    setNotice((prev) => (prev?.kind === 'free-tier-model' ? null : prev))
    void client
      .setAiSettings({ selectedProvider: provider, modelPatch: { provider, model } })
      .then(setAiSettings)
      .catch(() => {})
  }

  // ── photos ────────────────────────────────────────────────────────────────

  const addPhoto = () => {
    setPhotoError(false)
    void (async () => {
      const file = await pickPhotoFile()
      if (!file) return
      try {
        const photo = await preparePhoto(file)
        setPending([...pendingPhotosRef.current, photo])
      } catch {
        setPhotoError(true)
      }
    })()
  }

  // what the settings' AI rows need beyond SettingsScreen's props (ai/settingsSlot.ts)
  const settingsSlot = useMemo<MobileAiSettingsSlot>(
    () => ({ client, applyAiSettings: setAiSettings }),
    [client],
  )

  const settingsProps: MobileAiSettingsProps = {
    aiSettings,
    chatgptStatus,
    onSelectProvider: (provider) => {
      void client.setAiSettings({ selectedProvider: provider }).then(setAiSettings)
    },
    onValidateAndSaveKey: async ({ provider, apiKey, freeOnly }) => {
      const validated = await client.validateAiKey({ provider, apiKey, freeOnly })
      if (!validated.ok) {
        throw new Error('API key validation failed.')
      }
      const meta = AI_PROVIDERS.find(({ id }) => id === provider)
      const listed = meta
        ? keyModelIdsOf(
            meta.id,
            validated.models.map((id) => ({ id })),
          )
        : []
      const model =
        freeOnly === true
          ? listed[0]
          : (meta?.models.find((id) => listed.includes(id)) ?? listed[0])
      const storeModel = model && (freeOnly === true || !aiSettings.modelByProvider[provider])
      const updated = await client.setAiSettings({
        providerKeyPatch: { provider, apiKey, freeOnly },
        ...(freeOnly === true ? { selectedProvider: provider } : {}),
        ...(storeModel ? { modelPatch: { provider, model } } : {}),
      })
      setAiSettings(updated)
    },
    onRemoveKey: async (provider) => {
      const updated = await client.setAiSettings({
        providerKeyPatch: { provider, apiKey: null },
      })
      setAiSettings(updated)
    },
    onChatgptSignIn: async (reconsent) => {
      await client.chatgptSignIn(reconsent)
      await refreshAiState()
    },
    onChatgptSignOut: async () => {
      await client.chatgptSignOut()
      await refreshAiState()
    },
  }

  const openModelSheet = () => {
    if (!runningRef.current) setModelSheetOpen(true)
  }

  // a card sits under the last message of its run (or the last one before it, if the run's went)
  const changeCards: AiPanelChangeCard[] = cards.map((card) => {
    let afterIndex = -1
    for (let i = messageRuns.length - 1; i >= 0; i -= 1) {
      if ((messageRuns[i] ?? 0) <= card.runId) {
        afterIndex = i
        break
      }
    }
    return {
      id: card.runId,
      afterIndex,
      summary: card.summary,
      state: card.state,
      ...(card.changes
        ? {
            lines: card.changes.lines,
            onShowLine: (line: number) => startReview(card.runId, line),
          }
        : {}),
      ...(card.undo ? { onUndo: () => undoCard(card.runId) } : {}),
      undoBusy: card.busy,
    }
  })

  // a run that changed the document is not asked again: it would change it twice
  const lastRunChanged = cards.some((card) => card.runId === lastSent?.runId)
  const aiLinks = options.getOpenedDocument()?.aiLinks
  const turns = messageRuns.flatMap((runId, index) => {
    const turn = turnStore.turns.get(runId)
    return turn && aiMessages[index]?.role === 'user' ? [{ ...turn, messageIndex: index }] : []
  })

  const effectiveAiEnabled = aiEnabled && options.getOpenedDocument()?.aiAvailable !== false
  const aiEditing = options.getAiEditing?.()

  const sheetPanel = createElement(AiSheetPanel, {
    aiEnabled: effectiveAiEnabled,
    aiSettings,
    chatgptStatus,
    messages: aiMessages,
    turns,
    ...(aiLinks ? { links: aiLinks } : {}),
    onFollowLink: (href: string) => {
      // the phone's panel covers the document; the dock of a wide screen stands beside it
      if (aiLinks?.follow(href) && !panelIsDocked()) yieldPanel()
    },
    streaming: aiStreaming,
    canMutate,
    readOnlyKind: aiEditing === 'readOnly',
    canPolish: aiEditing === 'text' && canMutate,
    start: options.getOpenedDocument()?.aiStart,
    spreadsheet: SPREADSHEETS.has(options.getActiveDoc()?.session.format ?? ''),
    autoSwitchedNotice: aiAutoSwitched && aiStreaming,
    recoveryNotice: notice?.kind ?? null,
    noticeResetsAt: notice?.resetsAt ?? null,
    noticeFreeCode: notice?.freeCode ?? null,
    noticeStop: notice?.stop ?? null,
    onSend: (p: string, label?: string) => void submitPrompt(p, label),
    onStop: cancel,
    // a card shows while its run lasts; the reply that follows carries the answer
    questionCard:
      inlineQuestions.activeToolCard &&
      (aiStreaming || inlineQuestions.activeToolCard.status === 'open')
        ? inlineQuestions.activeToolCard
        : null,
    onQuestionSubmit: inlineQuestions.submitToolCard,
    onQuestionSkip: inlineQuestions.skipToolCard,
    onOpenSettings: () => {
      void refreshAiState()
      optionsRef.current.openSettings()
    },
    onAcknowledgeSubscriptionNotice: () => {
      void client
        .setAiSettings({ subscriptionNoticeVersion: AI_SUBSCRIPTION_NOTICE_VERSION })
        .then(setAiSettings)
    },
    onChatgptReconsent: () => void client.chatgptSignIn(true).then(refreshAiState),
    onChatgptReconnect: () => void client.chatgptSignIn(false).then(refreshAiState),
    onRetryLast: lastSent && !lastSent.carryOn ? resendLast : undefined,
    onAnswerAgain: lastSent && !lastSent.carryOn && !lastRunChanged ? resendLast : undefined,
    onContinueRun: lastSent?.carryOn ? continueLast : undefined,
    currentModel,
    modelGroups,
    modelSheetOpen,
    onOpenModelSheet: openModelSheet,
    onCloseModelSheet: () => setModelSheetOpen(false),
    onChooseModel: chooseModel,
    changeCards,
    queue: {
      items: queue.queued,
      paused: queue.paused,
      onResume: () => queueRef.current.setPaused(false),
      onClear: () => queueRef.current.clear(),
      onUpdate: (id: string, text: string) => queueRef.current.update(id, text),
      onMove: (id: string, toIndex: number) => queueRef.current.move(id, toIndex),
      onRemove: (id: string) => queueRef.current.remove(id),
    },
    photos: pendingPhotos,
    photosAllowed: mobileModelSeesPictures(currentModel),
    onAddPhoto: addPhoto,
    onRemovePhoto: (id: string) => setPending(pendingPhotosRef.current.filter((p) => p.id !== id)),
    photoError,
    restoreDraft,
    scopeText: scope?.text ?? null,
    onClearScope: () => setScope(null),
    onReportAnswer: (answer: string) => setReportTarget({ answer, model: currentModel }),
  })
  // the address question sits with the panel: while the panel is off screen nothing is asked
  const panel = createElement(
    Fragment,
    null,
    sheetPanel,
    createElement(OutboundConfirmHost, { bridge: outbound }),
    createElement(AiReportHost, {
      client,
      target: effectiveAiEnabled ? reportTarget : null,
      onClose: () => setReportTarget(null),
    }),
  )

  const reviewed = review && cards.find((card) => card.runId === review.runId)
  const reviewLines = showableLines(reviewed?.changes)
  const reviewBar =
    review && reviewed?.changes && reviewed.state === 'applied' && !panelOpen && effectiveAiEnabled
      ? createElement(AiChangeReview, {
          summary: reviewed.summary,
          lines: reviewLines.map((line) => reviewed.changes!.lines[line]!),
          index: review.index,
          onMove: (index: number) => {
            setReview({ ...review, index })
            reviewed.changes?.show(reviewLines[index]!)
          },
          ...(reviewed.undo && !reviewed.busy && !aiStreaming
            ? {
                onUndo: () => {
                  setReview(null)
                  undoCard(reviewed.runId)
                },
              }
            : {}),
          // the panel covers the bar while it is open; closed again, the bar is back
          onOpenChat: () => setPanelOpen(true),
          onDone: () => {
            setReview(null)
            reviewed.changes?.clearMarks?.()
          },
        })
      : null

  const panelHeader = createElement(AiPanelHeader, {
    model: effectiveAiEnabled ? currentModel : null,
    busy: aiStreaming,
    onOpenModelSheet: openModelSheet,
    ...(aiMessages.length > 0
      ? {
          onNewChat: () => {
            clearConversation(optionsRef.current.getActiveDoc()?.session.docKey ?? null)
            const key = chatKey()
            if (key !== null) writeChat(key, null)
          },
        }
      : {}),
  })

  return {
    panel,
    panelHeader,
    panelOpen,
    panelReturnsFocus,
    setPanelOpen,
    review: reviewBar,
    takeSelection,
    settingsProps,
    settingsSlot,
    refreshAiState,
    send: submitPrompt,
    cancel,
    resetForDocument,
  }
}
