/**
 * The mind map's AI panel: the same parts and rules as the other editors'
 * panels (the send gate, the connect prompt, the first-connection notice, the
 * blocked-run notice, the shared run-error wording), with the map's own skill.
 *
 * Every run is one AI turn and gets one undo point (`MapTurn`): the card under
 * the run's last reply (`AiChangesCard`) takes the turn back, the sheets it
 * added included, and the later turns with it. The topics the last run added
 * or changed are marked on the map until the next run, "clear marks", a
 * revert or a new chat. Each edit the AI makes is also an ordinary step of
 * the map's history, so Ctrl+Z works on it.
 *
 * A run can be started from outside with `request` (text plus files to
 * attach). It takes the same way as the send button: the files land in the
 * composer, the text in its box, and the send gate decides. When the gate
 * holds or refuses the request, both stay in the composer.
 */
import {
  aiPanelWidthAtPointer,
  AiAttachMenu,
  AiPanelHeader,
  AiPanelSideButton,
  AiBlockedNotice,
  AiChangesCard,
  type AiChangesState,
  AiComposer,
  AiConnectPrompt,
  AiFirstConnectionNotice,
  AiInputTruncatedNotice,
  AiMark,
  AiModelPicker,
  AiAssistantBody,
  AiQuestionCard,
  AiQuestionReceipt,
  isQuestionToolActivity,
  AiReplyFooter,
  openGenerateForCurrentDocument,
  useAiInlineQuestions,
  AiScrollToBottom,
  AiToolsUnsupportedNotice,
  type AiModelPickerBridge,
  AiQueueStrip,
  AI_QUEUE_LABELS,
  AiSubscriptionUsageLine,
  AiWorkSteps,
  workByTurn,
  formatStalledRunSummary,
  useAiEscapeStop,
  IconArrowUp,
  IconStop,
  AiEmptyHints,
  aiSubscriptionText,
  AiReplyProgress,
  AiUsageChip,
  addTokenUsage,
  type AiTokenUsageView,
  createFileNav,
  useAiSendGate,
  useChatRunQueue,
  useScrollToBottom,
  type DriveAttachPicked,
  McpPermissionCard,
  McpServerButton,
  useMcpWindow,
  NO_SKILL_USE,
  SentSkillChips,
  skillChipRefsOf,
  useComposerSkills,
  panelUserSkills,
  SkillUsedNotes,
  useSkillProposals,
  useSkillTemplates,
  createHandedRun,
  type TemplateDocument,
  type SkillChipRef,
  type SkillUse,
  docMentionActions,
  type AiComposerDocs,
  consolidateProjectMemory,
  memoryLinesOf,
  panelProjectSkill,
  ProjectChatMenu,
  ProjectFolderHintLine,
  ProjectMemoryConsolidatedLine,
  ProjectMemoryEventLine,
  memoryLineGone,
  memoryRemoveOutcome,
  type ProjectMemoryRemoveOutcome,
  ProjectNoticeLine,
  ProjectNoticeList,
  ProjectPicker,
  ProjectToolSummaryLine,
  ProjectProblemLine,
  placeRemoteEntries,
  projectAddProblem,
  projectPrepareProblem,
  type ProjectProblem,
  undoProjectMemoryConsolidation,
  useProjectChat,
  type ProjectChatEntry,
  type ProjectChatOpened,
  type ProjectMemoryLine,
  type ProjectRunPrepared,
  useSubscriptionUsageUpdates,
} from '@genoffice/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from 'react'
import {
  AgentLoop,
  composeWithDrive,
  windowMcpState,
  windowMcpUsableServers,
  toolStepLabel,
} from '@genoffice/agent-core'
import type { AgentImage, IpcStreamError } from '@genoffice/agent-core'
import type { Lang } from '@genoffice/i18n'
import type {
  AddFolderResult,
  ChatMessage,
  CreateProjectResult,
  ProjectEditor,
  ProjectFolderApi,
  ProjectId,
  ProjectListItem,
  ProjectNotice,
  ProjectScreenSection,
} from '@genoffice/project-store'
import type { AiSettings, AiProviderId, AiSubscriptionUsage } from '@genoffice/ai-provider'
import { localModelCapabilities } from '@genoffice/ai-provider/browser'
import { ATTACHMENT_IMAGE_EXTS } from '../../shared/ipc'
import type { AttachmentAddResult, AttachmentMeta, MindmapAiApi } from '../../shared/ipc'
import { t as tGlobal, useI18n } from '../i18n/locale'
import { aiLangDirective } from './lang-directive'
import { createMindmapSkill } from './mindmap-skill'
import { createFilesSkill } from './files-skill'
import { createSearchSkill } from './search-skill'
import { createElectronTransport } from './transport'
import { blockedRunFor, mergeSubscriptionUsage, type BlockedRun } from './connection'
import { useSubscriptionConnection } from './subscription-client'
import { blankNewMapSheet, type MapAiHost, MapTurn, revertTurn } from './map-tools'
import {
  addRun,
  revertChain,
  revertsLater,
  type MindmapChangeLine,
  type RunChange,
  settleRuns,
} from './run-changes'
import fileDocumentIcon from './assets/file-document.png'
import fileExcelIcon from './assets/file-excel.png'
import fileGeneralIcon from './assets/file-general.png'
import fileImageIcon from './assets/file-image.png'
import filePdfIcon from './assets/file-pdf.png'
import filePptIcon from './assets/file-ppt.png'
import fileWordIcon from './assets/file-word.png'

/** A run asked for from outside the panel (a request handed over to a new map). A new `nonce` starts one. */
export interface MindmapAiRequest {
  nonce: number
  /** what the user asked for; may be empty when only files were handed over */
  text: string
  /** files to attach before the run, in this order (local paths) */
  attachmentPaths?: readonly string[]
}

/** A run is starting: what it was sent with. */
export interface MindmapAiRunStart {
  text: string
  attachments: AttachmentMeta[]
}

/** [chip label, composer prefill] */
const STARTERS = [
  ['aiStarterNewMap', 'aiStarterNewMapPrompt'],
  ['aiStarterExpand', 'aiStarterExpandPrompt'],
  ['aiStarterTidy', 'aiStarterTidyPrompt'],
  ['aiStarterSummarize', 'aiStarterSummarizePrompt'],
] as const

/** clipboard bitmap MIME → attachment extension (matches ATTACHMENT_IMAGE_EXTS) */
const PASTE_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}
const ATTACHMENT_CARD_ICONS: Record<string, string> = Object.fromEntries(
  (
    [
      [fileWordIcon, ['doc', 'docx', 'odt']],
      [fileExcelIcon, ['xls', 'xlsx', 'xlsm', 'csv', 'tsv']],
      [filePptIcon, ['ppt', 'pptx']],
      [filePdfIcon, ['pdf']],
      [fileImageIcon, ['png', 'jpg', 'jpeg', 'gif', 'webp']],
    ] as [string, string[]][]
  ).flatMap(([icon, exts]) => exts.map((ext) => [ext, icon])),
)
const MAX_IMAGES_PER_MESSAGE = 20
const PANEL_WIDTH_KEY = 'mindmap-ai-panel-width'
const PANEL_WIDTH_DEFAULT = 360
const PANEL_WIDTH_MIN = 280
const TOOL_OUTPUT_MAX_CHARS = 2000

/** The AI part of the preload bridge. A preload from an older build may lack any of it. */
function aiApi(): Partial<MindmapAiApi> {
  return (window.mindmapApi as Partial<MindmapAiApi> | undefined) ?? {}
}

/** The project folder bridge (decision 0088), or null outside the shell or with an older preload */
function folderApi(): ProjectFolderApi | null {
  return window.projectFolderApi ?? null
}

/** The file name at the end of a folder-relative path */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

/** Stored attachment records as chips (a record without a path is not shown) */
function storedAttachments(list: ChatMessage['attachments']): AttachmentMeta[] | undefined {
  const shown = list
    ?.filter((a) => a.path)
    .map((a) => ({
      name: a.name,
      path: a.path ?? '',
      ext: a.ext ?? '',
      sizeBytes: a.sizeBytes ?? 0,
    }))
  return shown && shown.length > 0 ? shown : undefined
}

const MODEL_BRIDGE: AiModelPickerBridge = {
  getSettings: () =>
    aiApi().getAiSettings?.() ?? Promise.reject(new Error('the AI settings cannot be read')),
  setSettings: (settings) =>
    aiApi().setAiSettings?.(settings) ??
    Promise.reject(new Error('the AI settings cannot be saved')),
  onSettingsChanged: (handler) => aiApi().onAiSettingsChanged?.(handler) ?? (() => {}),
  openModelSettings: () =>
    aiApi()
      .openAiModelSettings?.()
      .catch(() => {}) ?? Promise.resolve(),
}

function formatAttachmentSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(2)} KB`
}

function clampPanelWidth(w: number): number {
  // The viewport can be tiny for a moment (a view is 0×0 until the shell lays
  // it out), so the ceiling never drops below the minimum
  const max = Math.max(PANEL_WIDTH_MIN, Math.min(720, Math.round(window.innerWidth * 0.6)))
  return Math.min(Math.max(w, PANEL_WIDTH_MIN), max)
}

function loadPanelWidth(): number {
  const saved = Number(localStorage.getItem(PANEL_WIDTH_KEY))
  return Number.isFinite(saved) && saved > 0
    ? Math.min(Math.max(saved, PANEL_WIDTH_MIN), 720)
    : PANEL_WIDTH_DEFAULT
}

/** A name for an untitled map from the first request: its first line, shortened. */
export function nameFromRequest(text: string): string {
  const line = text.split(/\r?\n/).find((each) => each.trim() !== '') ?? ''
  const clean = line.replace(/\s+/g, ' ').trim()
  return clean.length > 40 ? `${clean.slice(0, 40).trimEnd()}…` : clean
}

const MAX_MINDMAP_CHANGE_LINES = 24

function findTopicTitle(
  root: { id: string; title?: string; children?: { attached?: readonly unknown[] } } | undefined,
  targetId: string,
): string | null {
  if (!root) return null
  if (root.id === targetId) return root.title?.trim() || targetId
  const attached = root.children?.attached
  if (Array.isArray(attached)) {
    for (const child of attached) {
      const found = findTopicTitle(
        child as { id: string; title?: string; children?: { attached?: readonly unknown[] } },
        targetId,
      )
      if (found !== null) return found
    }
  }
  return null
}

function collectMindmapChangeLines(host: MapAiHost, turn: MapTurn): MindmapChangeLine[] {
  const session = host.session()
  const lines: MindmapChangeLine[] = []
  for (const [sheetKey, ids] of turn.topics) {
    let root:
      { id: string; title?: string; children?: { attached?: readonly unknown[] } } | undefined
    try {
      root = session?.sheet(sheetKey)?.rootTopic as typeof root
    } catch {
      root = undefined
    }
    for (const topicId of ids) {
      if (lines.length >= MAX_MINDMAP_CHANGE_LINES) return lines
      const title = findTopicTitle(root, topicId) ?? topicId
      const clipped = title.length > 56 ? `${title.slice(0, 55)}…` : title
      lines.push({
        kind: 'named',
        to: clipped,
        showable: true,
        sheetKey,
        topicId,
      })
    }
  }
  return lines
}

interface ToolActivity {
  name: string
  summary: string
  /** still executing: rendered as a running row, replaced in place when the tool finishes */
  running?: boolean
  isError?: boolean
  /** the call's input as JSON: kept for a question card call only, so a reopened chat can draw it */
  input?: string
  output?: string
  /** Hide intermediate self-correcting retry failures from the normal step timeline */
  hiddenFromSteps?: boolean | undefined
}

/** a question card call keeps its input and output up to the store's own cut (spec 5.1) */
const QUESTION_TOOL_FIELD_MAX_CHARS = 16_000

/** a tool call's input as the transcript keeps it (undefined when it cannot be written out) */
function toolInputText(input: unknown): string | undefined {
  if (input === undefined || input === null) return undefined
  try {
    const text = typeof input === 'string' ? input : JSON.stringify(input)
    return text ? text.slice(0, QUESTION_TOOL_FIELD_MAX_CHARS) : undefined
  } catch {
    return undefined
  }
}

/**
 * A tool's activity as the transcript keeps and shows it: a question card call
 * keeps its input and whole output (a reopened chat draws it as a read-only
 * card); any other tool keeps a short output only, as before.
 */
function keptToolActivity(tool: {
  name: string
  summary: string
  isError?: boolean
  hiddenFromSteps?: boolean
  input?: unknown
  output?: string
}): ToolActivity {
  const question = isQuestionToolActivity(tool)
  const input = question ? toolInputText(tool.input) : undefined
  const max = question ? QUESTION_TOOL_FIELD_MAX_CHARS : TOOL_OUTPUT_MAX_CHARS
  return {
    name: tool.name,
    summary: tool.summary,
    isError: tool.isError,
    ...(tool.hiddenFromSteps ? { hiddenFromSteps: true } : {}),
    ...(input !== undefined ? { input } : {}),
    output: tool.output ? tool.output.slice(0, max) : undefined,
  }
}

/**
 * A reply's tool steps. In a reopened chat each question card call is drawn in
 * its place as the read-only card (spec 5.1); live, the card shows below the chat.
 */
function ReplyToolSteps({
  lang,
  tools,
  restored,
  isError,
  active,
}: {
  lang: Lang
  tools: ToolActivity[]
  restored: boolean
  active?: boolean | undefined
  isError?: boolean | undefined
}): ReactNode {
  if (!restored) return <AiWorkSteps lang={lang} steps={tools} isError={isError} active={active} />
  const parts: ReactNode[] = []
  let steps: ToolActivity[] = []
  const flush = () => {
    if (steps.length === 0) return
    parts.push(
      <AiWorkSteps
        key={`s-${parts.length}`}
        lang={lang}
        steps={steps}
        isError={isError}
        active={active}
      />,
    )
    steps = []
  }
  for (const tool of tools) {
    if (!isQuestionToolActivity(tool)) {
      steps.push(tool)
      continue
    }
    flush()
    parts.push(<AiQuestionReceipt key={`q-${parts.length}`} lang={lang} activity={tool} />)
  }
  flush()
  return parts
}

interface ChatEntry {
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
  isError?: boolean
  /** the run stopped because its connection cannot go on: rendered as the blocked notice */
  blocked?: BlockedRun
  /** the run failed and this user message was rolled back out of the model context */
  undelivered?: boolean
  /** attachments this message took from the composer (shown read-only; a retry sends them again) */
  attachments?: AttachmentMeta[]
  /** skill chips this user message carried */
  skills?: SkillChipRef[]
  /** skill cards the model proposed in this turn (keys of useSkillProposals) */
  skillProposals?: string[]
  /** the skill text this message's request carried (live only): a retry resends it */
  skillText?: string
  tools?: ToolActivity[]
  /** tokens the provider billed for this reply (absent when unreported) */
  usage?: AiTokenUsageView
  /** a project chat's memory lines for this reply (absent: read from the live tool records) */
  memory?: ProjectMemoryLine[]
  /** a project chat's reply whose tools another editor ran: shown as one line */
  otherEditorTools?: { editor: ProjectEditor; fileRef?: string; count: number }
  /** the last reply of a run that changed the map: the id of its card's run */
  changes?: number
  /** read back from a saved chat: its question cards are read-only */
  restored?: boolean
}

/** A project chat's message as this panel shows it */
function chatEntryOf(entry: ProjectChatEntry & { skillProposals?: string[] }): ChatEntry {
  const skills = entry.role === 'user' ? skillChipRefsOf(entry.skills) : []
  const attachments = storedAttachments(entry.attachments)
  return {
    role: entry.role,
    text: entry.text,
    restored: true,
    ...(entry.tools && entry.tools.length > 0 ? { tools: entry.tools.map(keptToolActivity) } : {}),
    ...(attachments ? { attachments } : {}),
    ...(skills.length > 0 ? { skills } : {}),
    ...(entry.skillProposals ? { skillProposals: entry.skillProposals } : {}),
    ...(entry.otherEditorTools ? { otherEditorTools: entry.otherEditorTools } : {}),
    memory: entry.memory,
  }
}

/** composer chips (removable) and the read-only echo on a sent message share one renderer */
function AttachmentList({
  atts,
  previews,
  onRemove,
  removeLabel,
}: {
  atts: AttachmentMeta[]
  previews: Record<string, string>
  onRemove?: (path: string) => void
  removeLabel?: string
}) {
  const remove = (path: string) =>
    onRemove && (
      <button
        type="button"
        className="ai-attachment-thumb-remove"
        onClick={() => onRemove(path)}
        data-tip={removeLabel}
        aria-label={removeLabel}
      >
        <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden>
          <path
            d="M24 9.4L22.6 8L16 14.6L9.4 8L8 9.4l6.6 6.6L8 22.6L9.4 24l6.6-6.6l6.6 6.6l1.4-1.4l-6.6-6.6L24 9.4z"
            fill="currentColor"
          />
        </svg>
      </button>
    )
  return (
    <>
      {atts.map((a) =>
        ATTACHMENT_IMAGE_EXTS.has(a.ext) ? (
          <span key={a.path} className="ai-attachment-thumb" title={a.name}>
            {previews[a.path] ? (
              <img src={previews[a.path]} alt={a.name} />
            ) : (
              <span className="ai-attachment-thumb-pending" aria-hidden>
                <img src={fileImageIcon} alt="" />
              </span>
            )}
            {remove(a.path)}
          </span>
        ) : (
          <span key={a.path} className="ai-attachment-card" title={a.path}>
            <span className="ai-attachment-card-icon">
              <img
                src={ATTACHMENT_CARD_ICONS[a.ext] ?? fileDocumentIcon ?? fileGeneralIcon}
                alt=""
                aria-hidden
              />
            </span>
            <span className="ai-attachment-card-meta">
              <span className="ai-attachment-card-name">{a.name}</span>
              <span className="ai-attachment-card-size">{formatAttachmentSize(a.sizeBytes)}</span>
            </span>
            {remove(a.path)}
          </span>
        ),
      )}
    </>
  )
}

export interface AiPanelProps {
  /** what the AI reads and changes; kept fresh by the app */
  host: MapAiHost
  /** the map's file, null for an untitled map: the chat history is kept per file */
  filePath: string | null
  /** a run asked for from outside the panel */
  request?: MindmapAiRequest | null
  /** a run is starting (any run: typed, retried, queued or requested) */
  onRunStart?: (run: MindmapAiRunStart) => void
  onCollapse: () => void
  /** the map while it can go along as a skill's template (spec 5.7) */
  templateDocument?: TemplateDocument | null
  /** this tab took a request handed over by the template flow: show the panel */
  onSkillHandoff?: () => void
  /**
   * The run a create flow handed to this tab (the create window's request, a
   * template copy's request) ended well: the app saves an untitled map into
   * the panel's project (spec 6)
   */
  onHandedRunDone?: () => void
}

export function AiPanel({
  host,
  filePath,
  request,
  onRunStart,
  onCollapse,
  templateDocument,
  onSkillHandoff,
  onHandedRunDone,
}: AiPanelProps): ReactElement {
  const { lang, t } = useI18n()
  /** the run a create flow handed to this tab, until it ends (spec 6) */
  const handedRunRef = useRef(createHandedRun())
  const onHandedRunDoneRef = useRef(onHandedRunDone)
  onHandedRunDoneRef.current = onHandedRunDone
  const [chat, setChat] = useState<ChatEntry[]>([])
  const [prompt, setPrompt] = useState('')
  const inlineQuestions = useAiInlineQuestions()
  const [busy, setBusy] = useState(false)
  /** Claude / Codex connection: live statuses and the connect-card actions */
  const subscription = useSubscriptionConnection()
  /** the shared AI settings as last read; null until the first read answered */
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null)
  useEffect(() => {
    let alive = true
    const refresh = () => {
      const read = aiApi().getAiSettings?.()
      if (!read) return
      read
        .then((next) => {
          if (alive) setAiSettings(next)
        })
        .catch(() => {
          /* no settings bridge: the gate keeps waiting for the settings */
        })
    }
    refresh()
    const off = aiApi().onAiSettingsChanged?.(refresh)
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      off?.()
      window.removeEventListener('focus', refresh)
    }
  }, [])
  /** The send gate every editor shares: holds a request made during a status check or in front
      of the first-connection notice, refuses in front of "not connected", and writes this
      panel's settings changes ("continue with …", the acknowledged notice) onto the stored ones. */
  const sendGate = useAiSendGate<{
    text: string
    attachments: AttachmentMeta[] | undefined
    skillUse: SkillUse
  }>({
    settings: aiSettings,
    statuses: subscription.statuses,
    store: MODEL_BRIDGE,
    holdOnCheckFailure: true,
    start: (held) => {
      send(held.text, held.attachments, held.skillUse)
    },
    onSettingsSaved: setAiSettings,
  })
  const sendGateRef = useRef(sendGate)
  sendGateRef.current = sendGate
  /** rate-limit windows the subscription program reported (latest per window) */
  const [subscriptionUsage, setSubscriptionUsage] = useState<AiSubscriptionUsage[]>([])
  // usage a picture request reported reaches every window (the chat stream only its own)
  useSubscriptionUsageUpdates(
    () => window.mindmapApi?.subscription,
    setSubscriptionUsage,
    mergeSubscriptionUsage,
  )
  /** the last turn's input was cut to fit a limit; shown until dismissed */
  const [inputTruncated, setInputTruncated] = useState(false)
  /** structured cause of the last failed stream */
  const lastStreamErrorRef = useRef<IpcStreamError | null>(null)
  /** messages queued while a reply runs; the pump re-runs them through send on settle */
  const msgQueue = useChatRunQueue<{ atts: AttachmentMeta[]; skillUse: SkillUse }>({
    busy,
    submit: (text, meta) => {
      const loop = loopRef.current
      if (!loop || loop.busy) return false
      // a queued message waits instead of being refused and dropped; in front of "not
      // connected" the queue is paused so it does not start by itself after a sign-in
      if (!sendGateRef.current.admitQueued(() => msgQueueRef.current.setPaused(true))) return false
      return send(text, meta.atts, meta.skillUse)
    },
  })
  const msgQueueRef = useRef(msgQueue)
  msgQueueRef.current = msgQueue
  /** this window's MCP servers (user MCP spec 7.5); the chips name the ones not usable now */
  const mcpWindow = useMcpWindow()
  /** the skills called with `/` or `$`: the list, the chips and the text a request gets */
  const skills = useComposerSkills({
    lang,
    editor: 'mindmap',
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
    editor: 'mindmap',
    cards: skillCards,
    busy,
    send: (text, use) => send(text, undefined, use),
    // a template skill called in a map with content asks where to run
    hasContent: () => host.session() !== null && blankNewMapSheet(host) === null,
    // a template copy that brought the asking document: it goes in as an attachment
    attach: async (paths) => {
      const added = (await aiApi().addAttachmentPaths?.(paths)) ?? null
      mergeAttachments(added)
      return (added?.accepted.length ?? 0) > 0
    },
    onTaken: onSkillHandoff,
    // a template copy's request: the map goes into the project once it ends well
    onHandedRun: ({ preview }) => {
      if (!preview) handedRunRef.current.arm()
    },
    setComposer: setPrompt,
  })
  const skillTemplatesRef = useRef(skillTemplates)
  skillTemplatesRef.current = skillTemplates
  /**
   * Project folders (spec 5): the project chosen under the input, its chat and
   * where messages are recorded. With no project chosen (or no bridge) the
   * panel keeps its per-document chat exactly as before.
   */
  const projectChat = useProjectChat({
    editor: 'mindmap',
    loop: () => loopRef.current,
    onOpen: (opened) => openProjectChat(opened),
    onRemoteMessage: (entry) => showRemoteMessage(entry),
  })
  const projectChatRef = useRef(projectChat)
  projectChatRef.current = projectChat
  /** a project (or earlier document) chat is on screen: the per-document history stays away */
  const projectShownRef = useRef(false)
  /** the project lists of the picker */
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [defaultParentFolder, setDefaultParentFolder] = useState<string | undefined>(undefined)
  /** the notices the last send's project context brought (spec 5.4, 5.10) */
  const [projectNotices, setProjectNotices] = useState<ProjectNotice[]>([])
  /** "Memory tidied up (N → M) [Undo]" after the person ran [Tidy up] */
  const [consolidated, setConsolidated] = useState<{
    projectId: ProjectId
    before: number
    after: number
    backupName: string
  } | null>(null)
  const consolidatingRef = useRef(false)
  /** memory entries the person removed with [Remove] in this panel */
  const [forgotten, setForgotten] = useState<ReadonlySet<string>>(() => new Set())
  /** what the person asked for that did not happen, or a send that went without the project */
  const [projectProblem, setProjectProblem] = useState<ProjectProblem | null>(null)
  /** a reply runs (set at once by `send`, before the state renders) */
  const busyRef = useRef(busy)
  busyRef.current = busy
  /** the runs that changed the map, oldest first: each one's card can take it back */
  const [turns, setTurns] = useState<RunChange<MapTurn>[]>([])
  const [reverting, setReverting] = useState(false)
  /** the run whose changes are marked on the map, while they are */
  const [marked, setMarked] = useState<number | null>(null)
  /** the sheets whose topics carry marks */
  const markedSheetsRef = useRef(new Set<string>())
  const turnSeqRef = useRef(0)
  /** the run in flight once it changed the map: its card goes under its last reply */
  const runChangeRef = useRef<number | null>(null)
  const chatRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottomRef = useRef(true)
  const {
    showButton: showScrollBottom,
    onScroll: onScrollBottom,
    scrollToBottom,
  } = useScrollToBottom(chatRef)
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([])
  const attachmentsRef = useRef(attachments)
  attachmentsRef.current = attachments
  const sendSeqRef = useRef(0)
  const [attachNotice, setAttachNotice] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  /** data-URL previews for image attachments, keyed by path */
  const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({})
  const previewRequestedRef = useRef(new Set<string>())
  /** attachments taken by earlier sends: the files skill keeps reading them in later turns */
  const sentAttachmentsRef = useRef<AttachmentMeta[]>([])
  useEffect(() => {
    const wanted = [...attachments, ...chat.flatMap((e) => e.attachments ?? [])]
    const alive = new Set(wanted.map((a) => a.path))
    setAttachmentPreviews((prev) => {
      const stale = Object.keys(prev).filter((path) => !alive.has(path))
      if (stale.length === 0) return prev
      const next = { ...prev }
      for (const path of stale) delete next[path]
      return next
    })
    for (const path of previewRequestedRef.current) {
      if (!alive.has(path)) previewRequestedRef.current.delete(path)
    }
    for (const a of wanted) {
      if (!ATTACHMENT_IMAGE_EXTS.has(a.ext) || previewRequestedRef.current.has(a.path)) continue
      const read = aiApi().readAttachmentImage?.(a.path)
      if (!read) continue
      previewRequestedRef.current.add(a.path)
      void read
        .then((r) => {
          if (!previewRequestedRef.current.has(a.path)) return
          if (r.ok && r.base64 && r.mime) {
            setAttachmentPreviews((prev) => ({
              ...prev,
              [a.path]: `data:${r.mime};base64,${r.base64}`,
            }))
          }
        })
        .catch(() => previewRequestedRef.current.delete(a.path))
    }
  }, [attachments, chat])
  const availableAttachments = (): AttachmentMeta[] => {
    const seen = new Set<string>()
    return [...sentAttachmentsRef.current, ...attachmentsRef.current].filter((a) => {
      if (seen.has(a.path)) return false
      seen.add(a.path)
      return true
    })
  }
  const showAttachNotice = (lines: string[]) => {
    if (lines.length === 0) return
    setAttachNotice(lines.join('; '))
    window.setTimeout(() => setAttachNotice(null), 5000)
  }
  /** files accepted by the main process join the composer (the ref at once, for a send in the same tick) */
  const mergeAttachments = (result: AttachmentAddResult | null) => {
    if (!result) return
    if (result.accepted.length > 0) {
      const seen = new Set(attachmentsRef.current.map((a) => a.path))
      const next = [...attachmentsRef.current, ...result.accepted.filter((a) => !seen.has(a.path))]
      attachmentsRef.current = next
      setAttachments(next)
    }
    showAttachNotice(result.rejected)
  }
  const pickAttachments = async () => {
    const pick = aiApi().pickAttachments
    if (pick) mergeAttachments(await pick())
  }
  const addPaths = async (paths: string[]) => {
    const add = aiApi().addAttachmentPaths
    if (add && paths.length > 0) mergeAttachments(await add(paths))
  }
  /** Drive files the person ticked: attached like files from this PC, notes beside them */
  const attachFromDrive = async ({ paths, notes }: DriveAttachPicked) => {
    const added = paths.length > 0 ? await aiApi().addAttachmentPaths?.(paths) : null
    mergeAttachments({
      accepted: added?.accepted ?? [],
      rejected: [...(added?.rejected ?? []), ...notes],
    })
  }

  /** The `@` document list in the input attaches through the same route as the buttons */
  const docMention: AiComposerDocs = {
    lang,
    ...docMentionActions({
      lang,
      add: async (paths) => (await aiApi().addAttachmentPaths?.(paths)) ?? null,
      merge: mergeAttachments,
    }),
    attachments,
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const pathOf = aiApi().getPathForFile
    if (!pathOf) return
    await addPaths(Array.from(e.dataTransfer.files).map(pathOf).filter(Boolean))
  }
  /** pasted files with a local path go the usual way; pictures without one (screenshots) go to a temporary file first */
  const onPasteFiles = async (files: File[]) => {
    const api = aiApi()
    const paths: string[] = []
    for (const f of files) {
      const path = api.getPathForFile?.(f) ?? ''
      if (path) {
        paths.push(path)
        continue
      }
      const ext = PASTE_MIME_EXT[f.type] ?? f.name.split('.').pop()?.toLowerCase() ?? 'bin'
      if (api.addPastedImage) mergeAttachments(await api.addPastedImage(await f.arrayBuffer(), ext))
    }
    await addPaths(paths)
  }
  const removeAttachment = (path: string) => {
    const next = attachmentsRef.current.filter((a) => a.path !== path)
    attachmentsRef.current = next
    setAttachments(next)
  }
  /** picture attachments go to the model as pictures (5 MB each, a limited number per message) */
  const collectImages = async (atts: AttachmentMeta[]): Promise<AgentImage[]> => {
    const imageAtts = atts.filter((a) => ATTACHMENT_IMAGE_EXTS.has(a.ext))
    const images: AgentImage[] = []
    const failures: string[] = []
    const read = aiApi().readAttachmentImage
    for (const att of imageAtts.slice(0, MAX_IMAGES_PER_MESSAGE)) {
      const result = read ? await read(att.path) : { ok: false as const }
      if (result.ok && result.base64 && result.mime) {
        images.push({ base64: result.base64, mime: result.mime })
      } else {
        failures.push(result.error ?? t('aiImageReadFail', { name: att.name }))
      }
    }
    if (imageAtts.length > MAX_IMAGES_PER_MESSAGE) {
      failures.push(t('aiTooManyImages', { max: MAX_IMAGES_PER_MESSAGE }))
    }
    showAttachNotice(failures)
    return images
  }
  // preferred = the width the user chose (the one value kept); panelWidth = what fits the window now
  const preferredWidthRef = useRef(loadPanelWidth())
  const [panelWidth, setPanelWidth] = useState(() => clampPanelWidth(preferredWidthRef.current))
  const [resizing, setResizing] = useState(false)
  const asideRef = useRef<HTMLElement>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    const dock = asideRef.current?.closest('.ai-dock') as HTMLElement | null
    dock?.style.setProperty('--ai-panel-width', `${panelWidth}px`)
  }, [panelWidth])

  const settingsRef = useRef<AiSettings | null>(null)
  /** whether generate_image can run, as the main process answers (refreshed with the connection and before each run) */
  const imageGenAvailableRef = useRef(false)
  const refreshImageGenAvailable = useCallback(
    (): Promise<void> =>
      // tests render the panel without a full preload bridge: a missing call must not take it down
      Promise.resolve()
        .then(() => window.mindmapApi.aiToolCapabilities())
        .then((capabilities) => {
          imageGenAvailableRef.current = capabilities?.imageGeneration?.available === true
        })
        .catch(() => {
          imageGenAvailableRef.current = false
        }),
    [],
  )
  // a connection that came or went changes which image route can run
  useEffect(() => {
    const refresh = () => void refreshImageGenAvailable()
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refreshImageGenAvailable, subscription.statuses])
  const langRef = useRef(lang)
  langRef.current = lang
  const hostRef = useRef(host)
  hostRef.current = host
  const onRunStartRef = useRef(onRunStart)
  onRunStartRef.current = onRunStart
  const filePathRef = useRef(filePath)
  /** the instruction of the run in flight: labels its undo point, and the header retry sends it again */
  const runInstructionRef = useRef('')
  /** the skills of the last send: a retry sends the same skill text */
  const lastSkillUseRef = useRef<SkillUse>(NO_SKILL_USE)
  /** the undo point of the run in flight */
  const turnRef = useRef<MapTurn | null>(null)
  /** an untitled map was already given a name from a request */
  const namedRef = useRef(false)
  /** tool activity of the whole run, for the saved transcript */
  const runToolsRef = useRef<ToolActivity[]>([])
  /** tokens billed so far in the run in flight (summed across turns) */
  const runUsageRef = useRef<AiTokenUsageView | undefined>(undefined)
  /** tokens billed across the panel's session (the composer chip) */
  const [sessionUsage, setSessionUsage] = useState<AiTokenUsageView | undefined>(undefined)
  const chatIdsRef = useRef<{ projectId: string; chatId: string } | null>(null)
  /** messages sent before resolveChat answered, written once the chat id is known */
  const pendingPersistRef = useRef<
    Array<{
      role: 'user' | 'assistant'
      text: string
      tools?: ToolActivity[]
      attachments?: AttachmentMeta[]
      skillChips?: SkillChipRef[]
    }>
  >([])

  const patchLast = (patch: Partial<ChatEntry> | ((last: ChatEntry) => Partial<ChatEntry>)) => {
    setChat((prev) => {
      const next = [...prev]
      const last = next[next.length - 1]
      if (!last || last.role !== 'assistant') return prev
      next[next.length - 1] = { ...last, ...(typeof patch === 'function' ? patch(last) : patch) }
      return next
    })
  }

  const persistMessage = (
    role: 'user' | 'assistant',
    text: string,
    tools?: ToolActivity[],
    atts?: AttachmentMeta[],
    skillChips?: SkillChipRef[],
  ) => {
    // a project chat records the message in the project folder (spec 5.3)
    if (
      projectChatRef.current.persist({
        role,
        text,
        ...(tools && tools.length > 0 ? { tools } : {}),
        ...(atts && atts.length > 0 ? { attachments: atts } : {}),
        ...(skillChips && skillChips.length > 0 ? { skills: skillChips } : {}),
      })
    )
      return
    persistDocumentMessage(role, text, tools, atts, skillChips)
  }

  /** the per-document chat store, as before project folders */
  const persistDocumentMessage = (
    role: 'user' | 'assistant',
    text: string,
    tools?: ToolActivity[],
    atts?: AttachmentMeta[],
    skillChips?: SkillChipRef[],
  ) => {
    const ids = chatIdsRef.current
    if (!window.projectApi) return
    if (!ids) {
      pendingPersistRef.current.push({ role, text, tools, attachments: atts, skillChips })
      return
    }
    void window.projectApi
      .appendChat({
        projectId: ids.projectId,
        chatId: ids.chatId,
        role,
        text,
        ...(tools && tools.length > 0 ? { tools } : {}),
        ...(atts && atts.length > 0 ? { attachments: atts } : {}),
        ...(skillChips && skillChips.length > 0 ? { skills: skillChips } : {}),
      })
      .catch(() => {
        /* the transcript is a convenience: failures are silent */
      })
  }

  /** Marks the topics a run added or changed, on every sheet it touched; the sheets it left lose theirs. */
  const showMarks = (runId: number, turn: MapTurn): void => {
    const host = hostRef.current
    for (const key of markedSheetsRef.current) {
      if (!turn.topics.has(key)) host.controllerOf(key)?.setAiMarks([])
    }
    markedSheetsRef.current = new Set(turn.topics.keys())
    for (const [key, ids] of turn.topics) host.controllerOf(key)?.setAiMarks(ids)
    setMarked(runId)
  }
  const showMarksRef = useRef(showMarks)
  showMarksRef.current = showMarks

  /** Takes the marks off the map. */
  const clearMarks = (): void => {
    for (const key of markedSheetsRef.current) hostRef.current.controllerOf(key)?.setAiMarks([])
    markedSheetsRef.current = new Set()
    setMarked(null)
  }

  // The loop is built once; every value that changes goes through a ref
  const transportRef = useRef<ReturnType<typeof createElectronTransport> | null>(null)
  if (!transportRef.current) {
    transportRef.current = createElectronTransport(() => settingsRef.current!, {
      getLang: () => langRef.current,
      onStreamError: (error) => {
        lastStreamErrorRef.current = error
      },
      onSubscriptionUsage: (usage) =>
        setSubscriptionUsage((prev) => mergeSubscriptionUsage(prev, usage)),
      onInputTruncated: () => setInputTruncated(true),
    })
  }

  const loopRef = useRef<AgentLoop<MapTurn> | null>(null)
  if (!loopRef.current) {
    loopRef.current = new AgentLoop<MapTurn>({
      transport: transportRef.current,
      sentWithDocument: true,
      // a local model that reported no tool support answers in text only
      toolsAllowed: () =>
        settingsRef.current ? localModelCapabilities(settingsRef.current).tools !== false : true,
      skill: composeWithDrive('mindmap+search', '', () => loopRef.current?.messages ?? [], [
        createMindmapSkill({
          host: () => hostRef.current,
          turn: () => turnRef.current,
          imageGenAvailable: () => imageGenAvailableRef.current,
          // the model names an attachment; only files the panel shows can be found
          attachmentPath: (name) =>
            availableAttachments().find((attachment) => attachment.name === name)?.path ?? null,
          attachmentNames: () =>
            availableAttachments()
              .filter((attachment) => ATTACHMENT_IMAGE_EXTS.has(attachment.ext))
              .map((attachment) => attachment.name),
        }),
        createSearchSkill(),
        inlineQuestions.askQuestionsSkill,
        createFilesSkill(availableAttachments),
        // the person's skills: use_skill, read_skill_file, propose_skill (app-run tools)
        ...panelUserSkills({
          editor: 'mindmap',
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
        // the chosen project: its context and the app-run project tools (adds nothing without one)
        ...panelProjectSkill({ run: projectChat.run, lang: () => langRef.current }),
      ]),
      // the run's one undo point: the loop hands it back with the first tool that changed the map
      captureSnapshot: () => (turnRef.current ??= new MapTurn()),
      systemSuffix: () => aiLangDirective(langRef.current),
      events: {
        onText: (text) => patchLast({ text }),
        onToolStart: (call) => {
          patchLast((last) => ({
            tools: [
              ...(last.tools ?? []),
              { name: call.name, summary: toolStepLabel(call.name), running: true },
            ],
          }))
        },
        onToolExecuted: ({ call, execution, snapshotBefore }) => {
          if (snapshotBefore !== undefined) {
            const id = ++turnSeqRef.current
            runChangeRef.current = id
            setTurns((prev) =>
              addRun(prev, { id, point: snapshotBefore, state: 'applied', count: 0 }),
            )
          }
          const runId = runChangeRef.current
          if (execution.mutated && runId !== null && turnRef.current) {
            const count = turnRef.current.topicCount
            const lines = collectMindmapChangeLines(hostRef.current, turnRef.current)
            setTurns((prev) =>
              prev.map((run) => (run.id === runId ? { ...run, count, lines } : run)),
            )
            showMarksRef.current(runId, turnRef.current)
          }
          const activity = keptToolActivity({
            name: call.name,
            summary: execution.summary,
            isError: execution.isError,
            hiddenFromSteps: execution.hiddenFromSteps,
            input: call.input,
            output: execution.output,
          })
          runToolsRef.current.push(activity)
          patchLast((last) => {
            // the running row pushed by onToolStart is swapped out (a call that never ran has none)
            const tools = [...(last.tools ?? [])]
            if (tools.at(-1)?.running) tools.pop()
            return { tools: [...tools, activity] }
          })
        },
        onTurnEnd: () => {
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
          const final = truncated
            ? [base, tGlobal('aiTruncatedNote')].filter(Boolean).join('\n\n')
            : base
          const changes = runChangeRef.current
          runChangeRef.current = null
          patchLast((last) => ({
            streaming: false,
            text: final || (last.tools?.length ? last.text : tGlobal('aiNoReply')),
            tools: last.tools?.filter((tl) => !tl.running),
            ...(changes !== null ? { changes } : {}),
          }))
          persistMessage('assistant', final, runToolsRef.current)
          void projectChatRef.current.finishSend()
          turnRef.current = null
          setBusy(false)
          // a handed-over run that ended well: the map goes into the project
          if (handedRunRef.current.settle(!cancelled)) onHandedRunDoneRef.current?.()
        },
        onError: (error) => {
          // a connection that cannot go on gets the blocked notice (with "continue with …") instead of an error line
          const blocked = blockedRunFor(error, lastStreamErrorRef.current)
          // the next queued message would only meet the same block
          if (blocked) msgQueueRef.current.hold()
          // once a tool ran the message was delivered; a later turn failing is not a send failure
          const undelivered = runToolsRef.current.length === 0
          const changes = runChangeRef.current
          runChangeRef.current = null
          setChat((prev) => {
            const next = [...prev]
            for (let i = undelivered ? next.length - 1 : -1; i >= 0; i--) {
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
                ...(changes !== null ? { changes } : {}),
                tools: last.tools?.filter((tl) => !tl.running),
              }
            }
            return next
          })
          void projectChatRef.current.finishSend()
          turnRef.current = null
          setBusy(false)
          // a failed make writes nothing: the map stays untitled
          handedRunRef.current.settle(false)
        },
      },
    })
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      loopRef.current?.cancel()
    }
  }, [])

  // ── the transcript: bound to the file, the earlier conversation restored ──
  /** the per-document chat: bound to the file once, then its stored messages shown */
  const loadDocumentChat = (): void => {
    const api = window.projectApi
    if (!api) return
    const known = chatIdsRef.current
    const resolved = known
      ? Promise.resolve(known)
      : api
          .resolveChat({
            filePath: filePathRef.current ?? null,
            tempChatId: `unsaved-${Date.now()}`,
          })
          .then((ids) => {
            chatIdsRef.current = ids
            for (const msg of pendingPersistRef.current.splice(0)) {
              persistDocumentMessage(msg.role, msg.text, msg.tools, msg.attachments, msg.skillChips)
            }
            return ids
          })
    void resolved
      .then((ids) => api.loadChat({ projectId: ids.projectId, chatId: ids.chatId, limit: 200 }))
      .then((stored) => {
        // a project chat took the panel meanwhile: it keeps it
        if (stored.length === 0 || projectShownRef.current) return
        // skill cards come back closed; a saved card's record is not part of the conversation
        const msgs = skillCardsRef.current.restore(stored)
        let applied = false
        const restoredAtts = (m: (typeof msgs)[number]): AttachmentMeta[] | undefined =>
          m.attachments
            ?.filter((a) => a.path)
            .map((a) => ({
              name: a.name,
              path: a.path ?? '',
              ext: a.ext ?? '',
              sizeBytes: a.sizeBytes ?? 0,
            }))
        setChat((prev) => {
          // a message sent while the history was loading wins over the history
          if (prev.length > 0) return prev
          applied = true
          return msgs.map((m) => ({
            role: m.role,
            text: m.text,
            restored: true,
            tools: m.tools?.map(keptToolActivity),
            attachments: restoredAtts(m),
            ...(m.role === 'user' && skillChipRefsOf(m.skills).length > 0
              ? { skills: skillChipRefsOf(m.skills) }
              : {}),
            ...(m.skillProposals ? { skillProposals: m.skillProposals } : {}),
          }))
        })
        // the next request re-reads the current text of the skills this conversation used
        if (applied) {
          skillsRef.current.restoreHistory(
            msgs.map((m) => (m.role === 'user' ? skillChipRefsOf(m.skills) : undefined)),
          )
        }
        if (applied && !loopRef.current?.busy) {
          // a reopened conversation starts with no MCP choices of another chat (user MCP spec 7.6)
          windowMcpState()?.newConversation()
          loopRef.current?.restore(msgs.map((m) => ({ role: m.role, text: m.text })))
          const seen = new Set(sentAttachmentsRef.current.map((a) => a.path))
          for (const a of msgs.flatMap((m) => restoredAtts(m) ?? [])) {
            if (seen.has(a.path)) continue
            seen.add(a.path)
            sentAttachmentsRef.current.push(a)
          }
        }
      })
      .catch(() => {
        /* a history that cannot be loaded is not shown */
      })
  }
  useEffect(() => {
    loadDocumentChat()
    // once, when the panel opens; a project chosen later swaps the chat itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** after an untitled map's first save, the unsaved-* history moves to the real path */
  useEffect(() => {
    const previous = filePathRef.current
    filePathRef.current = filePath
    // saved under a new path (first save, save as): a project chat goes on and notes the map (spec 5.3.6)
    if (filePath && filePath !== previous) void projectChatRef.current.documentSaved()
    const ids = chatIdsRef.current
    if (!window.projectApi || !ids || !filePath || !ids.chatId.startsWith('unsaved-')) return
    void window.projectApi
      .rebindChat({ projectId: ids.projectId, tempChatId: ids.chatId, newFilePath: filePath })
      .then((r) => {
        if (r?.chatId) chatIdsRef.current = r
      })
      .catch(() => {
        /* silent */
      })
  }, [filePath])

  useEffect(() => {
    if (stickToBottomRef.current) {
      chatRef.current?.scrollTo?.({ top: chatRef.current.scrollHeight })
    }
  }, [chat, busy])

  const onChatScroll = (): void => {
    const el = chatRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    onScrollBottom()
  }

  /** a request made before this window's project was known: sent once it is */
  const heldUntilReadyRef = useRef<(() => void) | null>(null)

  /** false when nothing was started (empty text, a run already active, or the gate held or refused it) */
  const send = (
    text: string,
    attachmentsOverride?: AttachmentMeta[],
    /** the chosen skills: their text goes to the model, their chips onto the bubble */
    skillUse: SkillUse = NO_SKILL_USE,
  ): boolean => {
    const instruction = text.trim()
    const loop = loopRef.current
    if (!instruction || !loop || loop.busy) return false
    // the window's project is not known yet (the panel just opened): the request waits for it,
    // so it goes to the right chat with the right context (spec 5.2, 6)
    if (projectChatRef.current.available && !projectChatRef.current.ready) {
      heldUntilReadyRef.current = () => {
        send(text, attachmentsOverride, skillUse)
      }
      return false
    }
    // Nothing connected, or the first-connection notice not acknowledged: nothing is sent, the
    // composer keeps the text and the files, and the dock above it says what to do. A request
    // made during a status check or in front of the notice is held and starts by itself.
    if (!sendGate.admit({ text: instruction, attachments: attachmentsOverride, skillUse })) {
      return false
    }
    // a new message closes a card still waiting (its call answers "skip") and allows a new one
    inlineQuestions.supersedeOpen()
    lastStreamErrorRef.current = null
    setInputTruncated(false)
    // a new run: the last one's marks come off the map
    clearMarks()
    runChangeRef.current = null
    // the message takes the composer's attachments: echoed on the bubble, pictures to the model, files via the skill
    const sentAtts = attachmentsOverride ?? attachmentsRef.current
    if (sentAtts.length > 0) {
      const seen = new Set(sentAttachmentsRef.current.map((a) => a.path))
      sentAttachmentsRef.current = [
        ...sentAttachmentsRef.current,
        ...sentAtts.filter((a) => !seen.has(a.path)),
      ]
      if (!attachmentsOverride) {
        attachmentsRef.current = []
        setAttachments([])
      }
    }
    stickToBottomRef.current = true
    runInstructionRef.current = instruction
    turnRef.current = new MapTurn()
    runToolsRef.current = []
    runUsageRef.current = undefined
    // an untitled map takes its tab name from the first request
    if (!namedRef.current && hostRef.current.isUntitled()) {
      const name = nameFromRequest(instruction)
      if (name) {
        namedRef.current = true
        aiApi().setProvisionalTitle?.(name)
      }
    }
    onRunStartRef.current?.({ text: instruction, attachments: sentAtts })
    setChat((prev) => [
      ...prev,
      {
        role: 'user',
        text: instruction,
        attachments: sentAtts.length > 0 ? sentAtts : undefined,
        ...(skillUse.chips.length > 0 ? { skills: skillUse.chips, skillText: skillUse.text } : {}),
      },
      { role: 'assistant', text: '', streaming: true },
    ])
    setPrompt('')
    skillsRef.current.consume(skillUse)
    lastSkillUseRef.current = skillUse
    skillTemplatesRef.current.noteRequest(text)
    setBusy(true)
    busyRef.current = true
    persistMessage('user', instruction, undefined, sentAtts, skillUse.chips)
    // Stop or New chat during the reads before the run bump the sequence; a stale send never starts the loop
    const seq = ++sendSeqRef.current
    void (async () => {
      try {
        const settings = await aiApi().getAiSettings?.()
        if (!settings) throw new Error(tGlobal('aiUnknownError'))
        settingsRef.current = settings
        // a request held for the connection check goes out the moment the check ends
        await refreshImageGenAvailable()
        const images = sentAtts.length > 0 ? await collectImages(sentAtts) : []
        if (!mountedRef.current || seq !== sendSeqRef.current) return
        // the chosen project's context is read now and holds for this request (spec 5.4)
        const prepared = await projectChatRef.current.prepareSend()
        if (!mountedRef.current || seq !== sendSeqRef.current) {
          void projectChatRef.current.finishSend()
          return
        }
        showPreparedNotices(prepared)
        // the skill text rides with this request only; the bubble and the record keep the chips
        await loop.run(instruction + skillUse.text, images.length > 0 ? images : undefined)
      } catch (err) {
        void projectChatRef.current.finishSend()
        if (!mountedRef.current || seq !== sendSeqRef.current) return
        patchLast({
          streaming: false,
          text: err instanceof Error ? err.message : String(err),
          isError: true,
        })
        turnRef.current = null
        setBusy(false)
      }
    })()
    return true
  }

  // callbacks that outlive a render (the requested run below) send with the latest gate
  const sendRef = useRef(send)
  sendRef.current = send

  /** a send whose reads before the run are still going: cancelling it drops the empty reply and marks the message undelivered */
  const cancelPendingSend = (): void => {
    sendSeqRef.current++
    setChat((prev) => {
      const last = prev.at(-1)
      if (!last || last.role !== 'assistant' || !last.streaming || last.text) return prev
      const rest = prev.slice(0, -1)
      const user = rest.at(-1)
      if (user?.role === 'user') rest[rest.length - 1] = { ...user, undelivered: true }
      return rest
    })
    turnRef.current = null
    setBusy(false)
  }

  /** Enter while a reply runs: the draft joins the queue above the composer */
  const enqueueDraft = () => {
    const text = prompt.trim()
    if (!text) return
    skills.withSkills(text, (skillUse) => enqueueWith(text, skillUse))
  }
  const enqueueWith = (text: string, skillUse: SkillUse) => {
    skillsRef.current.consume(skillUse)
    // the queued message owns the composer attachments; they go with it when it runs
    const atts = attachmentsRef.current
    if (atts.length > 0) {
      attachmentsRef.current = []
      setAttachments([])
    }
    msgQueue.enqueue(text, { atts, skillUse })
    setPrompt('')
    // a message sent while a card waits closes it: the run goes on without the answer
    // (and cannot ask again in this run)
    inlineQuestions.closeOpenCard()
  }

  /** the composer's send: the typed text goes out with the chosen skills */
  const sendDraft = () => {
    const text = prompt.trim()
    if (!text) return
    skills.withSkills(text, (skillUse) => send(text, undefined, skillUse))
  }

  /** the skills a past user message was sent with, for resending it (none for a restored one) */
  const entrySkillUse = (entry: ChatEntry): SkillUse =>
    entry.skills && entry.skillText !== undefined
      ? { text: entry.skillText, chips: entry.skills }
      : NO_SKILL_USE

  const stop = (): void => {
    msgQueue.hold()
    const loop = loopRef.current
    if (loop?.busy) loop.cancel()
    else cancelPendingSend()
  }

  useAiEscapeStop({
    busy,
    onStop: stop,
    isBlocked: () =>
      document.fullscreenElement !== null ||
      document.querySelector('.mindmap-node-editor, .topic-editor') !== null,
  })

  const retry = (): void => {
    send(runInstructionRef.current, [], lastSkillUseRef.current)
  }

  /** "Continue with …" on a blocked run: that provider becomes the selection and the request runs again */
  const continueWith = (provider: AiProviderId): void => {
    // the blocked request again, with the attachments it was sent with
    const last = [...chat].reverse().find((entry) => entry.role === 'user')
    sendGate.continueWith(provider, () => {
      if (last) send(last.text, last.attachments ?? [], entrySkillUse(last))
      else retry()
    })
  }

  // ── project folders (spec 5) ──

  useEffect(() => {
    if (!projectChat.ready) return
    const held = heldUntilReadyRef.current
    heldUntilReadyRef.current = null
    held?.()
  }, [projectChat.ready])

  /** the chat on screen goes: the composer's files, the queue, the loop and the cards start over */
  const resetConversation = (): void => {
    msgQueue.clear()
    sendGate.reset()
    stop()
    loopRef.current?.reset()
    // servers off in this chat and "always allow in this chat" go too (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    setBusy(false)
    busyRef.current = false
    setChat([])
    // the cards go with the chat, and the marks with them
    clearMarks()
    setTurns([])
    skills.resetConversation()
    skillCards.reset()
    skillTemplates.reset()
    // question cards belong to the chat: an open one answers skip, all states go
    inlineQuestions.resetConversation()
    attachmentsRef.current = []
    setAttachments([])
    setAttachNotice(null)
    sentAttachmentsRef.current = []
  }

  /** "New chat": a new chat of the chosen project, or the fresh start it always was (spec 5.3.7) */
  const newChat = (): void => {
    resetConversation()
    if (projectChatRef.current.projectId) void projectChatRef.current.newChat()
  }

  /** a chat was opened (or the person went back to the document's own): show it, hand it to the loop */
  const openProjectChat = (opened: ProjectChatOpened): void => {
    // a conversation on screen gives way; an empty panel keeps what its composer holds
    if (busy || chat.length > 0) resetConversation()
    else loopRef.current?.reset()
    // another chat opens: no MCP choices of the one before (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    setProjectNotices([])
    setProjectProblem(null)
    setConsolidated(null)
    if (opened.kind === 'document') {
      projectShownRef.current = false
      loadDocumentChat()
      return
    }
    projectShownRef.current = true
    // skill cards come back closed; a saved card's record is not part of the conversation
    const entries = skillCardsRef.current.restore(opened.entries)
    const shown = entries.map(chatEntryOf)
    setChat(shown)
    skillsRef.current.restoreHistory(
      entries.map((e) => (e.role === 'user' ? skillChipRefsOf(e.skills) : undefined)),
    )
    // the model gets each message's role and text, as with any chat opened again
    loopRef.current?.restore(entries.map((e) => ({ role: e.role, text: e.text })))
    const seen = new Set<string>()
    sentAttachmentsRef.current = shown
      .flatMap((e) => e.attachments ?? [])
      .filter((a) => !seen.has(a.path) && !!seen.add(a.path))
  }

  /** another window recorded a message in this chat: shown now, ahead of a reply in flight (spec 5.3.3) */
  const showRemoteMessage = (entry: ProjectChatEntry): void => {
    const shown = chatEntryOf(entry)
    setChat((prev) => placeRemoteEntries(prev, [shown], busyRef.current))
  }

  /** what the request's project context brought: changed rules or memory, long memory, a cut (spec 5.4, 5.10) */
  const showPreparedNotices = (prepared: ProjectRunPrepared): void => {
    // "cannot be written" keeps its own line for as long as it lasts
    setProjectNotices(
      prepared.status === 'ok' ? prepared.notices.filter((n) => n.kind !== 'unwritable') : [],
    )
    // a request that went without the project's context says so
    setProjectProblem(projectPrepareProblem(prepared))
  }

  const refreshProjects = async (): Promise<void> => {
    const api = folderApi()
    if (!api) return
    try {
      const list = await api.listProjects()
      if (mountedRef.current) setProjects(list)
    } catch {
      /* the picker keeps the list it showed */
    }
  }
  // the chip names the chosen project: the list is read when the panel opens and the choice moves
  useEffect(() => {
    if (projectChat.available) void refreshProjects()
  }, [projectChat.available, projectChat.projectId])

  const openPicker = (): void => {
    void refreshProjects()
    void folderApi()
      ?.getDefaultParentFolder()
      .then((folder) => {
        if (mountedRef.current) setDefaultParentFolder(folder)
      })
      .catch(() => undefined)
  }

  /** a project that was added or created becomes this panel's project */
  const takeAddedProject = async (
    result: AddFolderResult | CreateProjectResult | undefined,
  ): Promise<void> => {
    if (!result) return
    if (result.status !== 'added' && result.status !== 'created') {
      // refused, not made: say why (spec 5.1); a closed dialog says nothing
      if (mountedRef.current) setProjectProblem(projectAddProblem(result))
      return
    }
    setProjectProblem(null)
    await refreshProjects()
    await projectChatRef.current.selectProject(result.project.id)
    // the addition's one-time notices (a sync folder) show after the switch cleared the old ones
    if (result.status === 'added' && result.notices.length > 0) setProjectNotices(result.notices)
  }
  const afterAdd = (pending: Promise<AddFolderResult | CreateProjectResult> | undefined): void => {
    void pending?.then(takeAddedProject).catch(showActionFailed)
  }
  /** a bridge call the person made failed: say so instead of doing nothing */
  const showActionFailed = (): void => {
    if (mountedRef.current) setProjectProblem({ kind: 'action-failed' })
  }

  const removeProjectFromList = (projectId: ProjectId): void => {
    void folderApi()
      ?.removeFromList({ projectId })
      .then(async () => {
        await refreshProjects()
        if (projectChatRef.current.projectId === projectId) {
          await projectChatRef.current.selectProject(null)
        }
      })
      .catch(showActionFailed)
  }

  /** "[View]": the home project screen at that section */
  const viewProjectSection = (section: ProjectScreenSection): void => {
    const projectId = projectChatRef.current.projectId
    if (projectId)
      void folderApi()
        ?.openProjectScreen({ projectId, section })
        .catch(() => undefined)
  }

  /** "[Tidy up]": one request, only when pressed, through the same gate as a send (spec 5.6) */
  const consolidateMemory = async (): Promise<void> => {
    const projectId = projectChatRef.current.projectId
    if (!projectId || consolidatingRef.current || busyRef.current) return
    consolidatingRef.current = true
    try {
      const settings = await aiApi().getAiSettings?.()
      if (settings) settingsRef.current = settings
      if (!settingsRef.current || !transportRef.current) return
      const result = await consolidateProjectMemory({
        projectId,
        transport: transportRef.current,
        gate: () => sendGateRef.current.peek(),
      })
      if (!mountedRef.current) return
      if (result.status === 'ok') {
        setProjectNotices((prev) => prev.filter((n) => n.kind !== 'memory-long'))
        setConsolidated({
          projectId,
          before: result.before,
          after: result.after,
          backupName: result.backupName,
        })
      } else if (result.status === 'not-ready') {
        // nothing went out: the connect prompt or the first-connection notice says why
        sendGateRef.current.admitQueued(() => {})
      } else if (result.status === 'unwritable') {
        projectChatRef.current.markUnwritable()
      } else if (result.status === 'failed') {
        setProjectProblem({ kind: 'consolidate-failed' })
      }
    } catch {
      // the memory stays as it was
      if (mountedRef.current) setProjectProblem({ kind: 'consolidate-failed' })
    } finally {
      consolidatingRef.current = false
    }
  }

  const undoConsolidation = (): void => {
    const done = consolidated
    const api = folderApi()
    if (!done || !api) return
    void undoProjectMemoryConsolidation(api, done.projectId, done.backupName)
      .then((result) => {
        if (result.status === 'ok' && mountedRef.current) setConsolidated(null)
        else if (result.status === 'unwritable') projectChatRef.current.markUnwritable()
      })
      .catch(showActionFailed)
  }

  /** "[Remove]" on a memory line: the entry leaves `memory.md` */
  const forgetMemory = (line: ProjectMemoryLine): Promise<ProjectMemoryRemoveOutcome> =>
    projectChatRef.current
      .forgetMemory(line)
      .then((result) => {
        const outcome = memoryRemoveOutcome(result)
        // an entry no longer in the memory is as good as removed
        if (outcome !== 'failed' && mountedRef.current) {
          setForgotten((prev) => new Set(prev).add(line.text))
        }
        return outcome
      })
      .catch((): ProjectMemoryRemoveOutcome => 'failed')

  /** the memory lines and the other editor's tool line under a project chat's reply */
  const projectReplyLines = (entry: ChatEntry): ReactNode => {
    const memory = entry.memory ?? memoryLinesOf(entry.tools)
    const other = entry.otherEditorTools
    if (!other && memory.length === 0) return null
    return (
      <>
        {other && (
          <ProjectToolSummaryLine
            lang={lang}
            editor={other.editor}
            documentName={other.fileRef ? baseName(other.fileRef) : undefined}
            count={other.count}
          />
        )}
        {memory.map((line, k) => (
          <ProjectMemoryEventLine
            key={k}
            lang={lang}
            change={line.change}
            gone={
              projectChat.memoryEntries
                ? memoryLineGone(line, projectChat.memoryEntries)
                : forgotten.has(line.text)
            }
            onRemove={() => forgetMemory(line)}
          />
        ))}
      </>
    )
  }

  /** the project chip under the input (spec 5.1); absent without the project folder bridge */
  const projectPicker = projectChat.available ? (
    <ProjectPicker
      lang={lang}
      projects={projects}
      selectedId={projectChat.projectId}
      disabled={busy || !projectChat.ready}
      defaultParentFolder={defaultParentFolder}
      onOpen={openPicker}
      onSelect={(projectId) => void projectChat.selectProject(projectId)}
      onCreate={(name, { otherPlace }) =>
        afterAdd(folderApi()?.createProject({ name, otherPlace }))
      }
      onAddFolder={() => afterAdd(folderApi()?.addFolder())}
      onRelocate={(projectId) => afterAdd(folderApi()?.relocateProject({ projectId }))}
      onSetPinned={(projectId, pinned) =>
        void folderApi()
          ?.setPinned({ projectId, pinned })
          .then(refreshProjects)
          .catch(() => undefined)
      }
      onOpenInFileManager={(projectId) =>
        void folderApi()
          ?.openInFileManager({ projectId })
          .catch(() => undefined)
      }
      onRemoveFromList={removeProjectFromList}
    />
  ) : undefined

  /** the project's lines above the input: the folder hint, "cannot be written", the context notices */
  const projectLines = (
    <>
      {projectProblem && (
        <ProjectProblemLine
          lang={lang}
          problem={projectProblem}
          onDismiss={() => setProjectProblem(null)}
        />
      )}
      {projectChat.hint && (
        <ProjectFolderHintLine
          lang={lang}
          hint={projectChat.hint}
          onUse={() => afterAdd(folderApi()?.adoptFolderHint())}
        />
      )}
      {projectChat.projectId && projectChat.unwritable && (
        <ProjectNoticeLine lang={lang} notice={{ kind: 'unwritable' }} />
      )}
      <ProjectNoticeList
        lang={lang}
        notices={projectNotices}
        onView={viewProjectSection}
        onConsolidate={busy ? undefined : () => void consolidateMemory()}
        onDismiss={(index) => setProjectNotices((prev) => prev.filter((_, i) => i !== index))}
      />
      {consolidated && consolidated.projectId === projectChat.projectId && (
        <ProjectMemoryConsolidatedLine
          lang={lang}
          before={consolidated.before}
          after={consolidated.after}
          onUndo={undoConsolidation}
        />
      )}
    </>
  )

  /** the [chat ▾] menu of the panel header, while a project is chosen (spec 5.3) */
  const activeChat = projectChat.chat
  const projectChatMenu = projectChat.projectId ? (
    <ProjectChatMenu
      lang={lang}
      chats={projectChat.chats}
      currentChatId={activeChat?.kind === 'project' && !activeChat.isNew ? activeChat.chatId : null}
      currentTitle={activeChat?.kind === 'project' ? activeChat.title || undefined : undefined}
      legacy={projectChat.legacy}
      legacyActive={activeChat?.kind === 'legacy'}
      disabled={busy}
      onOpen={() => void projectChat.refreshChats()}
      onSelect={(chatId) => void projectChat.openChat(chatId)}
      onNewChat={newChat}
      onRename={(chatId, title) =>
        void projectChat.renameChat(chatId, title).catch(showActionFailed)
      }
      onDelete={(chatId) => void projectChat.deleteChat(chatId).catch(showActionFailed)}
      onSelectLegacy={() => void projectChat.openLegacy()}
    />
  ) : null

  // a run asked for from outside: its files and text go into the composer, then the usual send
  const requestNonceRef = useRef(0)
  useEffect(() => {
    if (!request || request.nonce === requestNonceRef.current) return
    requestNonceRef.current = request.nonce
    void (async () => {
      await addPaths([...(request.attachmentPaths ?? [])])
      if (!mountedRef.current) return
      setPrompt(request.text)
      // the create window's request: the map goes into the project once its run ends well
      handedRunRef.current.arm()
      // while a run is active the request waits in the composer; refused or held, it stays there too
      if (!loopRef.current?.busy) sendRef.current(request.text)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  // a file link in an answer opens that file in its own tab
  const fileNav = createFileNav((path) => {
    void aiApi().openSourcePath?.(path)
  })

  /** Takes back the run `id` and every later one still applied, newest first. */
  const revert = (id: number): void => {
    if (busy || reverting) return
    const chain = revertChain(turns, id)
    if (chain.length === 0) return
    setReverting(true)
    if (marked !== null && chain.some((run) => run.id === marked)) clearMarks()
    void (async () => {
      const outcomes = new Map<number, AiChangesState>()
      for (const run of chain) {
        const complete = await revertTurn(hostRef.current, run.point).catch(() => false)
        outcomes.set(run.id, complete ? 'reverted' : 'partial')
      }
      if (!mountedRef.current) return
      setTurns((prev) => settleRuns(prev, outcomes))
      setReverting(false)
    })()
  }

  const focusChangeLine = (line: MindmapChangeLine | undefined): void => {
    if (!line?.sheetKey || !line.topicId) return
    const h = hostRef.current
    if (h.activeSheetKey() !== line.sheetKey) h.showSheet(line.sheetKey)
    const focused = h.controllerOf(line.sheetKey)?.focusTopic(line.topicId)
    if (!focused) {
      window.setTimeout(() => {
        hostRef.current.controllerOf(line.sheetKey!)?.focusTopic(line.topicId!)
      }, 60)
    }
  }

  /** The card under the last reply of a run that changed the map. */
  const changesCard = (id: number): ReactElement | null => {
    const run = turns.find((each) => each.id === id)
    if (!run) return null
    return (
      <AiChangesCard
        lang={lang}
        state={run.state}
        count={run.count > 0 ? run.count : undefined}
        lines={run.lines}
        onShowLine={(idx) => focusChangeLine(run.lines?.[idx])}
        canRevert={!busy && !reverting}
        revertsLater={revertsLater(turns, id)}
        onRevert={() => revert(id)}
        onClearMarks={marked === id ? clearMarks : undefined}
      />
    )
  }

  // The display width follows the window (at most 60% of it); a wider window brings the chosen width back
  useEffect(() => {
    const onResize = (): void => setPanelWidth(clampPanelWidth(preferredWidthRef.current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const resizeCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanupRef.current?.(), [])

  /** Dragging the panel's inner edge: the one facing the map, on whichever side the panel sits. */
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
    resizer.addEventListener('lostpointercapture', cleanup)
    resizer.setPointerCapture(e.pointerId)
  }

  const mapIsBlank = chat.length === 0 && blankNewMapSheet(host) !== null

  const chatRows = workByTurn(chat, busy, isQuestionToolActivity)

  return (
    <aside
      ref={asideRef}
      className={`copilot${resizing ? ' ai-panel-resizing' : ''}${dragOver ? ' ai-panel-dragover' : ''}`}
      style={{ width: '100%' }}
      dir={lang === 'ar' || lang === 'he' ? 'rtl' : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={(e) => void onDrop(e)}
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
        chatMenu={projectChatMenu}
        actions={
          <>
            <AiPanelSideButton
              lang={lang}
              onMove={(side) => window.mindmapApi.setAiPanelPrefs({ side })}
            />
            {chat.length > 0 && (
              <button
                type="button"
                className="ai-header-btn"
                onClick={newChat}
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

      <div className="ai-chat" ref={chatRef} onScroll={onChatScroll}>
        {chat.length === 0 && (
          <div className="ai-chat-empty">
            <div className="ai-chat-empty-badge">
              <AiMark size={24} />
            </div>
            <div className="ai-chat-empty-title">{t('aiEmptyTitle')}</div>
            <div className="ai-chat-empty-body">{t('aiEmptyBody')}</div>
            <div className="ai-starter-list">
              {(mapIsBlank ? STARTERS.slice(0, 1) : STARTERS).map(([label, promptKey]) => (
                <button
                  type="button"
                  key={label}
                  className="ai-starter"
                  onClick={() => {
                    setPrompt(t(promptKey))
                    inputRef.current?.focus()
                  }}
                >
                  {t(label)}
                </button>
              ))}
            </div>
            <AiEmptyHints lang={lang} showSkill={Boolean(skills.composer)} showDocMention />
          </div>
        )}
        {chatRows.map(({ entry, work, workBusy, workError }, i) => {
          if (entry.role === 'user') {
            return (
              <div key={i} className="ai-msg ai-msg-user">
                <SentSkillChips lang={lang} chips={entry.skills} isAvailable={skills.isAvailable} />
                {entry.attachments && entry.attachments.length > 0 && (
                  <div className="ai-msg-attachments">
                    <AttachmentList atts={entry.attachments} previews={attachmentPreviews} />
                  </div>
                )}
                <span dir="auto">{entry.text}</span>
                {entry.undelivered && (
                  <div className="ai-msg-undelivered">
                    {t('aiUndelivered')}
                    {!busy && (
                      <button
                        type="button"
                        className="ai-retry-btn"
                        onClick={() =>
                          send(entry.text, entry.attachments ?? [], entrySkillUse(entry))
                        }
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
          const projectLinesOfReply = projectReplyLines(entry)
          if (
            !entry.text &&
            !entry.streaming &&
            !hasTools &&
            !projectLinesOfReply &&
            entry.changes === undefined
          )
            return null
          const isLast = i === chat.length - 1
          const nextEntry = chat[i + 1]
          const turnEnded = nextEntry ? nextEntry.role === 'user' : !busy
          const showToolbar = !entry.streaming && turnEnded && !!entry.text && !entry.isError
          return (
            <div
              key={i}
              className={`ai-msg ai-msg-assistant${entry.isError ? ' ai-msg-error' : ''}${entry.streaming ? ' ai-msg-streaming' : ''}`}
            >
              {hasTools && (
                <ReplyToolSteps
                  lang={lang}
                  tools={work}
                  restored={!!entry.restored}
                  active={workBusy}
                  isError={workError}
                />
              )}
              {entry.blocked ? (
                <AiBlockedNotice
                  kind={entry.blocked.kind}
                  provider={entry.blocked.provider}
                  resetsAt={entry.blocked.resetsAt}
                  freeCode={entry.blocked.freeCode}
                  message={entry.text}
                  settings={aiSettings ?? {}}
                  // only the run that just stopped offers "continue with …": it reruns the last request
                  statuses={isLast && !busy ? subscription.statuses : {}}
                  lang={lang}
                  onContinueWith={continueWith}
                />
              ) : (
                entry.text && (
                  <div dir="auto">
                    <AiAssistantBody
                      lang={lang}
                      text={entry.text}
                      navs={[fileNav]}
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
              {projectLinesOfReply}
              <SkillUsedNotes tools={entry.tools} />
              {entry.skillProposals?.map((key) => skillCards.render(key))}
              {entry.changes !== undefined && changesCard(entry.changes)}
              <AiReplyProgress
                lang={lang}
                reply={entry}
                thinking={t('aiThinking')}
                working={t('aiWorking')}
                paused={inlineQuestions.waitingForPerson}
              />
              {(showToolbar || entry.usage) && (
                <AiReplyFooter
                  lang={lang}
                  isLast={isLast}
                  copyText={showToolbar ? entry.text : undefined}
                  onRetry={
                    showToolbar && isLast && !busy && runInstructionRef.current ? retry : undefined
                  }
                  usage={entry.usage}
                  nextSteps={
                    isLast
                      ? {
                          context: {
                            aiVisible: true,
                            streaming: Boolean(entry.streaming),
                            completedNormally: !entry.isError && !entry.blocked,
                            editorKind: 'mindmap',
                            editedDocument: entry.changes !== undefined,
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
      </div>

      <AiScrollToBottom
        visible={showScrollBottom && chat.length > 0}
        lang={lang}
        onClick={() => {
          stickToBottomRef.current = true
          scrollToBottom()
        }}
      />

      {(sendGate.connectChoice || sendGate.noticeDue) && (
        <div className="ai-composer">
          {sendGate.connectChoice ? (
            <AiConnectPrompt
              choice={sendGate.connectChoice}
              statuses={subscription.statuses}
              lang={lang}
              disabled={subscription.busy}
              attention={sendGate.connectAttention}
              onOpenSettings={() =>
                void aiApi()
                  .openAiModelSettings?.()
                  .catch(() => {})
              }
              onInstall={subscription.install}
              onUpdate={subscription.update}
              onCancelLogin={subscription.cancelLogin}
              onLogin={subscription.login}
              onRecheck={subscription.recheck}
              onAcceptMetered={subscription.acceptMetered}
              onOpenInstallHelp={subscription.openInstallHelp}
              onOpenConnectHelp={subscription.openConnectHelp}
            />
          ) : (
            <AiFirstConnectionNotice
              lang={lang}
              codexKeepsHistory
              onAcknowledge={sendGate.acknowledgeNotice}
            />
          )}
        </div>
      )}
      <div className="ai-composer">
        {attachments.length > 0 && (
          <div className="ai-attachments">
            <AttachmentList
              atts={attachments}
              previews={attachmentPreviews}
              onRemove={removeAttachment}
              removeLabel={t('aiRemoveAttachmentTitle')}
            />
          </div>
        )}
        {attachNotice && <div className="ai-attach-notice">{attachNotice}</div>}
        {inputTruncated && (
          <AiInputTruncatedNotice lang={lang} onDismiss={() => setInputTruncated(false)} />
        )}
        {aiSettings !== null && localModelCapabilities(aiSettings).tools === false && (
          <AiToolsUnsupportedNotice lang={lang} />
        )}
        {projectLines}
        {/* Above the input card, not inside its footer: the reset time is long and
            would otherwise squeeze the attach/send buttons in a narrow panel. */}
        <AiSubscriptionUsageLine usage={subscriptionUsage} lang={lang} />
        <AiComposer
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
          placeholder={t('aiComposerPlaceholder')}
          hintIdle={t('aiHintIdle')}
          hintBusy={t('aiHintBusy')}
          sendLabel={t('aiSend')}
          stopLabel={t('aiStop')}
          iconOnly
          lang={lang}
          showSkillButton
          sendIconEnabled={<IconArrowUp size={15} />}
          sendIconDisabled={<IconArrowUp size={15} />}
          stopIcon={<IconStop size={12} />}
          textareaRef={inputRef}
          onChange={setPrompt}
          onSend={sendDraft}
          onStop={stop}
          skills={skills.composer}
          docs={docMention}
          onPasteFiles={(files) => void onPasteFiles(files)}
          footerBelow={projectPicker}
          footerBelowEnd={sessionUsage && <AiUsageChip usage={sessionUsage} session lang={lang} />}
          footerStart={
            <>
              <AiAttachMenu
                lang={lang}
                onPickPc={() => void pickAttachments()}
                onPickedDocs={attachFromDrive}
                onPickedDrive={attachFromDrive}
              />
              <McpServerButton lang={lang} />
            </>
          }
          footerEnd={
            <AiModelPicker
              bridge={MODEL_BRIDGE}
              lang={lang}
              subscriptionStatuses={subscription.statuses}
              onRefreshSubscriptions={subscription.refresh}
            />
          }
        />
      </div>
    </aside>
  )
}

function Svg({ children, size = 15 }: { children: ReactNode; size?: number }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}

function IconNewChat(): ReactElement {
  return (
    <Svg>
      <path d="M13.5 7.2v-3A1.7 1.7 0 0 0 11.8 2.5H4.2a1.7 1.7 0 0 0-1.7 1.7v6.1a1.7 1.7 0 0 0 1.7 1.7h1.1v2l2.6-2h1.3" />
      <path d="M12.2 9.4v4M10.2 11.4h4" />
    </Svg>
  )
}

function IconCollapse(): ReactElement {
  return (
    <Svg>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M5.5 2.5v11" />
      <path d="M12.5 8H8.1M9.8 5.9 7.7 8l2.1 2.1" strokeWidth="1.3" />
    </Svg>
  )
}
