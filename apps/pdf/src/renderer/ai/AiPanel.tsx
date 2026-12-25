import {
  aiPanelWidthAtPointer,
  AiPanelHeader,
  AiPanelSideButton,
  AiReplyFooter,
  AiScrollToBottom,
  AiModelPicker,
  AiWorkSteps,
  workByTurn,
  AiEmptyHints,
  formatStalledRunSummary,
  useAiEscapeStop,
  useScrollToBottom,
  type AiModelPickerBridge,
  useSubscriptionUsageUpdates,
} from '@genoffice/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from 'react'
import {
  AgentLoop,
  composeWithDrive,
  toolStepLabel,
  windowMcpState,
  windowMcpUsableServers,
} from '@genoffice/agent-core'
import {
  isSubscriptionProvider,
  localModelCapabilities,
  selectAiProvider,
  type AiSettings,
  type AiProviderId,
  type AiSubscriptionUsage,
} from '@genoffice/ai-provider/browser'
import {
  AiAttachMenu,
  AiAssistantBody,
  AiBlockedNotice,
  AiChangesCard,
  AiComposer,
  usePanelDocuments,
  AiConnectPrompt,
  AiFirstConnectionNotice,
  AiInputTruncatedNotice,
  AiMark,
  AiQuestionCard,
  AiQuestionReceipt,
  isQuestionToolActivity,
  questionToolActivities,
  AiToolsUnsupportedNotice,
  AiQueueStrip,
  AI_QUEUE_LABELS,
  AiScopeQuote,
  AiSubscriptionUsageLine,
  AiTypingIndicator,
  AiUsageChip,
  addTokenUsage,
  aiSubscriptionText,
  buildMemoBatchPromptSection,
  changeStoredAiSettings,
  openGenerateForCurrentDocument,
  useAiInlineQuestions,
  useAiSendGate,
  useChatRunQueue,
  McpPermissionCard,
  McpServerButton,
  useMcpWindow,
  NO_SKILL_USE,
  SentSkillChips,
  skillChipRefsOf,
  useComposerSkills,
  panelUserSkills,
  panelProjectSkill,
  placeRemoteEntries,
  useProjectPanel,
  SkillUsedNotes,
  useSkillProposals,
  useSkillTemplates,
  type ReviewMemoItem,
  type TemplateDocument,
  type AiChangesState,
  type AiScopeQuoteData,
  type AiTokenUsageView,
  type ChatRunQueue,
  type ProjectChatEntry,
  type ProjectChatOpened,
  type ProjectMemoryLine,
  type SkillChipRef,
  type SkillUse,
} from '@genoffice/ui'
import { aiLangDirective, t as tGlobal, useI18n } from '../i18n/locale'
import { createFileNav } from '@genoffice/ui'
import { createPdfSkill } from './pdf-skill'
import { pdfNotesToReviewMemos, type PdfNoteSource } from './memo-attach'
import type { PdfAiRun, PdfRevertVerdict } from './ai-run-changes'
import { createElectronTransport } from './transport'
import {
  aiBlockedRunOf,
  mergeSubscriptionUsage,
  pdfSendNoticeDue,
  PDF_SEND_NOTICE_VERSION,
  type AiBlockedRun,
} from './ai-connection'
import { useSubscriptionConnection } from './useSubscriptionConnection'
import { PDF_NAV_SCHEME, parsePdfNavHref, type PdfNavTarget } from './pdf-nav'
import type { FileOpConfirm, PdfAiDeps, PdfAppDeps } from './tools'
import { withFollowUp, type FollowUpSelection } from '../reading/passage-cards'

/** Another editor's tool records on a reopened message, shown as one line */
type OtherEditorTools = NonNullable<ProjectChatEntry['otherEditorTools']>

// Word-parity count (same as docs/markdown): Asian chars one by one + non-Asian words
const ASIAN_RE =
  /[ᄀ-ᇿ⺀-⿟、-〿぀-ヿ㄀-ㄯ㄰-㆏㇀-ㇿ㐀-䶿一-鿿가-힯豈-﫿！-｠￠-￦]|[\uD840-\uD87F][\uDC00-\uDFFF]/g
const NON_ASIAN_WORD_RE = /[A-Za-z0-9À-ɏ]+(?:['-][A-Za-z0-9À-ɏ]+)*/g

function countWords(text: string): number {
  return (text.match(ASIAN_RE) ?? []).length + (text.match(NON_ASIAN_WORD_RE) ?? []).length
}

const PANEL_WIDTH_KEY = 'pdf-ai-panel-width'
const PANEL_WIDTH_DEFAULT = 360
const PANEL_WIDTH_MIN = 280

function clampPanelWidth(w: number): number {
  // The viewport can be transiently tiny (a WebContentsView is 0×0 until the
  // shell lays it out), so never let the ceiling drop below the minimum
  const max = Math.max(PANEL_WIDTH_MIN, Math.min(720, Math.round(window.innerWidth * 0.6)))
  return Math.min(Math.max(w, PANEL_WIDTH_MIN), max)
}

function loadPanelWidth(): number {
  const saved = Number(localStorage.getItem(PANEL_WIDTH_KEY))
  // static bounds only — clamping against the window here would bake a
  // transiently small viewport into the restored preference
  return Number.isFinite(saved) && saved > 0
    ? Math.min(Math.max(saved, PANEL_WIDTH_MIN), 720)
    : PANEL_WIDTH_DEFAULT
}

interface ToolActivity {
  name: string
  summary: string
  running?: boolean
  isError?: boolean
  output?: string
  /** Tool input (JSON); kept for question tools so a reopened chat redraws the card */
  input?: string
  /** Hide intermediate self-correcting retry failures from the normal step timeline */
  hiddenFromSteps?: boolean | undefined
}

/** Cap on a question tool's input and output kept in the transcript (the store cuts at 16,000 too) */
const QUESTION_TOOL_FIELD_MAX = 16_000

/** A question tool's input as JSON for the transcript; undefined when it cannot be written. */
function questionInputText(input: unknown): string | undefined {
  try {
    const text = JSON.stringify(input)
    return text ? text.slice(0, QUESTION_TOOL_FIELD_MAX) : undefined
  } catch {
    return undefined
  }
}

/** A stored tool activity as the transcript shows it (question tools keep their input too). */
function restoredToolOf(tool: {
  readonly name: string
  readonly summary: string
  readonly isError?: boolean | undefined
  readonly input?: string | undefined
  readonly output?: string | undefined
}): ToolActivity {
  return {
    name: tool.name,
    summary: tool.summary,
    isError: tool.isError,
    ...(isQuestionToolActivity(tool) && tool.input !== undefined ? { input: tool.input } : {}),
    output: tool.output,
  }
}

/**
 * The work steps of one reply. A restored reply draws each question tool as a
 * read-only card instead of a step; a live reply keeps its card at the foot of the chat.
 */
function ReplyToolSteps({
  lang,
  tools,
  restored,
  isError,
  active,
}: {
  lang: Lang
  tools: ToolActivity[] | undefined
  restored: boolean | undefined
  active?: boolean | undefined
  isError?: boolean | undefined
}): ReactElement | null {
  if (!tools || tools.length === 0) return null
  if (!restored) return <AiWorkSteps lang={lang} steps={tools} isError={isError} active={active} />
  return (
    <>
      <AiWorkSteps
        lang={lang}
        steps={tools.filter((tool) => !isQuestionToolActivity(tool))}
        isError={isError}
        active={active}
      />
      {questionToolActivities(tools).map((activity, k) => (
        <AiQuestionReceipt key={`q${k}`} lang={lang} activity={activity} />
      ))}
    </>
  )
}

interface ChatEntry {
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
  isError?: boolean
  /** the run stopped because its connection cannot go on: shown as the blocked notice */
  blocked?: AiBlockedRun
  /** the run failed and this user message was rolled back out of the model context */
  undelivered?: boolean
  tools?: ToolActivity[]
  /** the passage this user message targeted, frozen at send */
  scope?: AiScopeQuoteData
  /** skill chips this user message carried */
  skills?: SkillChipRef[]
  /** skill cards the model proposed in this turn (keys of useSkillProposals) */
  skillProposals?: string[]
  /** tokens the provider billed for this reply, summed across its turns (absent when unreported) */
  usage?: AiTokenUsageView
  /** project memory lines of a reopened project message (live ones come from its tools) */
  memory?: ProjectMemoryLine[]
  /** another editor's tools on a reopened project message: one summary line */
  otherEditorTools?: OtherEditorTools
  /** the run that ended with this reply changed the document: its changes card */
  changes?: { run: PdfAiRun; state: AiChangesState }
  /** came from a stored conversation: question cards are read-only */
  restored?: boolean
}

/** The document side of the changes card (App.tsx): recording a run, taking it back, its marks */
export interface PdfAiChanges {
  /** a run starts: the edits it applies from now on are recorded, the last run's marks go */
  begin(): void
  /** the run ended: what it changed (null when nothing), and its places get marked */
  end(): PdfAiRun | null
  /** take the run back while nothing was done since */
  revert(run: PdfAiRun): 'reverted' | Exclude<PdfRevertVerdict, 'ok'>
  clearMarks(): void
  /** the run whose places are marked on the pages */
  readonly markedRun: number | null
}

/** A project chat message as this panel shows it */
function entryFromProject(m: ProjectChatEntry & { skillProposals?: string[] }): ChatEntry {
  return {
    role: m.role,
    text: m.text,
    restored: true,
    tools: m.tools?.map(restoredToolOf),
    ...(m.scope ? { scope: m.scope } : {}),
    ...(m.role === 'user' && skillChipRefsOf(m.skills).length > 0
      ? { skills: skillChipRefsOf(m.skills) }
      : {}),
    ...(m.skillProposals ? { skillProposals: m.skillProposals } : {}),
    ...(m.memory.length > 0 ? { memory: m.memory } : {}),
    ...(m.otherEditorTools ? { otherEditorTools: m.otherEditorTools } : {}),
  }
}

/** the empty conversation's suggested questions (reading-assist spec 4.4); a click sends one */
const SUGGESTED_QUESTIONS = ['airQuestion1', 'airQuestion2', 'airQuestion3'] as const

/** longest selection excerpt echoed on a user bubble */
const SCOPE_TEXT_MAX = 200

type Phase = 'thinking' | 'replying' | 'working'

interface PendingConfirm {
  req: FileOpConfirm
  settle: (ok: boolean) => void
}

const MODEL_BRIDGE: AiModelPickerBridge = {
  getSettings: () => window.pdfApi.getAiSettings(),
  setSettings: (settings) => window.pdfApi.setAiSettings(settings),
  onSettingsChanged: (handler) => window.pdfApi.onAiSettingsChanged(handler),
  openModelSettings: () => window.pdfApi.openAiModelSettings().catch(() => {}),
}

export function AiPanel({
  api,
  aiChanges,
  filePath,
  onCollapse,
  preset,
  onRunDone,
  onClearSelection,
  overview,
  onCitation,
  templateDocument,
  onSkillHandoff,
}: {
  api: PdfAppDeps
  /** absent: no changes card (the panel without a document) */
  aiChanges?: PdfAiChanges
  /** Absolute path of the open PDF (chat history is keyed to it) */
  filePath?: string
  onCollapse: () => void
  /** Ribbon AI buttons push a one-shot prompt; a new nonce triggers an auto-run */
  preset?: { text: string; nonce: number } | null
  /** Fired when a run that mutated the document finishes (drives the untitled-blank auto-save) */
  onRunDone?: () => void
  /** The × on the scope chip: drop the cached selection so runs target the whole document */
  onClearSelection?: () => void
  /** the "Document overview" section shown at the top of the panel (reading assistant) */
  overview?: ReactNode
  /** a citation link was clicked: go to its page and find its quote (default: the page only) */
  onCitation?: (target: PdfNavTarget) => void
  /** the document while it can go along as a skill's template (spec 5.7) */
  templateDocument?: TemplateDocument | null
  /** this tab took a request handed over by the template flow: show the panel */
  onSkillHandoff?: () => void
}): ReactElement {
  const { lang, t } = useI18n()
  const documents = usePanelDocuments(lang)
  const [chat, setChat] = useState<ChatEntry[]>([])
  const [prompt, setPrompt] = useState('')
  const inlineQuestions = useAiInlineQuestions()
  const [attachedMemos, setAttachedMemos] = useState<ReviewMemoItem[]>([])
  const [busy, setBusy] = useState(false)
  /** messages queued while a reply runs; the pump re-runs them through send on settle */
  const msgQueueRef = useRef<ChatRunQueue<{
    skillUse: SkillUse
    files: typeof documents.attachments
  }> | null>(null)
  const msgQueue = useChatRunQueue<{ skillUse: SkillUse; files: typeof documents.attachments }>({
    busy,
    submit: (text, meta) => {
      const loop = loopRef.current
      if (!loop || loop.busy) return false
      // nothing can run right now: the message stays queued, and in front of "not connected"
      // the queue is paused so it does not start by itself after a sign-in
      if (!sendGate.admitQueued(() => msgQueueRef.current?.setPaused(true))) return false
      // the queued message starts its own run: it gets its one card
      inlineQuestions.supersedeOpen()
      send(text, null, meta.skillUse, meta.files)
      return true
    },
  })
  msgQueueRef.current = msgQueue
  /** this window's MCP servers (user MCP spec 7.5); the chips name the ones not usable now */
  const mcpWindow = useMcpWindow()
  /** the skills called with `/` or `$`: the list, the chips and the text a request gets */
  const skills = useComposerSkills({
    lang,
    editor: 'pdf',
    usableMcpServers: mcpWindow.state?.usableServers(),
    // a chip whose skill has a template runs in a new tab (spec 5.7)
    onTemplateSkill: (request) => skillTemplatesRef.current.onTemplateSkill(request),
  })
  const skillsRef = useRef(skills)
  skillsRef.current = skills
  /** the skill cards `propose_skill` shows; nothing is written before their Save */
  const skillCards = useSkillProposals({
    lang,
    // the document goes along as a template while it can be one (spec 5.7)
    templateDocument: templateDocument ?? null,
    persistSaved: (record) => persistMessage('assistant', '', [record]),
  })
  const skillCardsRef = useRef(skillCards)
  skillCardsRef.current = skillCards
  /**
   * The template flow (spec 5.6, 5.7): a chip whose skill has a template runs
   * in a new tab, a template the model used offers its new document, and the
   * request a new tab was opened for runs here once through the send gate.
   */
  const skillTemplates = useSkillTemplates({
    lang,
    editor: 'pdf',
    cards: skillCards,
    busy,
    send: (text, use) => send(text, undefined, use),
    // a template skill called with a PDF open asks where to run
    hasContent: () => api.doc() !== null && api.pageCount() > 0,
    onTaken: onSkillHandoff,
    setComposer: setPrompt,
  })
  const skillTemplatesRef = useRef(skillTemplates)
  skillTemplatesRef.current = skillTemplates
  /** the skills of the last send: a retry sends the same skill text */
  const lastSkillUseRef = useRef<SkillUse>(NO_SKILL_USE)
  const [phase, setPhase] = useState<Phase>('thinking')
  /** the scope chip's expandable preview of the selected text */
  const [scopePreviewOpen, setScopePreviewOpen] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)
  const scrollBottom = useScrollToBottom(chatRef)
  const stickToBottomRef = useRef(true)

  /**
   * The project folder (spec 5): the chip under the input, the header's chat
   * menu, the notices, and where the chat is recorded. Without a chosen
   * project everything below runs exactly as before.
   */
  const projectPanel = useProjectPanel({
    editor: 'pdf',
    lang,
    busy,
    loop: () => loopRef.current,
    onOpen: (opened) => openProjectChat(opened),
    onRemoteMessages: (entries, running) =>
      setChat((prev) =>
        placeRemoteEntries(
          prev,
          entries.map((entry) => entryFromProject(entry)),
          running,
        ),
      ),
    onNewChat: () => startNewChat(),
    consolidation: async () => {
      // the same gate as a send: nothing goes out until a provider can run
      if (!sendGate.admitQueued(() => {})) return null
      settingsRef.current = await window.pdfApi.getAiSettings()
      return { transport: transportRef.current!, gate: sendGate.peek }
    },
  })
  const projectPanelRef = useRef(projectPanel)
  projectPanelRef.current = projectPanel

  // ── Chat-history persistence (r142): same shared store Docs/Sheets use ──
  const chatIdsRef = useRef<{ projectId: string; chatId: string } | null>(null)
  /** current turn's streamed text; completed turns collect into runTextsRef */
  const segTextRef = useRef('')
  /** whole-run accumulation: one stored assistant message per run (consecutive
      assistant rows would break restore() on strict-alternation providers) */
  const runTextsRef = useRef<string[]>([])
  const runToolsRef = useRef<ToolActivity[]>([])
  /** tokens billed so far in the in-flight run (summed across turns) */
  const runUsageRef = useRef<AiTokenUsageView | undefined>(undefined)
  /** tokens billed across the panel's session (the composer chip) */
  const [sessionUsage, setSessionUsage] = useState<AiTokenUsageView | undefined>(undefined)
  const chatStore = () =>
    (
      window as Window & {
        projectApi?: {
          resolveChat(args: {
            filePath: string | null
            tempChatId?: string
          }): Promise<{ projectId: string; chatId: string }>
          appendChat(args: {
            projectId: string
            chatId: string
            role: 'user' | 'assistant'
            text: string
            tools?: Array<{ name: string; summary: string; isError?: boolean; output?: string }>
            scope?: AiScopeQuoteData
            skills?: SkillChipRef[]
          }): Promise<void>
          loadChat(args: { projectId: string; chatId: string; limit?: number }): Promise<
            Array<{
              role: 'user' | 'assistant'
              text: string
              tools?: Array<{ name: string; summary: string; isError?: boolean; output?: string }>
              scope?: AiScopeQuoteData
              skills?: unknown
            }>
          >
          rebindChat(args: {
            projectId: string
            tempChatId: string
            newFilePath: string
          }): Promise<{ projectId: string; chatId: string } | null>
        }
      }
    ).projectApi
  const persistMessage = (
    role: 'user' | 'assistant',
    text: string,
    tools?: ToolActivity[],
    scope?: AiScopeQuoteData,
    skillChips?: SkillChipRef[],
  ): void => {
    if (!text && !tools?.length) return
    // a chosen project (or this document's earlier chat) records it; otherwise the per-document store
    const recorded = projectPanelRef.current.chat.persist({
      role,
      text,
      ...(tools && tools.length > 0
        ? {
            tools: tools.map((tool) => ({
              name: tool.name,
              summary: tool.summary,
              isError: tool.isError,
              ...(tool.input ? { input: tool.input } : {}),
              output: tool.output,
            })),
          }
        : {}),
      ...(scope ? { scope } : {}),
      ...(skillChips && skillChips.length > 0 ? { skills: skillChips } : {}),
    })
    if (recorded) return
    const ids = chatIdsRef.current
    const store = chatStore()
    if (!ids || !store) return
    void store
      .appendChat({
        projectId: ids.projectId,
        chatId: ids.chatId,
        role,
        text,
        ...(tools && tools.length > 0
          ? {
              tools: tools.map((tool) => ({
                name: tool.name,
                summary: tool.summary,
                isError: tool.isError,
                ...(tool.input ? { input: tool.input } : {}),
                output: tool.output,
              })),
            }
          : {}),
        ...(scope ? { scope } : {}),
        ...(skillChips && skillChips.length > 0 ? { skills: skillChips } : {}),
      })
      .catch(() => {
        /* silent */
      })
  }
  /** persist the whole run as ONE assistant message (docs parity: restore()
      feeds these back verbatim, and providers require user/assistant
      alternation; cancelled runs persist nothing — the unanswered user
      message is filtered out by restore()) */
  const persistRun = (): void => {
    const texts = [...runTextsRef.current, segTextRef.current].filter(Boolean)
    const tools = runToolsRef.current
    segTextRef.current = ''
    runTextsRef.current = []
    runToolsRef.current = []
    if (texts.length > 0 || tools.length > 0) {
      persistMessage('assistant', texts.join('\n\n'), tools)
    }
  }
  /** bumped whenever a project chat opens: a per-document load still in flight is dropped */
  const documentChatEpochRef = useRef(0)
  const loadDocumentChat = (): void => {
    const store = chatStore()
    if (!store) return
    const epoch = documentChatEpochRef.current
    const known = chatIdsRef.current
    const resolved = known
      ? Promise.resolve(known)
      : store
          .resolveChat({ filePath: filePath || null, tempChatId: `unsaved-${Date.now()}` })
          .then((ids) => {
            chatIdsRef.current = ids
            return ids
          })
    void resolved
      .then((ids) => store.loadChat({ projectId: ids.projectId, chatId: ids.chatId, limit: 200 }))
      .then((stored) => {
        if (stored.length === 0 || epoch !== documentChatEpochRef.current) return
        // skill cards come back closed; a saved card's record is not part of the conversation
        const msgs = skillCardsRef.current.restore(stored)
        setChat((prev) => [
          ...msgs.map((m) => ({
            role: m.role,
            text: m.text,
            restored: true,
            tools: m.tools?.map(restoredToolOf),
            ...(m.scope ? { scope: m.scope } : {}),
            ...(m.role === 'user' && skillChipRefsOf(m.skills).length > 0
              ? { skills: skillChipRefsOf(m.skills) }
              : {}),
            ...(m.skillProposals ? { skillProposals: m.skillProposals } : {}),
          })),
          ...prev,
        ])
        // the next request re-reads the current text of the skills this conversation used
        skillsRef.current.restoreHistory(
          msgs.map((m) => (m.role === 'user' ? skillChipRefsOf(m.skills) : undefined)),
        )
        // a reopened conversation starts with no MCP choices of another chat (user MCP spec 7.6)
        windowMcpState()?.newConversation()
        // follow-ups after reopening continue the previous conversation
        loopRef.current?.restore(msgs.map((m) => ({ role: m.role, text: m.text })))
      })
      .catch(() => {
        /* history load failures are silent */
      })
  }
  useEffect(() => {
    loadDocumentChat()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only, like Docs
  }, [])
  /** the path the document had when the panel last looked: a new one is a save (as) */
  const savedPathRef = useRef(filePath)
  /** blank/generated PDFs get a path on first save: bind the unsaved-* history to it */
  useEffect(() => {
    if (filePath && filePath !== savedPathRef.current) {
      void projectPanelRef.current.chat.documentSaved()
    }
    savedPathRef.current = filePath
    const ids = chatIdsRef.current
    const store = chatStore()
    if (!store || !ids || !filePath || !ids.chatId.startsWith('unsaved-')) return
    void store
      .rebindChat({ projectId: ids.projectId, tempChatId: ids.chatId, newFilePath: filePath })
      .then((rebound) => {
        if (rebound?.chatId) chatIdsRef.current = rebound
      })
      .catch(() => {
        /* silent */
      })
  }, [filePath])
  // preferred = the user's chosen width (the only value persisted); panelWidth =
  // what fits the current window. Deriving the display width from the preference
  // means a transiently small window never permanently shrinks the panel.
  const preferredWidthRef = useRef(loadPanelWidth())
  const [panelWidth, setPanelWidth] = useState(() => clampPanelWidth(preferredWidthRef.current))
  const [resizing, setResizing] = useState(false)
  const asideRef = useRef<HTMLElement>(null)

  // The .ai-dock wrapper owns the animated width (docs-style 180ms slide);
  // it tracks the resizable panel width through this variable
  useEffect(() => {
    const dock = asideRef.current?.closest('.ai-dock') as HTMLElement | null
    dock?.style.setProperty('--ai-panel-width', `${panelWidth}px`)
  }, [panelWidth])
  const settingsRef = useRef<AiSettings | null>(null)

  /** the subscription providers' connection (statuses + the connect cards' actions) */
  const connection = useSubscriptionConnection()
  const connectionRef = useRef(connection)
  connectionRef.current = connection
  /** the stored AI settings as last read (refreshed on mount, window focus and every save) */
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null)
  const aiSettingsRef = useRef<AiSettings | null>(null)
  /** whether generate_image can run right now, as the app-wide AI host reports it */
  const imageGenAvailableRef = useRef(false)
  const refreshImageGen = useCallback((): void => {
    void window.pdfApi
      ?.imageGenerationAvailable()
      .then((available) => {
        imageGenAvailableRef.current = available === true
      })
      .catch(() => {
        imageGenAvailableRef.current = false
      })
  }, [])
  useEffect(() => {
    let alive = true
    const refresh = () => {
      void window.pdfApi
        ?.getAiSettings()
        .then((s) => {
          if (!alive) return
          aiSettingsRef.current = s
          setAiSettings(s)
        })
        .catch(() => {})
      refreshImageGen()
    }
    refresh()
    const off = window.pdfApi?.onAiSettingsChanged(refresh)
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      off?.()
      window.removeEventListener('focus', refresh)
    }
  }, [refreshImageGen])
  // a connection change moves the image route too (the Codex subscription generates images)
  useEffect(refreshImageGen, [refreshImageGen, connection.statuses])
  /** The send gate every editor shares: holds a request made during a status check or in front
      of the first-connection notice, refuses in front of "not connected", and writes this
      panel's settings changes ("continue with …", the acknowledged notice) onto the stored ones */
  const sendGate = useAiSendGate<{
    text: string
    scope: AiScopeQuoteData | null | undefined
    skillUse: SkillUse
    files: typeof documents.attachments
  }>({
    settings: aiSettings,
    statuses: connection.statuses,
    store: MODEL_BRIDGE,
    holdOnCheckFailure: true,
    start: (held) => send(held.text, held.scope, held.skillUse, held.files),
    acknowledgeNoticeExtra: (latest) => ({
      ...latest,
      pdfSendNoticeSeen: PDF_SEND_NOTICE_VERSION,
    }),
    onSettingsSaved: (next) => {
      aiSettingsRef.current = next
      setAiSettings(next)
    },
  })
  /** rate-limit windows the subscription CLI reported (latest per provider and window) */
  const [subscriptionUsage, setSubscriptionUsage] = useState<AiSubscriptionUsage[]>([])
  // usage a picture request reported reaches every window (the chat stream only its own)
  useSubscriptionUsageUpdates(
    () => window.pdfApi?.subscription,
    setSubscriptionUsage,
    mergeSubscriptionUsage,
  )
  /** the last turn's input was cut to fit a limit */
  const [inputTruncated, setInputTruncated] = useState(false)
  /** structured cause of the failure the loop is about to report through onError */
  const streamErrorRef = useRef<AiBlockedRun | null>(null)
  /** the provider a request would run on right now (null until the settings are read) */
  const providerChoice = aiSettings ? selectAiProvider(aiSettings, connection.statuses) : null
  /** the PDF-only sentence: kept apart from the general notice, which another editor may have acknowledged */
  const pdfNoticeDue = pdfSendNoticeDue(aiSettings, providerChoice?.connected === true)
  const acknowledgePdfNotice = useCallback(() => {
    void changeStoredAiSettings(MODEL_BRIDGE, (latest) => ({
      ...latest,
      pdfSendNoticeSeen: PDF_SEND_NOTICE_VERSION,
    })).then((next) => {
      if (!next) return
      aiSettingsRef.current = next
      setAiSettings(next)
    })
  }, [])
  const langRef = useRef(lang)
  langRef.current = lang
  const apiRef = useRef(api)
  apiRef.current = api
  const aiChangesRef = useRef(aiChanges)
  aiChangesRef.current = aiChanges
  /** the card of the run that ended: on the reply it ended with */
  const runChanges = (): Pick<ChatEntry, 'changes'> => {
    const run = aiChangesRef.current?.end() ?? null
    return run ? { changes: { run, state: 'applied' } } : {}
  }
  const onRunDoneRef = useRef(onRunDone)
  onRunDoneRef.current = onRunDone
  /** Any tool in the current run reported mutated: true */
  const runMutatedRef = useRef(false)

  /** Confirmation card for irreversible file operations; one at a time, a second request is refused */
  const [fileOpConfirm, setFileOpConfirm] = useState<FileOpConfirm | null>(null)
  const confirmRef = useRef<PendingConfirm | null>(null)
  const requestFileOpConfirm = (req: FileOpConfirm, signal?: AbortSignal): Promise<boolean> =>
    new Promise((resolve) => {
      if (confirmRef.current || signal?.aborted) {
        resolve(false)
        return
      }
      const pending: PendingConfirm = {
        req,
        settle: (ok) => {
          if (confirmRef.current !== pending) return
          confirmRef.current = null
          setFileOpConfirm(null)
          resolve(ok)
        },
      }
      confirmRef.current = pending
      setFileOpConfirm(req)
      signal?.addEventListener('abort', () => pending.settle(false), { once: true })
    })
  // another document or the panel going away answers a pending card with "no"
  useEffect(() => () => confirmRef.current?.settle(false), [filePath])

  const patchLast = (patch: Partial<ChatEntry> | ((last: ChatEntry) => Partial<ChatEntry>)) => {
    setChat((prev) => {
      const next = [...prev]
      const last = next[next.length - 1]
      if (!last || last.role !== 'assistant') return prev
      next[next.length - 1] = { ...last, ...(typeof patch === 'function' ? patch(last) : patch) }
      return next
    })
  }

  /** the transport the chat runs on; [Tidy up] on the project memory uses it too */
  const transportRef = useRef<ReturnType<typeof createElectronTransport> | null>(null)
  if (!transportRef.current) {
    transportRef.current = createElectronTransport(() => settingsRef.current!, {
      lang: () => langRef.current,
      onStreamError: (error) => {
        streamErrorRef.current = aiBlockedRunOf(error)
      },
      onSubscriptionUsage: (usage) =>
        setSubscriptionUsage((prev) => mergeSubscriptionUsage(prev, usage)),
      onInputTruncated: () => setInputTruncated(true),
    })
  }

  // The loop is built once; every mutable value goes through a ref getter
  const loopRef = useRef<AgentLoop | null>(null)
  if (!loopRef.current) {
    const deps: PdfAiDeps = {
      doc: () => apiRef.current.doc(),
      fileName: () => apiRef.current.fileName(),
      pageCount: () => apiRef.current.pageCount(),
      currentPage: () => apiRef.current.currentPage(),
      readOnly: () => apiRef.current.readOnly(),
      ocrText: (idx) => apiRef.current.ocrText(idx),
      structuredRead: () => apiRef.current.structuredRead?.() ?? null,
      // a passage card's answer handed over with its passage reaches the model as an earlier answer
      selection: () => {
        const sel = apiRef.current.selection() as FollowUpSelection | null
        return sel ? withFollowUp(sel) : null
      },
      pendingSummary: () => apiRef.current.pendingSummary(),
      outline: () => apiRef.current.outline(),
      searchIndex: () => apiRef.current.searchIndex(),
      isDeleted: (i) => apiRef.current.isDeleted(i),
      gotoPage: (p) => apiRef.current.gotoPage(p),
      addMarkup: (type, idx, rects, color) => apiRef.current.addMarkup(type, idx, rects, color),
      annotationSummary: () => apiRef.current.annotationSummary(),
      createDocument: (request) => apiRef.current.createDocument(request),
      confirmFileOp: requestFileOpConfirm,
      insertBlankPage: (afterVis) => apiRef.current.insertBlankPage(afterVis),
      setPageSize: (w, h) => apiRef.current.setPageSize(w, h),
      cropPages: (vis, rect) => apiRef.current.cropPages(vis, rect),
      replacePages: (vis) => apiRef.current.replacePages(vis),
      extractPages: (vis) => apiRef.current.extractPages(vis),
      splitPdf: (n) => apiRef.current.splitPdf(n),
      splitPages: (n) => apiRef.current.splitPages(n),
      mergePages: (n, direction, separator) => apiRef.current.mergePages(n, direction, separator),
      stamps: () => apiRef.current.stamps(),
      setStamps: (cfg) => apiRef.current.setStamps(cfg),
      annotationsOn: (idx) => apiRef.current.annotationsOn(idx),
      addNote: (idx, at, contents, color) => apiRef.current.addNote(idx, at, contents, color),
      findNoteRoot: (idx, key) => apiRef.current.findNoteRoot(idx, key),
      replyToThread: (idx, root, contents) => apiRef.current.replyToThread(idx, root, contents),
      editNote: (idx, item, contents) => apiRef.current.editNote(idx, item, contents),
      deleteMarkups: (idx, keys) => apiRef.current.deleteMarkups(idx, keys),
      deleteNoteThread: (idx, root) => apiRef.current.deleteNoteThread(idx, root),
      editText: (input) => apiRef.current.editText(input),
      moveTextBlock: (idx, block, d) => apiRef.current.moveTextBlock(idx, block, d),
      insertText: (input) => apiRef.current.insertText(input),
      addFormMark: (idx, kind, rect) => apiRef.current.addFormMark(idx, kind, rect),
      formWidgets: (idx) => apiRef.current.formWidgets(idx),
      pageBoxes: (idx) => apiRef.current.pageBoxes(idx),
      textInserts: () => apiRef.current.textInserts(),
      updateTextInsert: (id, edit) => apiRef.current.updateTextInsert(id, edit),
      moveTextInsert: (id, origin) => apiRef.current.moveTextInsert(id, origin),
      deleteTextInsert: (id) => apiRef.current.deleteTextInsert(id),
      editFonts: () => apiRef.current.editFonts(),
      formEdits: () => apiRef.current.formEdits(),
      applyOps: (ops, opts) => apiRef.current.applyOps(ops, opts),
      metadata: () => apiRef.current.metadata(),
      pageOrder: () => apiRef.current.pageOrder(),
      pageGeom: (idx) => apiRef.current.pageGeom(idx),
      listImages: () => apiRef.current.listImages(),
      isImageClaimed: (ref) => apiRef.current.isImageClaimed(ref),
      insertImage: (idx, png, rect, layer) => apiRef.current.insertImage(idx, png, rect, layer),
      transformImage: (ref, rect, layer, quarterTurns) =>
        apiRef.current.transformImage(ref, rect, layer, quarterTurns),
      replaceImage: (ref, png) => apiRef.current.replaceImage(ref, png),
      bakeImage: (ref, op, signal) => apiRef.current.bakeImage(ref, op, signal),
      deleteImage: (ref) => apiRef.current.deleteImage(ref),
      searchImages: (query, max) => apiRef.current.searchImages(query, max),
      generateImage: (op) => apiRef.current.generateImage(op),
      imageGenAvailable: () => imageGenAvailableRef.current,
      fetchImage: (url) => apiRef.current.fetchImage(url),
    }
    loopRef.current = new AgentLoop({
      transport: transportRef.current,
      sentWithDocument: true,
      // a local model that reported no tool support answers in text only
      toolsAllowed: () =>
        settingsRef.current ? localModelCapabilities(settingsRef.current).tools !== false : true,
      skill: composeWithDrive('pdf', '', () => loopRef.current?.messages ?? [], [
        createPdfSkill(deps),
        inlineQuestions.askQuestionsSkill,
        // the person's skills: use_skill, read_skill_file, propose_skill (app-run tools)
        ...panelUserSkills({
          editor: 'pdf',
          lang: () => langRef.current,
          messages: () => loopRef.current?.messages ?? [],
          // a template skill the model used offers its new document (spec 5.7)
          onUsed: (skill) => skillTemplatesRef.current.onUsed(skill),
          // use_skill names the MCP servers it expects that are not usable now (spec 8)
          mcpServerUsable: (name) => windowMcpUsableServers().has(name),
          onProposal: (proposal) => {
            skillCardsRef.current.add(proposal)
            patchLast((last) => ({
              skillProposals: [...(last.skillProposals ?? []), proposal.key],
            }))
          },
        }),
        // the chosen project folder: its context in the system prompt, project_* tools (app-run)
        ...documents.skills,
        ...panelProjectSkill({ run: projectPanel.chat.run, lang: () => langRef.current }),
      ]),
      systemSuffix: () => aiLangDirective(langRef.current),
      events: {
        onText: (text) => {
          setPhase('replying')
          segTextRef.current = text
          patchLast({ text })
        },
        onToolStart: (call) => {
          setPhase('working')
          patchLast((last) => ({
            tools: [
              ...(last.tools ?? []),
              { name: call.name, summary: toolStepLabel(call.name), running: true },
            ],
          }))
        },
        onToolExecuted: ({ call, execution }) => {
          setPhase('working')
          if (execution.mutated) runMutatedRef.current = true
          // a question card is kept whole (input and output) so a reopened chat redraws it
          const question = isQuestionToolActivity(call)
          const questionInput = question ? questionInputText(call.input) : undefined
          runToolsRef.current.push({
            name: call.name,
            summary: execution.summary,
            isError: execution.isError,
            ...(execution.hiddenFromSteps ? { hiddenFromSteps: true } : {}),
            output: execution.output?.slice(0, question ? QUESTION_TOOL_FIELD_MAX : 2000),
            ...(questionInput !== undefined ? { input: questionInput } : {}),
          })
          patchLast((last) => {
            const tools = [...(last.tools ?? [])]
            if (tools.at(-1)?.running) tools.pop()
            return {
              tools: [
                ...tools,
                {
                  name: call.name,
                  summary: execution.summary,
                  isError: execution.isError,
                  ...(execution.hiddenFromSteps ? { hiddenFromSteps: true } : {}),
                  output: execution.output?.slice(0, 2000),
                },
              ],
            }
          })
        },
        onTurnEnd: () => {
          setPhase('thinking')
          runTextsRef.current.push(segTextRef.current)
          segTextRef.current = ''
          patchLast({ streaming: false })
          setChat((prev) => [...prev, { role: 'assistant', text: '', streaming: true }])
        },
        onUsage: (usage) => {
          runUsageRef.current = addTokenUsage(runUsageRef.current, usage)
          setSessionUsage((prev) => addTokenUsage(prev, usage))
          patchLast({ usage: runUsageRef.current })
        },
        onDone: ({ text, cancelled, turnLimit, truncated, stalled }) => {
          const base = stalled
            ? formatStalledRunSummary(langRef.current, runToolsRef.current)
            : turnLimit
              ? [text, tGlobal('aiTurnLimit')].filter(Boolean).join('\n\n')
              : text || (cancelled ? tGlobal('aiStopped') : '')
          // finish_reason=length with no prose (a reasoning model that spent the whole
          // output budget thinking) must say so instead of showing the bare "(no reply)",
          // which reads like the assistant ignored the user — same handling as docs
          const final = truncated
            ? [base, tGlobal('aiTruncatedNote')].filter(Boolean).join('\n\n')
            : base
          if (cancelled) {
            segTextRef.current = ''
            runTextsRef.current = []
            runToolsRef.current = []
          } else {
            segTextRef.current = final || segTextRef.current
            persistRun()
          }
          projectPanelRef.current.finishSend()
          const changes = runChanges()
          patchLast((last) => ({
            streaming: false,
            text: final || (last.tools?.length ? last.text : tGlobal('aiNoReply')),
            tools: last.tools?.filter((tl) => !tl.running),
            ...changes,
          }))
          setBusy(false)
          if (runMutatedRef.current) {
            runMutatedRef.current = false
            onRunDoneRef.current?.()
          }
        },
        onError: (error) => {
          const blocked = streamErrorRef.current
          streamErrorRef.current = null
          if (blocked) {
            // queued messages must not be fired into the same blocked connection
            msgQueueRef.current?.hold()
            // the shown status may be stale (a login that expired mid-run): look again;
            // the connect cards show up if the provider turns out to be unusable
            if (blocked.provider && isSubscriptionProvider(blocked.provider)) {
              connectionRef.current.recheck(blocked.provider)
            }
          }
          const changes = runChanges()
          setChat((prev) => {
            const next = [...prev]
            // the loop rolled this run's user message out of the model context — surface that
            for (let i = next.length - 1; i >= 0; i--) {
              const entry = next[i]!
              if (entry.role === 'user') {
                next[i] = { ...entry, undelivered: true }
                break
              }
            }
            const last = next.at(-1)
            if (last?.role === 'assistant') {
              next[next.length - 1] = {
                ...last,
                streaming: false,
                text: error,
                isError: true,
                ...(blocked ? { blocked } : {}),
                tools: last.tools?.filter((tl) => !tl.running),
                ...changes,
              }
            }
            return next
          })
          projectPanelRef.current.finishSend()
          setBusy(false)
        },
      },
    })
  }

  useEffect(() => {
    if (stickToBottomRef.current) {
      chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight })
    }
  }, [chat, busy, fileOpConfirm, sendGate.connectChoice, sendGate.noticeDue, inputTruncated])

  const onChatScroll = (): void => {
    const el = chatRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    scrollBottom.onScroll()
  }

  /** retryScope: null = a retry that had no scope; undefined = capture the live selection */
  const send = (
    text: string,
    retryScope?: AiScopeQuoteData | null,
    /** the chosen skills: their text goes to the model, their chips onto the bubble */
    skillUse: SkillUse = NO_SKILL_USE,
    files: typeof documents.attachments = [],
  ): void => {
    const instruction = text.trim()
    const loop = loopRef.current
    if (!instruction || !loop || loop.busy) return
    stickToBottomRef.current = true
    if (!sendGate.admit({ text: instruction, scope: retryScope, skillUse, files })) {
      // nothing is sent: the request stays in the composer while the panel shows what
      // is missing (a connection) or what must be read first (the first-connection notice).
      // A request held for the status check or the notice starts by itself once the way is clear.
      setPrompt(instruction)
      return
    }
    setInputTruncated(false)
    streamErrorRef.current = null
    const scope = retryScope !== undefined ? (retryScope ?? undefined) : selectionScopeQuote()
    persistMessage('user', instruction, undefined, scope, skillUse.chips)
    segTextRef.current = ''
    runTextsRef.current = []
    runToolsRef.current = []
    runUsageRef.current = undefined
    setChat((prev) => [
      ...prev,
      {
        role: 'user',
        text: instruction,
        ...(scope ? { scope } : {}),
        ...(skillUse.chips.length > 0 ? { skills: skillUse.chips } : {}),
      },
      { role: 'assistant', text: '', streaming: true },
    ])
    setPrompt('')
    skillsRef.current.consume(skillUse)
    documents.commit(files)
    lastSkillUseRef.current = skillUse
    skillTemplatesRef.current.noteRequest(text)
    setBusy(true)
    setPhase('thinking')
    runMutatedRef.current = false
    aiChangesRef.current?.begin()
    void (async () => {
      try {
        settingsRef.current = await window.pdfApi.getAiSettings()
        // the chosen project's context for this request (after the send gate, right before the run)
        await projectPanelRef.current.prepareSend()
        // the skill text rides with this request only; the bubble and the record keep the chips
        await loop.run(instruction + skillUse.text)
      } catch (err) {
        projectPanelRef.current.finishSend()
        patchLast({
          streaming: false,
          text: err instanceof Error ? err.message : String(err),
          isError: true,
          ...runChanges(),
        })
        setBusy(false)
      }
    })()
  }

  const stop = (): void => {
    msgQueue.hold()
    loopRef.current?.cancel()
  }

  useAiEscapeStop({
    busy,
    onStop: stop,
    isBlocked: () =>
      document.fullscreenElement !== null ||
      document.querySelector('.pdf-form-design-active, .pdf-redaction-active') !== null,
  })

  /** the card's revert: the run's edits go back in one step, or the card says why not */
  const revertRun = (index: number, run: PdfAiRun): void => {
    if (busy || !aiChanges) return
    const state = aiChanges.revert(run)
    setChat((prev) => {
      const entry = prev[index]
      if (entry?.changes?.run !== run) return prev
      const next = [...prev]
      next[index] = { ...entry, changes: { run, state } }
      return next
    })
  }

  /** the conversation on screen, in the loop and in the composer's helpers goes away */
  const resetConversation = (): void => {
    stop()
    loopRef.current?.reset()
    // servers off in this chat and "always allow in this chat" go too (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    documents.reset()
    msgQueue.clear()
    sendGate.reset()
    setBusy(false)
    setChat([])
    // a new chat: the last run's marks go with its card (a stopped run's record too)
    aiChangesRef.current?.end()
    aiChangesRef.current?.clearMarks()
    skills.resetConversation()
    skillCards.reset()
    skillTemplates.reset()
    // question cards belong to the chat: an open one answers skip, all states go
    inlineQuestions.resetConversation()
  }

  /** "New chat": a new project chat when a project is chosen, else the reset as before */
  const startNewChat = (): void => {
    resetConversation()
    void projectPanelRef.current.chat.newChat()
  }

  /** a project chat, this document's earlier chat, or (no project) the per-document chat */
  const openProjectChat = (opened: ProjectChatOpened): void => {
    documentChatEpochRef.current++
    resetConversation()
    if (opened.kind === 'document') {
      loadDocumentChat()
      return
    }
    // skill cards come back closed; a saved card's record is not part of the conversation
    const msgs = skillCardsRef.current.restore(opened.entries)
    setChat(msgs.map((m) => entryFromProject(m)))
    loopRef.current?.restore(msgs.map((m) => ({ role: m.role, text: m.text })))
    skillsRef.current.restoreHistory(
      msgs.map((m) => (m.role === 'user' ? skillChipRefsOf(m.skills) : undefined)),
    )
  }

  /** "Continue with <provider>" on a blocked run: select that provider and rerun the request */
  const continueWith = (provider: AiProviderId): void => {
    if (loopRef.current?.busy) return
    const request = [...chat].reverse().find((entry) => entry.role === 'user')
    sendGate.continueWith(provider, () => {
      if (request) send(request.text, request.scope ?? null, retrySkillUse(request))
    })
  }

  /** a rerun of the last user bubble sends the last send's skill text again */
  const retrySkillUse = (entry: ChatEntry): SkillUse =>
    entry === [...chat].reverse().find((e) => e.role === 'user')
      ? lastSkillUseRef.current
      : NO_SKILL_USE

  /** the composer's typed text: the chosen skills ride along */
  const sendTyped = () => {
    const text = prompt.trim()
    if (!text && attachedMemos.length === 0) return
    inlineQuestions.supersedeOpen()
    const memoBlock = buildMemoBatchPromptSection(attachedMemos)
    const composed = memoBlock ? (text ? `${memoBlock}\n\n${text}` : memoBlock) : text
    if (attachedMemos.length > 0) setAttachedMemos([])
    skills.withSkills(composed, (skillUse) =>
      send(composed, undefined, skillUse, documents.attachments),
    )
  }

  /** Enter while a reply runs: the draft joins the queue above the composer */
  const enqueueDraft = () => {
    const text = prompt.trim()
    if (!text) return
    skills.withSkills(text, (skillUse) => enqueueWith(text, skillUse))
  }
  const enqueueWith = (text: string, skillUse: SkillUse) => {
    skillsRef.current.consume(skillUse)
    msgQueue.enqueue(text, { skillUse, files: documents.take() })
    setPrompt('')
    // a message sent while a card waits closes it: the run goes on without the answer
    // (and cannot ask again in this run)
    inlineQuestions.closeOpenCard()
  }

  // One-click AI actions from the ribbon / Ask popover; while a run is active the
  // preset lands in the composer instead of being dropped silently (markdown parity)
  useEffect(() => {
    if (!preset) return
    if (loopRef.current?.busy) setPrompt(preset.text)
    else send(preset.text)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per nonce
  }, [preset?.nonce])

  // Re-derive the display width on window resize (max is 60% of the window);
  // growing the window back restores the preferred width
  useEffect(() => {
    const onResize = (): void => setPanelWidth(clampPanelWidth(preferredWidthRef.current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const resizeCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanupRef.current?.(), [])

  /** Drag the inner panel edge to resize from the selected window side. */
  const startResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const resizer = e.currentTarget
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev: PointerEvent): void => {
      const w = clampPanelWidth(aiPanelWidthAtPointer(ev.clientX))
      preferredWidthRef.current = w
      setPanelWidth(w)
    }
    let done = false
    const cleanup = (): void => {
      if (done) return
      done = true
      resizeCleanupRef.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', cleanup)
      window.removeEventListener('pointercancel', cleanup)
      resizer.removeEventListener('lostpointercapture', cleanup)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setResizing(false)
      localStorage.setItem(PANEL_WIDTH_KEY, String(Math.round(preferredWidthRef.current)))
    }
    resizeCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', cleanup)
    window.addEventListener('pointercancel', cleanup)
    // lostpointercapture also fires if the resizer is unmounted mid-drag (panel collapse)
    resizer.addEventListener('lostpointercapture', cleanup)
    resizer.setPointerCapture(e.pointerId)
  }

  const typingLabel =
    phase === 'replying' ? t('aiReplying') : phase === 'working' ? t('aiWorking') : t('aiThinking')

  // scope chip data, read per render (App re-renders on every selection change)
  const scopeSel = api.selection() as FollowUpSelection | null
  const hasScopeSelection = !!scopeSel && scopeSel.text.trim().length > 0
  /** the scope chip's label, naming a passage card answer handed over with the selection */
  const scopeLabel = (sel: FollowUpSelection, words: number): string => {
    const label = t('aiScopeSelection', {
      page: sel.lastPage > sel.page ? `${sel.page}-${sel.lastPage}` : sel.page,
      words,
    })
    return sel.followUp ? `${label} · ${sel.followUp.heading}` : label
  }

  const selectionScopeQuote = (): AiScopeQuoteData | undefined => {
    const sel = api.selection() as FollowUpSelection | null
    const text = sel?.text.replace(/\s+/g, ' ').trim() ?? ''
    if (!sel || !text) return undefined
    return {
      label: scopeLabel(sel, countWords(text)),
      text: text.length > SCOPE_TEXT_MAX ? `${text.slice(0, SCOPE_TEXT_MAX)}…` : text,
    }
  }

  // the selection can vanish without the × (click-away, another file): close the preview too
  useEffect(() => {
    if (!hasScopeSelection) setScopePreviewOpen(false)
  }, [hasScopeSelection])

  const onCitationRef = useRef(onCitation)
  onCitationRef.current = onCitation
  /** [p.N](pdfnav://page/N?q=…) links in replies scroll the reading view to that page (and quote) */
  const pdfNav = {
    scheme: PDF_NAV_SCHEME,
    onNavigate: (href: string) => {
      const target = parsePdfNavHref(href)
      if (!target) return
      if (onCitationRef.current) onCitationRef.current(target)
      else apiRef.current.gotoPage(target.page)
    },
  }
  // [name](filenav:///abs/path) citations open the cited file in its own app
  const fileNav = createFileNav((path) => {
    void window.pdfApi.openSourcePath(path)
  })

  const chatRows = workByTurn(chat, busy, isQuestionToolActivity)

  return (
    <aside
      ref={asideRef}
      className={`copilot${resizing ? ' ai-panel-resizing' : ''}`}
      style={{ width: '100%' }}
      dir={lang === 'ar' || lang === 'he' ? 'rtl' : undefined}
    >
      <div
        className="ai-panel-resizer"
        onPointerDown={startResize}
        role="separator"
        aria-orientation="vertical"
        aria-label={aiSubscriptionText(lang, 'aiAssistant')}
      />
      <AiPanelHeader
        lang={lang}
        chatMenu={projectPanel.chatMenu}
        actions={
          <>
            <AiPanelSideButton
              lang={lang}
              onMove={(side) => window.pdfApi.setAiPanelPrefs({ side })}
            />
            {chat.length > 0 && (
              <button
                type="button"
                className="ai-header-btn"
                onClick={startNewChat}
                data-tip={t('aiNewChat')}
                aria-label={t('aiNewChat')}
              >
                <IconNewChat />
              </button>
            )}
            <button
              type="button"
              className="ai-header-btn ai-panel-collapse"
              onClick={onCollapse}
              data-tip={t('aiCollapsePanel')}
              aria-label={t('aiCollapsePanel')}
            >
              <IconCollapse />
            </button>
          </>
        }
      />

      {overview}

      <div className="ai-chat" ref={chatRef} onScroll={onChatScroll}>
        {chat.length === 0 && (
          <div className="ai-chat-empty">
            <div className="ai-chat-empty-badge" aria-hidden="true">
              <AiMark size={24} />
            </div>
            <div className="ai-chat-empty-title">{t('aiEmptyTitle')}</div>
            <div className="ai-chat-empty-body">{t('aiEmptyBody')}</div>
            <div className="ai-quick-actions">
              <button
                type="button"
                className="ai-quick-btn"
                onClick={() =>
                  send(t(hasScopeSelection ? 'aiQuickSummarySelPrompt' : 'aiQuickSummaryPrompt'))
                }
              >
                {t('aiQuickSummary')}
              </button>
              <button
                type="button"
                className="ai-quick-btn"
                onClick={() =>
                  send(
                    t(hasScopeSelection ? 'aiQuickKeyPointsSelPrompt' : 'aiQuickKeyPointsPrompt'),
                  )
                }
              >
                {t('aiQuickKeyPoints')}
              </button>
            </div>
            <div className="ai-suggested" role="group" aria-label={t('airSuggested')}>
              {SUGGESTED_QUESTIONS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="ai-suggested-btn"
                  data-question={key}
                  dir="auto"
                  onClick={() => send(t(key))}
                >
                  {t(key)}
                </button>
              ))}
            </div>
            <AiEmptyHints lang={lang} showSkill={Boolean(skills.composer)} />
          </div>
        )}
        {chatRows.map(({ entry, work, workBusy, workError }, i) => {
          if (entry.role === 'user') {
            return (
              <div key={i} className="ai-msg ai-msg-user">
                {entry.scope && <AiScopeQuote scope={entry.scope} />}
                <SentSkillChips lang={lang} chips={entry.skills} isAvailable={skills.isAvailable} />
                <span dir="auto">{entry.text}</span>
                {entry.undelivered && (
                  <div className="ai-msg-undelivered">
                    {t('aiUndelivered')}
                    {!busy && (
                      <button
                        className="ai-retry-btn"
                        onClick={() => send(entry.text, entry.scope ?? null, retrySkillUse(entry))}
                      >
                        {t('aiRetry')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          }
          const hasTools = (entry.tools?.length ?? 0) > 0
          if (!entry.text && !hasTools && !entry.otherEditorTools && !entry.changes) return null
          const changes = entry.changes
          const isLast = i === chat.length - 1
          const nextEntry = chat[i + 1]
          const turnEnded = nextEntry ? nextEntry.role === 'user' : !busy
          const showCopy =
            !entry.streaming && turnEnded && !entry.blocked && !entry.isError && !!entry.text
          return (
            <div
              key={i}
              className={`ai-msg ai-msg-assistant${entry.isError && !entry.blocked ? ' ai-msg-error' : ''}`}
            >
              <ReplyToolSteps
                lang={lang}
                tools={work}
                restored={entry.restored}
                active={workBusy}
                isError={workError}
              />
              <SkillUsedNotes tools={entry.tools} />
              {projectPanel.messageParts(entry)}
              {entry.skillProposals?.map((key) => skillCards.render(key))}
              {entry.blocked ? (
                <AiBlockedNotice
                  kind={entry.blocked.kind}
                  provider={entry.blocked.provider}
                  resetsAt={entry.blocked.resetsAt}
                  freeCode={entry.blocked.freeCode}
                  message={entry.text}
                  settings={aiSettings ?? {}}
                  // only the run that just stopped can be continued on another connection
                  statuses={i === chat.length - 1 && !busy ? connection.statuses : {}}
                  lang={lang}
                  onContinueWith={continueWith}
                />
              ) : (
                entry.text && (
                  <div dir="auto">
                    <AiAssistantBody
                      lang={lang}
                      text={entry.text}
                      navs={[pdfNav, fileNav]}
                      streaming={entry.streaming}
                      restored={entry.restored}
                      questionStatus={inlineQuestions.textCardStates[`m-${i}`]?.status}
                      questionAnswer={inlineQuestions.textCardStates[`m-${i}`]?.answer}
                      onQuestionSubmit={(view, answer) => {
                        inlineQuestions.markTextCard(`m-${i}`, 'submitted', answer)
                        send(inlineQuestions.formatFollowUp(lang, view, answer))
                      }}
                      onQuestionSkip={(view) => {
                        inlineQuestions.markTextCard(`m-${i}`, 'skipped')
                        send(inlineQuestions.formatFollowUp(lang, view, { kind: 'skip' }))
                      }}
                    />
                  </div>
                )
              )}
              {changes && (
                <AiChangesCard
                  lang={lang}
                  state={changes.state}
                  count={changes.run.ops}
                  lines={changes.run.lines}
                  onShowLine={(lineIdx) => {
                    const page = changes.run.lines?.[lineIdx]?.page
                    if (!page) return
                    if (onCitationRef.current) onCitationRef.current({ page })
                    else apiRef.current.gotoPage(page)
                  }}
                  canRevert={!busy && aiChanges !== undefined}
                  onRevert={() => revertRun(i, changes.run)}
                  onClearMarks={
                    aiChanges?.markedRun === changes.run.id ? aiChanges.clearMarks : undefined
                  }
                />
              )}
              {(showCopy || entry.usage) && (
                <AiReplyFooter
                  lang={lang}
                  isLast={isLast}
                  copyText={showCopy ? entry.text : undefined}
                  usage={entry.usage}
                  nextSteps={
                    isLast
                      ? {
                          context: {
                            aiVisible: true,
                            streaming: Boolean(entry.streaming),
                            completedNormally: !entry.isError && !entry.blocked,
                            editorKind: 'pdf',
                            editedDocument: Boolean(changes),
                            qualityIssueCount: 0,
                            usedSkillName: entry.skills?.[0]?.title,
                            canGenerateOtherDoc: true,
                            hasSavedPath: Boolean(filePath),
                          },
                          onGenerateOtherDoc: openGenerateForCurrentDocument,
                        }
                      : undefined
                  }
                />
              )}
            </div>
          )
        })}
        {inlineQuestions.activeToolCard && (
          <AiQuestionCard
            key={inlineQuestions.activeToolCard.id}
            lang={lang}
            view={inlineQuestions.activeToolCard.view}
            status={inlineQuestions.activeToolCard.status}
            answer={inlineQuestions.activeToolCard.answer}
            onSubmit={inlineQuestions.submitToolCard}
            onSkip={inlineQuestions.skipToolCard}
          />
        )}
        {skillTemplates.notes}
        {/* an MCP tool waiting for the person's yes (user MCP spec 7.4) */}
        <McpPermissionCard lang={lang} />
        {fileOpConfirm && (
          <div className="ai-confirm-card" role="group" aria-label={t('aiFileOpConfirmTitle')}>
            <div className="ai-confirm-title">{t('aiFileOpConfirmTitle')}</div>
            <div className="ai-confirm-summary">{fileOpConfirm.summary}</div>
            {fileOpConfirm.detail && (
              <div className="ai-confirm-detail">{fileOpConfirm.detail}</div>
            )}
            <div className="ai-confirm-warning">{t('aiFileOpConfirmWarning')}</div>
            <div className="ai-confirm-actions">
              <button
                type="button"
                className="pdf-modal-btn"
                onClick={() => confirmRef.current?.settle(false)}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className="pdf-modal-btn primary"
                onClick={() => confirmRef.current?.settle(true)}
              >
                {t('aiFileOpConfirm')}
              </button>
            </div>
          </div>
        )}
        {sendGate.connectChoice && (
          <AiConnectPrompt
            choice={sendGate.connectChoice}
            statuses={connection.statuses}
            lang={lang}
            disabled={connection.busy}
            attention={sendGate.connectAttention}
            onOpenSettings={() => void window.pdfApi.openAiModelSettings().catch(() => {})}
            onInstall={connection.install}
            onUpdate={connection.update}
            onCancelLogin={connection.cancelLogin}
            onLogin={connection.login}
            onRecheck={connection.recheck}
            onAcceptMetered={connection.acceptMetered}
            onOpenInstallHelp={connection.openInstallHelp}
            onOpenConnectHelp={connection.openConnectHelp}
          />
        )}
        {sendGate.noticeDue && (
          <AiFirstConnectionNotice
            lang={lang}
            codexKeepsHistory
            sendsWholeDocument
            onAcknowledge={sendGate.acknowledgeNotice}
          />
        )}
        {!sendGate.noticeDue && pdfNoticeDue && (
          <AiFirstConnectionNotice
            lang={lang}
            codexKeepsHistory
            sendsWholeDocument
            onAcknowledge={acknowledgePdfNotice}
          />
        )}
        {inputTruncated && (
          <AiInputTruncatedNotice lang={lang} onDismiss={() => setInputTruncated(false)} />
        )}
        {aiSettings !== null && localModelCapabilities(aiSettings).tools === false && (
          <AiToolsUnsupportedNotice lang={lang} />
        )}
        {projectPanel.notices}
        {/* In-progress state: a standalone three-dot row at the end of the stream, kept until done */}
        {busy && (
          <AiTypingIndicator
            lang={lang}
            label={typingLabel}
            paused={inlineQuestions.waitingForPerson}
          />
        )}
      </div>

      <AiScrollToBottom
        lang={lang}
        visible={scrollBottom.showButton}
        onClick={() => {
          stickToBottomRef.current = true
          scrollBottom.scrollToBottom()
        }}
      />

      <div className="ai-composer">
        {projectPanel.hint}
        {/* Above the input card, not inside its footer: the reset time is long and
            would otherwise squeeze the attach/send buttons in a narrow panel. */}
        <AiSubscriptionUsageLine
          usage={subscriptionUsage.filter(
            (entry) => providerChoice?.connected && entry.provider === providerChoice.provider,
          )}
          lang={lang}
        />
        <AiComposer
          docs={documents.docs}
          queueStrip={
            <AiQueueStrip
              items={msgQueue.queued}
              labels={AI_QUEUE_LABELS[lang]}
              onUpdate={msgQueue.update}
              onRemove={msgQueue.remove}
              onClear={msgQueue.clear}
              paused={msgQueue.paused}
              onTogglePause={msgQueue.togglePaused}
              onMove={msgQueue.move}
            />
          }
          onQueue={enqueueDraft}
          queuePlaceholder={AI_QUEUE_LABELS[lang].queuePlaceholder}
          value={prompt}
          busy={busy}
          header={
            <>
              {documents.chips}
              {(hasScopeSelection || attachedMemos.length > 0) && (
                <>
                  {attachedMemos.length > 0 && (
                    <div className="ai-review-memo-chips">
                      {attachedMemos.map((memo) => (
                        <span key={memo.id} className="ai-review-memo-chip">
                          <span>
                            {memo.location} · {memo.excerpt.slice(0, 32)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedMemos((prev) => prev.filter((m) => m.id !== memo.id))
                            }
                            aria-label="Remove memo"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {hasScopeSelection && (
                    <div className="ai-scope-row">
                      <span className="ai-scope-hint">
                        <button
                          className="ai-scope-label"
                          onClick={() => setScopePreviewOpen((v) => !v)}
                          aria-expanded={scopePreviewOpen}
                          data-tip={t('aiScopeSelectionTip')}
                        >
                          {scopeLabel(scopeSel!, countWords(scopeSel!.text))}
                        </button>
                        <button
                          className="ai-scope-clear"
                          onClick={() => {
                            setScopePreviewOpen(false)
                            onClearSelection?.()
                          }}
                          data-tip={t('aiScopeClearTitle')}
                          aria-label={t('aiScopeClearTitle')}
                        >
                          <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                            <path
                              d="M4 4l8 8M12 4l-8 8"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </span>
                      {scopePreviewOpen && (
                        <div className="ai-scope-preview">
                          {scopeSel!.text.length > 400
                            ? `${scopeSel!.text.slice(0, 400)}…`
                            : scopeSel!.text}
                          {scopeSel!.followUp && (
                            <div className="ai-scope-followup" dir="auto">
                              <strong>{scopeSel!.followUp.heading}</strong>
                              <br />
                              {scopeSel!.followUp.answer.length > 400
                                ? `${scopeSel!.followUp.answer.slice(0, 400)}…`
                                : scopeSel!.followUp.answer}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          }
          placeholder={t('aiComposerPlaceholder')}
          hintIdle={t('aiHintIdle')}
          hintBusy={t('aiHintBusy')}
          sendLabel={t('aiSend')}
          stopLabel={t('aiStop')}
          iconOnly
          lang={lang}
          showSkillButton
          footerStart={
            <>
              <AiAttachMenu
                lang={lang}
                memoAttach={{
                  listMemos: async () => {
                    const count = apiRef.current.pageCount()
                    const sources: PdfNoteSource[] = []
                    for (let p = 0; p < count; p++) {
                      if (apiRef.current.isDeleted(p)) continue
                      const ann = await apiRef.current.annotationsOn(p).catch(() => null)
                      if (!ann) continue
                      for (const th of ann.threads) {
                        sources.push({
                          id: th.key,
                          page: p + 1,
                          author: th.author || 'Reviewer',
                          text: th.contents || '',
                        })
                      }
                    }
                    return pdfNotesToReviewMemos(sources)
                  },
                  onAttachMemos: (items) =>
                    setAttachedMemos((prev) => {
                      const seen = new Set(prev.map((m) => m.id))
                      return [...prev, ...items.filter((m) => !seen.has(m.id))]
                    }),
                }}
              />
              <McpServerButton lang={lang} />
            </>
          }
          footerEnd={
            <AiModelPicker
              bridge={MODEL_BRIDGE}
              lang={lang}
              subscriptionStatuses={connection.statuses}
              onRefreshSubscriptions={connection.refresh}
            />
          }
          onChange={setPrompt}
          onSend={sendTyped}
          onStop={stop}
          skills={skills.composer}
          footerBelow={projectPanel.picker}
          footerBelowEnd={sessionUsage && <AiUsageChip usage={sessionUsage} session lang={lang} />}
        />
      </div>
    </aside>
  )
}

function Svg({ children }: { children: React.ReactNode }): ReactElement {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}

function IconNewChat(): ReactElement {
  return (
    <Svg>
      <path
        d="M13.5 7.2v-3A1.7 1.7 0 0 0 11.8 2.5H4.2a1.7 1.7 0 0 0-1.7 1.7v6.1a1.7 1.7 0 0 0 1.7 1.7h1.1v2l2.6-2h1.3"
        strokeLinejoin="round"
      />
      <path d="M12.2 9.4v4M10.2 11.4h4" />
    </Svg>
  )
}

/* Same glyph as the sheets IconCollapse (16×16 viewBox, 1.2/1.3 stroke), rendered at 15px */
function IconCollapse(): ReactElement {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      aria-hidden
    >
      {/* Mirrored: the AI panel docks on the LEFT, so the divider and arrow point left */}
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M5.5 2.5v11" />
      <path d="M12.5 8H8.1M9.8 5.9 7.7 8l2.1 2.1" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}
