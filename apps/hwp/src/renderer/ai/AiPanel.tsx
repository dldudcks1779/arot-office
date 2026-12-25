import {
  AI_QUEUE_LABELS,
  AiAttachMenu,
  AiAssistantBody,
  AiBlockedNotice,
  AiComposer,
  AiRunStopNotice,
  AiConnectPrompt,
  AiFirstConnectionNotice,
  AiInputTruncatedNotice,
  AiMark,
  AiModelPicker,
  type AiModelPickerBridge,
  AiPanelHeader,
  AiPanelSideButton,
  AiQuestionCard,
  AiQuestionReceipt,
  isQuestionToolActivity,
  questionToolActivities,
  AiQueueStrip,
  AiReplyFooter,
  AiScopeQuote,
  AiScrollToBottom,
  type AiScopeQuoteData,
  AiSubscriptionUsageLine,
  AiToolsUnsupportedNotice,
  AiReplyProgress,
  AiWorkSteps,
  workByTurn,
  AiEmptyHints,
  formatStalledRunSummary,
  useAiEscapeStop,
  aiPanelWidthAtPointer,
  aiSubscriptionText,
  buildMemoBatchPromptSection,
  openGenerateForCurrentDocument,
  useAiInlineQuestions,
  useAiSendGate,
  type ReviewMemoItem,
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
  panelProjectSkill,
  SkillUsedNotes,
  useSkillProposals,
  useSkillTemplates,
  type TemplateDocument,
  type SkillChipRef,
  type SkillUse,
  runContinueNote,
  runStopText,
  docMentionActions,
  type AiComposerDocs,
  type ProjectChatEntry,
  type ProjectChatOpened,
  type ProjectMemoryLine,
  placeRemoteEntries,
  useProjectPanel,
  type ProjectPanel,
  useSubscriptionUsageUpdates,
  AiChangesCard,
} from '@genoffice/ui'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import type {
  DragEvent as ReactDragEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from 'react'
import {
  AgentLoop,
  PseudonymVault,
  type AgentImage,
  type AgentRunStop,
  type IpcStreamError,
  composeWithDrive,
  windowMcpState,
  windowMcpUsableServers,
  windowOutboundBridge,
  windowUserSkillsBridge,
  toolStepLabel,
} from '@genoffice/agent-core'
import {
  maskUserMessageForPrivacy,
  wrapSkillWithPseudonym,
  type HwpPrivacyMode,
} from './privacy-layer'
import type { AiSettings, AiProviderId, AiSubscriptionUsage } from '@genoffice/ai-provider/browser'
import { localModelCapabilities } from '@genoffice/ai-provider/browser'
import { aiLangDirective, t as tGlobal, useI18n } from '../i18n/locale'
import { ATTACHMENT_IMAGE_EXTS } from '../../shared/ipc'
import type { AttachmentAddResult, AttachmentMeta } from '../../shared/ipc'
import type { AgentMemoRemovalRefusal } from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from './agent-bridge'
import type { FormReviewRun, FormReviewSession } from '../check/form-review-session'
import { FormReviewSummary } from '../check/FormReviewPanel'
import type { AiPrefill } from './easy-words'
import { blockedRunOf, type AiBlockedRun } from './ai-connection'
import { AttachmentList, MAX_IMAGES_PER_MESSAGE, PASTE_MIME_EXT } from './attachments'
import { createFilesSkill } from './files-skill'
import { toolDrawerMode, withToolDrawers } from './tool-drawers'
import {
  SELECTION_POLL_MS,
  countWords,
  scopeExcerpt,
  scopeOf,
  scopeText,
  type SelectionScope,
} from './selection-scope'
import { createHwpSkill, type HwpChange } from './hwp-skill'
import {
  gosuBuildOffered,
  gosuSkillOn,
  type BuiltPlacement,
  type BuiltSpot,
} from './gosu-build-tool'
import { hwpMemosToReviewMemos } from './memo-attach'
import {
  hwpChangeCount,
  hwpChangeLine,
  revertableIndex,
  undoOutcome,
  type HwpRunState,
} from './run-changes'
import { MemoApprovalGate, memoApprovalPreview } from './memo-approval'
import { unfinishedSteps, type RunStep } from './unfinished-steps'
import { useSubscriptionConnection } from './subscription-client'
import { createElectronTransport } from './transport'

const PANEL_WIDTH_KEY = 'hwp-ai-panel-width'
const PANEL_WIDTH_DEFAULT = 360
const PANEL_WIDTH_MIN = 280
const TOOL_OUTPUT_MAX_CHARS = 2000
/** Cap on a question tool's input and output kept in the transcript (the store cuts at 16,000 too) */
const QUESTION_TOOL_FIELD_MAX = 16_000
/** Told to the model with the next message after the user took a run back. */
const REVERTED_NOTE =
  '(Note: the user undid the document changes of your previous reply; the document state below is current.)'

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
  /** still executing: rendered as a spinner chip, replaced in place when the tool finishes */
  running?: boolean
  isError?: boolean
  output?: string
  /** Tool input (JSON); kept for question tools so a reopened chat redraws the card */
  input?: string
  /** Hide intermediate self-correcting retry failures from the normal step timeline */
  hiddenFromSteps?: boolean | undefined
}

/** A question tool's input as JSON for the transcript; undefined when it cannot be written. */
function questionInputText(input: unknown): string | undefined {
  try {
    const text = JSON.stringify(input)
    return text ? text.slice(0, QUESTION_TOOL_FIELD_MAX) : undefined
  } catch {
    return undefined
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

/**
 * What one run changed in the document. Each item is one step of the editor's
 * undo history, so the run is taken back by undoing that many steps, and only
 * while nothing else has been changed since the run began.
 */
interface RunChanges {
  items: HwpChange[]
  /** the editor's count of changes made by anyone else, read when the run began */
  foreign: number
  state: HwpRunState
}

interface ChatEntry {
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
  isError?: boolean
  /** the run stopped because its connection cannot go on (limit used up, signed out, …) */
  blocked?: AiBlockedRun
  /** the app stopped the run by its own rule (unusable edits, failing edits, a loop) */
  stop?: AgentRunStop
  /** the run failed and this user message was rolled back out of the model context */
  undelivered?: boolean
  tools?: ToolActivity[]
  changes?: RunChanges
  /** Only an in-memory pointer. The review never joins the transcript. */
  reviewRoundId?: string
  /** labels of the edits this run left undone, shown under its last reply */
  unfinished?: string[]
  /** attachments this message took from the composer (echoed read-only; a retry sends them again) */
  attachments?: AttachmentMeta[]
  /** the selection this message was about, frozen at send */
  scope?: AiScopeQuoteData
  /** skill chips this user message carried */
  skills?: SkillChipRef[]
  /** skill cards the model proposed in this turn (keys of useSkillProposals) */
  skillProposals?: string[]
  /** memory lines a reopened project chat gave this message */
  memory?: ProjectMemoryLine[]
  /** tools another editor ran for this message (a reopened project chat) */
  otherEditorTools?: ProjectChatEntry['otherEditorTools']
  /** came from a stored conversation: question cards are read-only */
  restored?: boolean
}

/** A stored message (per-document or project chat) as the panel shows it */
interface StoredEntry {
  role: 'user' | 'assistant'
  text: string
  tools?: readonly {
    name: string
    summary: string
    isError?: boolean
    input?: string
    output?: string
  }[]
  scope?: AiScopeQuoteData
  skills?: unknown
  skillProposals?: string[]
  memory?: ProjectMemoryLine[]
  otherEditorTools?: ProjectChatEntry['otherEditorTools']
}

function chatEntryOf(message: StoredEntry): ChatEntry {
  return {
    role: message.role,
    text: message.text,
    restored: true,
    ...(message.tools
      ? {
          tools: message.tools.map((tool) =>
            // a question card keeps its input and whole output so the reopened chat redraws it
            isQuestionToolActivity(tool)
              ? {
                  name: tool.name,
                  summary: tool.summary,
                  isError: tool.isError,
                  ...(tool.input !== undefined ? { input: tool.input } : {}),
                  ...(tool.output !== undefined ? { output: tool.output } : {}),
                }
              : {
                  name: tool.name,
                  summary: tool.summary,
                  isError: tool.isError,
                  output: tool.output?.slice(0, TOOL_OUTPUT_MAX_CHARS),
                },
          ),
        }
      : {}),
    ...(message.scope ? { scope: message.scope } : {}),
    ...(message.role === 'user' && skillChipRefsOf(message.skills).length > 0
      ? { skills: skillChipRefsOf(message.skills) }
      : {}),
    ...(message.skillProposals ? { skillProposals: message.skillProposals } : {}),
    ...(message.memory && message.memory.length > 0 ? { memory: message.memory } : {}),
    ...(message.otherEditorTools ? { otherEditorTools: message.otherEditorTools } : {}),
  }
}

const MODEL_BRIDGE: AiModelPickerBridge = {
  getSettings: () => window.hwpApi.getAiSettings(),
  setSettings: (settings) => window.hwpApi.setAiSettings(settings),
  onSettingsChanged: (handler) => window.hwpApi.onAiSettingsChanged(handler),
  openModelSettings: () => window.hwpApi.openAiModelSettings().catch(() => {}),
}

export function AiPanel({
  bridge,
  formReview,
  onOpenFormReview,
  filePath,
  onCollapse,
  templateDocument,
  onSkillHandoff,
  prefill,
  onPrefillTaken,
  marksOnPage,
  loadGeneratedHwpx,
  placeBuiltDocument,
}: {
  /** the document operations of the open editor */
  bridge: AgentBridge
  formReview?: FormReviewSession
  onOpenFormReview?: () => void
  /** the file of the open document: the conversation is kept with it */
  filePath: string | null
  onCollapse: () => void
  /** the document while it can go along as a skill's template (spec 5.7) */
  templateDocument?: TemplateDocument | null
  /** this tab took a request handed over by the template flow: show the panel */
  onSkillHandoff?: () => void
  /**
   * a request handed to the panel: the document check's fills the input box and waits for
   * the user; one with `autoRun` (the editor's right-click 쉬운 말로 풀기) is sent at once
   */
  prefill?: AiPrefill | null
  /**
   * the panel took an `autoRun` request: the owner clears it (`afterPrefillTaken`), so the
   * request runs once even when the panel mounts again with the same props
   */
  onPrefillTaken?: (taken: AiPrefill) => void
  /**
   * the pages carry marks of the AI's changes now, as the editor's plugin tells: a user edit
   * takes them off, and the card's button to clear them goes with them
   */
  marksOnPage?: boolean
  /** load an externally generated .hwpx/.hwp (e.g. from kordoc MCP) into this blank tab or a new tab */
  loadGeneratedHwpx?: (
    path: string,
  ) => Promise<
    { ok: true; mode: 'current' | 'new-tab'; title: string } | { ok: false; error: string }
  >
  /** put a document build_document made into this empty tab, over the earlier result, or into a new tab */
  placeBuiltDocument?: (
    bytes: Uint8Array,
    name: string,
    earlier: BuiltSpot | null,
  ) => Promise<BuiltPlacement>
}): ReactElement {
  const { lang, t } = useI18n()
  const [chat, setChat] = useState<ChatEntry[]>([])
  /** the conversation shown now, for code that must decide before the next render */
  const chatNowRef = useRef(chat)
  chatNowRef.current = chat
  const [prompt, setPrompt] = useState('')
  const inlineQuestions = useAiInlineQuestions()
  const [attachedMemos, setAttachedMemos] = useState<ReviewMemoItem[]>([])
  const [busy, setBusy] = useState(false)
  const reviewRun = useRef<FormReviewRun | null>(null)
  // The same project channel serves consecutive requests, including requests
  // with form review disabled. Only its current owner may release it.
  const preparingRun = useRef<{ release?: () => void } | null>(null)
  const cancelPreparation = () => {
    const owner = preparingRun.current
    preparingRun.current = null
    owner?.release?.()
  }
  const finishReview = (interrupted: boolean) => {
    const run = reviewRun.current
    if (!run) {
      setBusy(false)
      return {}
    }
    // Do not let the next queued request replace this run during its final reads.
    const release = () => {
      if (reviewRun.current === run) {
        reviewRun.current = null
        if (mountedRef.current) setBusy(false)
      }
    }
    void run.finish(interrupted).then(release, release)
    return { reviewRoundId: run.id }
  }

  // a request handed over by the document check: it waits in the input box for the user
  useEffect(() => {
    if (!prefill || prefill.autoRun) return
    setPrompt(prefill.text)
  }, [prefill])

  /** an undo of a run is on its way to the editor */
  const [reverting, setReverting] = useState(false)
  /** the editor shows marks over what the last run changed */
  const [marksShown, setMarksShown] = useState(false)
  /** what the plugin said last, for the end of a run: a run that only removed things marks none */
  const marksOnPageRef = useRef(marksOnPage === true)
  marksOnPageRef.current = marksOnPage === true
  useEffect(() => {
    if (!marksOnPage) setMarksShown(false)
  }, [marksOnPage])
  /** the memos an edit would remove, while the user decides whether to go on */
  const [memoApproval, setMemoApproval] = useState<AgentMemoRemovalRefusal | null>(null)
  const memoGateRef = useRef<MemoApprovalGate | null>(null)
  if (!memoGateRef.current) memoGateRef.current = new MemoApprovalGate()
  const memoApprovalTitleId = useId()
  const filePathRef = useRef(filePath)
  /** where this document's conversation is kept, once the shell said */
  const chatIdsRef = useRef<{ projectId: string; chatId: string } | null>(null)
  /** messages sent before that was known, written once it is */
  const pendingPersistRef = useRef<
    {
      role: 'user' | 'assistant'
      text: string
      tools?: ToolActivity[]
      scope?: AiScopeQuoteData
      skills?: SkillChipRef[]
    }[]
  >([])
  /** what the tools of the run in flight did, kept with its reply */
  const runToolsRef = useRef<ToolActivity[]>([])
  /** the tool calls of the run in flight with their arguments, for its unfinished edits */
  const runStepsRef = useRef<RunStep[]>([])
  /** the project folder of this panel (set once its hook ran; read by callbacks) */
  const projectRef = useRef<ProjectPanel | null>(null)

  /** Keep a message of the conversation with the document; a failure loses only the record. */
  const persistMessage = (
    role: 'user' | 'assistant',
    text: string,
    tools?: ToolActivity[],
    scope?: AiScopeQuoteData,
    skills?: SkillChipRef[],
  ): void => {
    const record = {
      role,
      text,
      ...(tools && tools.length > 0
        ? {
            tools: tools.map((tool) => ({
              name: tool.name,
              summary: tool.summary,
              ...(tool.isError ? { isError: true } : {}),
              ...(tool.input ? { input: tool.input } : {}),
              ...(tool.output ? { output: tool.output } : {}),
            })),
          }
        : {}),
      ...(scope ? { scope } : {}),
      ...(skills && skills.length > 0 ? { skills } : {}),
    }
    // a chosen project (or this document's earlier chat) records it; otherwise as before
    if (projectRef.current?.chat.persist(record)) return
    const api = window.projectApi
    if (!api) return
    const ids = chatIdsRef.current
    if (!ids) {
      pendingPersistRef.current.push({ role, text, tools, scope, skills })
      return
    }
    void api.appendChat({ projectId: ids.projectId, chatId: ids.chatId, ...record }).catch(() => {
      // the conversation goes on without its record
    })
  }
  /** Take the marks of the changes off the pages. */
  const clearMarks = (): void => {
    setMarksShown(false)
    void bridgeRef.current.clearMarks().catch(() => {})
  }
  /** messages queued while a reply runs; the pump re-runs them through send on settle */
  const msgQueue = useChatRunQueue<{
    attachments: AttachmentMeta[]
    /** what was selected when the message was queued; checked again when it is changed */
    scope: SelectionScope | null
    skillUse: SkillUse
  }>({
    busy,
    submit: (text, queued) => {
      const loop = loopRef.current
      if (!loop || loop.busy) return false
      // nothing can run right now: the message stays queued, and in front of "not connected"
      // the queue is paused so it does not start by itself after a sign-in
      if (!sendGateRef.current.admitQueued(() => msgQueueRef.current.setPaused(true))) return false
      // the queued message starts its own run: it gets its one card
      inlineQuestions.supersedeOpen()
      return send(text, queued.attachments, queued.scope, queued.skillUse)
    },
  })
  const msgQueueRef = useRef(msgQueue)
  msgQueueRef.current = msgQueue
  /** this window's MCP servers (user MCP spec 7.5); the chips name the ones not usable now */
  const mcpWindow = useMcpWindow()
  /** the skills called with `/` or `$`: the list, the chips and the text a request gets */
  const skills = useComposerSkills({
    lang,
    editor: 'hwp',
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
    editor: 'hwp',
    cards: skillCards,
    busy,
    send: (text, use) => send(text, undefined, undefined, use),
    // a template skill called in a document with content asks where to run
    hasContent: async () => {
      if ((await bridge.readText()).trim() !== '') return true
      const [tables, pictures] = await Promise.all([bridge.listTables(), bridge.listPictures()])
      return tables.count > 0 || pictures.count > 0
    },
    // a template copy that brought the asking document: it goes in as an attachment
    attach: async (paths) => {
      const added = (await window.hwpApi.addAttachmentPaths(paths)) ?? null
      mergeAttachments(added)
      return (added?.accepted.length ?? 0) > 0
    },
    onTaken: onSkillHandoff,
    setComposer: setPrompt,
  })
  const skillTemplatesRef = useRef(skillTemplates)
  skillTemplatesRef.current = skillTemplates

  // ---- attachments: files the user hands over as reference material ----
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([])
  const attachmentsRef = useRef(attachments)
  attachmentsRef.current = attachments
  const [dragOver, setDragOver] = useState(false)
  const [attachNotice, setAttachNotice] = useState<string | null>(null)
  /** data-URL previews for image attachments, keyed by path */
  const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({})
  const previewRequestedRef = useRef(new Set<string>())
  /** attachments consumed by earlier sends: the files skill keeps reading them in follow-up turns */
  const sentAttachmentsRef = useRef<AttachmentMeta[]>([])
  useEffect(() => {
    const wanted = [...attachments, ...chat.flatMap((entry) => entry.attachments ?? [])]
    for (const a of wanted) {
      if (!ATTACHMENT_IMAGE_EXTS.has(a.ext) || previewRequestedRef.current.has(a.path)) continue
      previewRequestedRef.current.add(a.path)
      void window.hwpApi
        .readAttachmentImage(a.path)
        .then((result) => {
          if (result.ok && result.base64 && result.mime) {
            const url = `data:${result.mime};base64,${result.base64}`
            setAttachmentPreviews((prev) => ({ ...prev, [a.path]: url }))
          }
        })
        .catch(() => {})
    }
  }, [attachments, chat])
  /** every file of this conversation, each once: what read_attachment indexes */
  const availableAttachments = (): AttachmentMeta[] => {
    const seen = new Set<string>()
    return [...sentAttachmentsRef.current, ...attachmentsRef.current].filter((a) => {
      if (seen.has(a.path)) return false
      seen.add(a.path)
      return true
    })
  }
  const showAttachNotice = (lines: string[]): void => {
    if (lines.length === 0) return
    setAttachNotice(lines.join('; '))
    window.setTimeout(() => setAttachNotice(null), 5000)
  }
  const mergeAttachments = (result: AttachmentAddResult | null): void => {
    if (!result) return
    if (result.accepted.length > 0) {
      setAttachments((prev) => {
        const have = new Set(prev.map((a) => a.path))
        return [...prev, ...result.accepted.filter((a) => !have.has(a.path))]
      })
    }
    showAttachNotice(result.rejected)
  }
  const pickAttachments = async (): Promise<void> =>
    mergeAttachments(await window.hwpApi.pickAttachments())
  /** Drive files the person ticked: attached like files from this PC, notes beside them */
  const attachFromDrive = async ({ paths, notes }: DriveAttachPicked) => {
    const added = paths.length > 0 ? await window.hwpApi.addAttachmentPaths(paths) : null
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
      add: async (paths) => (await window.hwpApi.addAttachmentPaths(paths)) ?? null,
      merge: mergeAttachments,
    }),
    attachments,
  }

  const onDrop = async (e: ReactDragEvent): Promise<void> => {
    // handled here: without this the tab would open the dropped document instead
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const paths = Array.from(e.dataTransfer.files)
      .map((file) => window.hwpApi.getPathForFile(file))
      .filter(Boolean)
    if (paths.length > 0) mergeAttachments(await window.hwpApi.addAttachmentPaths(paths))
  }
  /** pasted files with a local path go the regular way; a bare bitmap (a screenshot) is saved to a temp file first */
  const onPasteFiles = async (files: File[]): Promise<void> => {
    const paths: string[] = []
    for (const file of files) {
      const path = window.hwpApi.getPathForFile(file)
      if (path) {
        paths.push(path)
        continue
      }
      const ext = PASTE_MIME_EXT[file.type] ?? file.name.split('.').pop()?.toLowerCase() ?? 'bin'
      mergeAttachments(await window.hwpApi.addPastedImage(await file.arrayBuffer(), ext))
    }
    if (paths.length > 0) mergeAttachments(await window.hwpApi.addAttachmentPaths(paths))
  }
  const removeAttachment = (path: string): void =>
    setAttachments((prev) => prev.filter((a) => a.path !== path))
  /** image attachments ride along as multimodal input (≤5MB each, capped per message) */
  const collectImages = async (atts: AttachmentMeta[]): Promise<AgentImage[]> => {
    const imageAtts = atts.filter((a) => ATTACHMENT_IMAGE_EXTS.has(a.ext))
    const images: AgentImage[] = []
    const failures: string[] = []
    for (const att of imageAtts.slice(0, MAX_IMAGES_PER_MESSAGE)) {
      const result = await window.hwpApi.readAttachmentImage(att.path)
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
  const availableAttachmentsRef = useRef(availableAttachments)
  availableAttachmentsRef.current = availableAttachments

  // ---- the selection in the editor: a request made with one is about that part ----
  const [selected, setSelected] = useState<SelectionScope | null>(null)
  /** the selection the user took out of scope with the chip's x; a new selection is in scope again */
  const [scopeCleared, setScopeCleared] = useState<string | null>(null)
  const [scopePreviewOpen, setScopePreviewOpen] = useState(false)
  useEffect(() => {
    // not during a run: the run's own changes move the editor's selection around
    if (busy) return
    let stopped = false
    const readSelection = async (): Promise<void> => {
      try {
        const result = await bridgeRef.current.selection()
        if (stopped) return
        // a selection the editor made itself to show a change is not the user's
        const next =
          result.ok && !result.own
            ? scopeOf(result.segments, result.inTable, result.contiguous)
            : null
        setSelected((prev) => (prev?.key === next?.key ? prev : next))
      } catch {
        // the editor is not ready, or is gone
      }
    }
    void readSelection()
    const timer = window.setInterval(() => void readSelection(), SELECTION_POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [busy])
  const scope = selected && selected.key !== scopeCleared ? selected : null
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  useEffect(() => {
    if (!scope) setScopePreviewOpen(false)
  }, [scope])
  /** the selection of the run in progress, for a retry of it */
  const runScopeRef = useRef<SelectionScope | null>(null)
  const chatRef = useRef<HTMLDivElement>(null)
  const scrollBottom = useScrollToBottom(chatRef)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottomRef = useRef(true)
  // preferred = the user's chosen width (the only value persisted); panelWidth =
  // what fits the current window. Deriving the display width from the preference
  // means a transiently small window never permanently shrinks the panel.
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
  /** the settings as last read, for what the panel shows and gates (settingsRef stays the run's own copy) */
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null)
  /** connection of the two subscription providers, and the actions of their connect cards */
  const subscription = useSubscriptionConnection()
  const statuses = subscription.statuses
  /** whether generate_image can run, as the main process answers (refreshed with the connection and before each run) */
  const imageGenAvailableRef = useRef(false)
  /** whether a connected AI can look at a picture; null until the main process answers */
  const imageAnalysisAvailableRef = useRef<boolean | null>(null)
  const refreshPictureTools = useCallback(
    (): Promise<void> =>
      // tests render the panel without a full preload bridge: a missing call must not take it down
      Promise.resolve()
        .then(() => window.hwpApi.aiToolCapabilities())
        .then((capabilities) => {
          imageGenAvailableRef.current = capabilities?.imageGeneration?.available === true
          imageAnalysisAvailableRef.current = capabilities?.imageAnalysis?.available ?? null
        })
        .catch(() => {
          imageGenAvailableRef.current = false
        }),
    [],
  )
  // a connection that came or went changes which picture tools can run
  useEffect(() => {
    const refresh = () => void refreshPictureTools()
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refreshPictureTools, statuses])
  const refreshSubscriptionRef = useRef(subscription.refresh)
  refreshSubscriptionRef.current = subscription.refresh
  /** The send gate every editor shares: holds a request made during a status check or in front
      of the first-connection notice, refuses in front of "not connected", and writes this
      panel's settings changes ("continue with …", the acknowledged notice) onto the stored ones */
  const sendGate = useAiSendGate<{
    text: string
    attachments?: AttachmentMeta[]
    scope: SelectionScope | null
    skillUse: SkillUse
  }>({
    settings: aiSettings,
    statuses,
    store: MODEL_BRIDGE,
    holdOnCheckFailure: true,
    start: (held) => {
      send(held.text, held.attachments, held.scope, held.skillUse)
    },
    onNotConnected: () => refreshSubscriptionRef.current(),
    onSettingsSaved: setAiSettings,
  })
  const sendGateRef = useRef(sendGate)
  sendGateRef.current = sendGate
  useEffect(() => {
    let alive = true
    const refresh = () => {
      window.hwpApi.getAiSettings().then(
        (next) => {
          if (alive) setAiSettings(next)
        },
        () => {},
      )
    }
    const onFocus = () => {
      refresh()
      // a sign-in or install finished outside the app shows up once the window is back
      if (sendGateRef.current.peek().kind === 'connect') refreshSubscriptionRef.current()
    }
    refresh()
    window.addEventListener('focus', onFocus)
    const off = window.hwpApi.onAiSettingsChanged(refresh)
    return () => {
      alive = false
      window.removeEventListener('focus', onFocus)
      off()
    }
  }, [])
  /** the transport's structured copy of its last failure; onError matches it to its message */
  const streamErrorRef = useRef<IpcStreamError | null>(null)
  /** usage windows the subscription program reported last */
  const [subscriptionUsage, setSubscriptionUsage] = useState<AiSubscriptionUsage[]>([])
  // usage a picture request reported reaches every window (the chat stream only its own);
  // the shared merge keeps the windows a report does not name
  useSubscriptionUsageUpdates(() => window.hwpApi.aiSubscription, setSubscriptionUsage)
  /** the input of the last run was cut to fit a limit */
  const [inputTruncated, setInputTruncated] = useState(false)
  const langRef = useRef(lang)
  langRef.current = lang
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  /** instruction of the last run, for a retry */
  const runInstructionRef = useRef('')
  /** why the app stopped the last run, for "Continue"; null once another run starts */
  const runStopRef = useRef<AgentRunStop | null>(null)
  /** the skills of the stopped run without a Continue note, so a second Continue does not stack them */
  const continueBaseRef = useRef<SkillUse | null>(null)
  /** document changes of the in-flight run, in the order they were made */
  const runChangesRef = useRef<HwpChange[]>([])
  /** foreign-change count read when the in-flight run began; null when it could not be read */
  const runForeignRef = useRef<number | null>(null)
  /** the user took the previous run back: the model is told with the next message */
  const revertedNoteDueRef = useRef(false)

  const patchLast = (patch: Partial<ChatEntry> | ((last: ChatEntry) => Partial<ChatEntry>)) => {
    setChat((prev) => {
      const next = [...prev]
      const last = next[next.length - 1]
      if (!last || last.role !== 'assistant') return prev
      next[next.length - 1] = { ...last, ...(typeof patch === 'function' ? patch(last) : patch) }
      return next
    })
  }

  /** What the finished run changed, for its last reply; absent when it changed nothing. */
  const takeRunChanges = (): { changes: RunChanges } | Record<string, never> => {
    const items = runChangesRef.current
    runChangesRef.current = []
    if (items.length === 0) return {}
    // the plugin marked each change on the pages as it made it (and said so)
    setMarksShown(marksOnPageRef.current)
    const foreign = runForeignRef.current
    // a run whose starting point is unknown cannot be checked, so it is not offered for undo
    return {
      changes: { items, foreign: foreign ?? -1, state: foreign === null ? 'refused' : 'applied' },
    }
  }

  /**
   * The project folder (spec 5): the chip under the input, the chat menu, the
   * notices. With no project chosen the panel keeps its per-document chat.
   */
  const project = useProjectPanel({
    editor: 'hwp',
    lang,
    busy,
    loop: () => loopRef.current,
    consolidation: () => {
      // "[Tidy up]" goes the way the gate decided on, like a send would
      const live = sendGateRef.current.settings
      if (live && !loopRef.current?.busy) settingsRef.current = live
      const transport = transportRef.current
      return transport ? { transport, gate: () => sendGateRef.current.peek() } : null
    },
    onOpen: (opened, initial) => openChat(opened, initial),
    onRemoteMessages: (entries, running) => {
      setChat((prev) => placeRemoteEntries(prev, entries.map(chatEntryOf), running))
    },
    onNewChat: () => startNewChat(),
  })
  projectRef.current = project

  const transportRef = useRef<ReturnType<typeof createElectronTransport> | null>(null)
  if (!transportRef.current)
    transportRef.current = createElectronTransport(() => settingsRef.current!, {
      lang: () => langRef.current,
      onStreamError: (error) => {
        streamErrorRef.current = error
      },
      onSubscriptionUsage: setSubscriptionUsage,
      onInputTruncated: () => setInputTruncated(true),
    })

  /** the person's words of the run that is going: import_attachment may hand them to a new tab */
  const runRequestRef = useRef('')
  const loadGeneratedHwpxRef = useRef(loadGeneratedHwpx)
  loadGeneratedHwpxRef.current = loadGeneratedHwpx
  const placeBuiltDocumentRef = useRef(placeBuiltDocument)
  placeBuiltDocumentRef.current = placeBuiltDocument
  /** hangeul-gosu is listed and on for this editor (so the bundled Python is there) */
  const gosuOnRef = useRef(false)
  /** the skill list read in flight; a send waits for it so its first request knows the tool */
  const gosuReadRef = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    const skillsBridge = windowUserSkillsBridge()
    if (!skillsBridge) return
    let alive = true
    let seq = 0
    const read = () => {
      const mine = ++seq
      gosuReadRef.current = skillsBridge
        .list()
        .then((raw) => {
          if (alive && mine === seq) gosuOnRef.current = gosuSkillOn(raw)
        })
        .catch(() => {
          if (alive && mine === seq) gosuOnRef.current = false
        })
    }
    read()
    const off = skillsBridge.onChanged(read)
    return () => {
      alive = false
      off()
    }
  }, [])
  const skillRef = useRef<ReturnType<typeof createHwpSkill> | null>(null)
  if (!skillRef.current)
    skillRef.current = createHwpSkill({
      formReview,
      // through the ref: the editor behind the bridge may be replaced while the panel lives
      bridge: new Proxy({} as AgentBridge, {
        get: (_target, method: keyof AgentBridge) => bridgeRef.current[method],
      }),
      label: tGlobal,
      onChange: (change) => {
        runChangesRef.current.push(change)
        // the view follows the work: a change far down the document would go unseen. The
        // caret goes there without selecting it: the mark shows the change, and a selection
        // laid over the last change would hide its mark once the run ends
        if (change.place) {
          void bridgeRef.current.reveal({ ...change.place, length: 0 }).catch(() => {})
        }
      },
      confirmMemoRemoval: (refusal) => memoGateRef.current!.ask(refusal),
      imageGenAvailable: () => imageGenAvailableRef.current,
      pictureAnalysisAvailable: () => imageAnalysisAvailableRef.current !== false,
      // a Markdown attachment as a new Hangul tab; the request of this run may go along
      importAttachment: async (name, handOver) => {
        const attachment = availableAttachmentsRef
          .current()
          .find((candidate) => candidate.name === name)
        if (!attachment) {
          return { ok: false, error: `there is no file named "${name}" attached to this chat.` }
        }
        const request = handOver ? runRequestRef.current.trim() : ''
        return window.hwpApi.importAttachmentAsDocument(attachment.path, request || undefined)
      },
      // build_document: only with the skill on, a window that builds and a tab to put it in
      gosu: {
        offered: () =>
          gosuBuildOffered({
            skillOn: gosuOnRef.current,
            canBuild: typeof window.hwpApi.gosuBuild === 'function',
            canPlace: !!placeBuiltDocumentRef.current,
          }),
        build: (request) =>
          window.hwpApi.gosuBuild
            ? window.hwpApi.gosuBuild(request)
            : Promise.resolve({
                ok: false as const,
                reason: 'unavailable' as const,
                messages: ['document building is not available here'],
              }),
        cancel: (token) => window.hwpApi.gosuCancel?.(token) ?? Promise.resolve(false),
        place: (bytes, name, earlier) => {
          const fn = placeBuiltDocumentRef.current
          if (!fn) return Promise.resolve({ ok: false as const, error: 'no tab to open it in' })
          return fn(bytes, name, earlier)
        },
      },
      loadGeneratedHwpx: (path) => {
        const fn = loadGeneratedHwpxRef.current
        if (!fn) {
          return Promise.resolve({
            ok: false as const,
            error: 'Opening generated HWP files is not available here.',
          })
        }
        return fn(path)
      },
      // the model names an attachment; only files the panel shows can be found
      attachmentPath: (name) =>
        availableAttachmentsRef.current().find((attachment) => attachment.name === name)?.path ??
        null,
      attachmentNames: () =>
        availableAttachmentsRef
          .current()
          .filter((attachment) => ATTACHMENT_IMAGE_EXTS.has(attachment.ext))
          .map((attachment) => attachment.name),
      readAttachmentDocument: async (name) => {
        const attachment = availableAttachmentsRef
          .current()
          .find((candidate) => candidate.name === name)
        if (!attachment) {
          return {
            ok: false,
            error: `there is no file named "${name}" attached to this chat (see the attachment list)`,
          }
        }
        return window.hwpApi.readAttachmentDocument(attachment.path)
      },
      getOutlineStyleMap: async () => (await window.hwpApi.getOutlineStyleMap?.()) ?? null,
      getBibEntries: async () => {
        const res = await window.hwpApi.bibList?.()
        return res && res.ok ? res.entries : []
      },
      addAiBibCandidates: (candidates) =>
        window.hwpApi.bibAddAiCandidates
          ? window.hwpApi.bibAddAiCandidates(candidates)
          : Promise.resolve({
              ok: false as const,
              reason: 'unauthorized' as const,
              error: 'Bibliography library is not available here.',
            }),
      webSearch: (query, maxResults) => window.hwpApi.webSearch(query, maxResults),
      internetToolsEnabled: async () => {
        const outbound = windowOutboundBridge()
        if (!outbound) return false
        try {
          if ((await outbound.internetToolsEnabled()) !== true) return false
        } catch {
          return false
        }
        const messages = loopRef.current?.messages ?? []
        const driveSeen = messages.some(
          (m) =>
            m.role === 'tool' &&
            m.results.some(
              (r) => !r.isError && (r.name === 'drive_read' || r.name === 'drive_search'),
            ),
        )
        if (driveSeen) return false
        return true
      },
    })

  // Opt-in local PII pseudonymization (session memory only; cleared when tab closes)
  const [privacyMode, setPrivacyMode] = useState<HwpPrivacyMode>('off')
  const [privacyCount, setPrivacyCount] = useState(0)
  const privacyModeRef = useRef<HwpPrivacyMode>('off')
  privacyModeRef.current = privacyMode
  const privacyVaultRef = useRef<PseudonymVault | null>(null)
  if (!privacyVaultRef.current) privacyVaultRef.current = new PseudonymVault('standard')
  const cyclePrivacyMode = (): void => {
    setPrivacyMode((prev) => {
      const next: HwpPrivacyMode =
        prev === 'off' ? 'standard' : prev === 'standard' ? 'strict' : 'off'
      if (next === 'off') {
        privacyVaultRef.current?.clear()
        setPrivacyCount(0)
      } else {
        privacyVaultRef.current?.setLevel(next)
      }
      return next
    })
  }

  // The loop is built once; every mutable value goes through a ref getter
  const loopRef = useRef<AgentLoop | null>(null)
  if (!loopRef.current) {
    const composedSkill = wrapSkillWithPseudonym(
      // the run's plan lays the request out: sections at the end, tools in drawers (decision 0237)
      withToolDrawers(
        composeWithDrive('hwp+files', '', () => loopRef.current?.messages ?? [], [
          skillRef.current.skill,
          createFilesSkill(() => availableAttachmentsRef.current()),
          inlineQuestions.askQuestionsSkill,
          // the person's skills: use_skill, read_skill_file, propose_skill (app-run tools)
          ...panelUserSkills({
            editor: 'hwp',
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
          // the chosen project folder: its context and its four app-run tools (spec 5.4, 5.5)
          ...panelProjectSkill({ run: project.chat.run, lang: () => langRef.current }),
        ]),
        skillRef.current!,
      ),
      () => privacyModeRef.current,
      privacyVaultRef.current,
      () => setPrivacyCount(privacyVaultRef.current?.size() ?? 0),
    )
    loopRef.current = new AgentLoop({
      transport: transportRef.current,
      sentWithDocument: true,
      // a local model that reported no tool support answers in text only
      toolsAllowed: () =>
        settingsRef.current ? localModelCapabilities(settingsRef.current).tools !== false : true,
      skill: composedSkill,
      systemSuffix: () => aiLangDirective(langRef.current),
      // edits undoing each other (a look given, then the old one back) bring the document back to an earlier state
      documentState: () => skillRef.current?.documentState(),
      events: {
        onText: (text) => patchLast({ text }),
        onToolStart: (call) => {
          // Live "running" chip: replaced in place by onToolExecuted
          patchLast((last) => ({
            tools: [
              ...(last.tools ?? []),
              { name: call.name, summary: toolStepLabel(call.name), running: true },
            ],
          }))
        },
        onToolExecuted: ({ call, execution }) => {
          const activity: ToolActivity = {
            name: call.name,
            summary: execution.summary,
            isError: execution.isError,
            ...(execution.hiddenFromSteps ? { hiddenFromSteps: true } : {}),
            output: execution.output?.slice(0, TOOL_OUTPUT_MAX_CHARS),
          }
          // a question card is kept whole (input and output) so a reopened chat redraws it
          const questionInput = isQuestionToolActivity(call)
            ? questionInputText(call.input)
            : undefined
          runToolsRef.current.push(
            isQuestionToolActivity(call)
              ? {
                  ...activity,
                  output: execution.output?.slice(0, QUESTION_TOOL_FIELD_MAX),
                  ...(questionInput !== undefined ? { input: questionInput } : {}),
                }
              : activity,
          )
          runStepsRef.current.push({
            name: call.name,
            input: call.input,
            isError: execution.isError,
            summary: execution.summary,
          })
          patchLast((last) => {
            // Swap out the running placeholder pushed by onToolStart (parse-fail calls have none)
            const tools = [...(last.tools ?? [])]
            if (tools.at(-1)?.running) tools.pop()
            return { tools: [...tools, activity] }
          })
        },
        onTurnEnd: () => {
          patchLast({ streaming: false })
          setChat((prev) => [...prev, { role: 'assistant', text: '', streaming: true }])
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
          const changed = {
            ...takeRunChanges(),
            ...finishReview(!!(cancelled || turnLimit || truncated || stalled)),
          }
          persistMessage('assistant', final, runToolsRef.current)
          runToolsRef.current = []
          // decided from the tool results, not from what the reply says it did
          const unfinished = unfinishedSteps(runStepsRef.current).map((step) => step.summary)
          runStepsRef.current = []
          patchLast((last) => ({
            streaming: false,
            text: final || (last.tools?.length ? last.text : tGlobal('aiNoReply')),
            // A stop mid-tool can leave a running placeholder behind — drop it
            tools: last.tools?.filter((tl) => !tl.running),
            ...changed,
            ...(unfinished.length > 0 ? { unfinished } : {}),
          }))
          projectRef.current?.finishSend()
        },
        onError: (error, stop) => {
          const blocked = blockedRunOf(streamErrorRef.current, error)
          streamErrorRef.current = null
          runStopRef.current = stop ?? null
          // kept on this PC only, as words and counts (no text of the document or the model)
          if (stop) window.hwpApi.noteAiRunStop?.(stop)
          if (blocked) {
            // the queue must not fire one message after another into the same wall
            msgQueueRef.current.hold()
            refreshSubscriptionRef.current()
          }
          // a run can fail after it already changed the document: those changes stay listed
          const changed = { ...takeRunChanges(), ...finishReview(true) }
          setChat((prev) => {
            const next = [...prev]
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
                // the loop reports in English; a stop it explains is shown in the screen language
                text: stop ? runStopText(stop, langRef.current) : error,
                isError: true,
                ...(blocked ? { blocked } : {}),
                ...(stop ? { stop } : {}),
                tools: last.tools?.filter((tl) => !tl.running),
                ...changed,
              }
            }
            return next
          })
          projectRef.current?.finishSend()
        },
      },
    })
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      cancelPreparation()
      // a question still on screen cannot be answered after the panel is gone
      memoGateRef.current?.cancel()
      loopRef.current?.cancel()
      void reviewRun.current?.finish(true)
      reviewRun.current = null
    }
  }, [])

  useEffect(() => memoGateRef.current!.subscribe(setMemoApproval), [])

  useEffect(() => {
    if (stickToBottomRef.current) {
      chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight })
    }
  }, [chat, busy, inputTruncated])

  const onChatScroll = (): void => {
    const el = chatRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    scrollBottom.onScroll()
  }

  /**
   * No run was started: the connect prompt / the first-connection notice at the
   * end of the chat is the answer, so it is brought into view.
   */
  const showWhatHoldsTheSend = (): void => {
    stickToBottomRef.current = true
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight })
  }

  /** the attachments of the run in progress, for a retry of it */
  const runAttachmentsRef = useRef<AttachmentMeta[]>([])
  /** the skills of the run in progress: a retry sends the same skill text */
  const runSkillUseRef = useRef<SkillUse>(NO_SKILL_USE)

  /** Returns false when no run was started (the text stays with the caller). */
  const send = (
    text: string,
    attachmentsOverride?: AttachmentMeta[],
    /** undefined: what is selected now; a value: what was selected when the message was written */
    scopeOverride?: SelectionScope | null,
    /** the chosen skills: their text goes to the model, their chips onto the bubble */
    skillUse: SkillUse = NO_SKILL_USE,
  ): boolean => {
    const instruction = text.trim()
    const loop = loopRef.current
    if (
      !instruction ||
      !loop ||
      loop.busy ||
      reverting ||
      preparingRun.current ||
      reviewRun.current
    )
      return false
    // A request made during a status check or in front of the first-connection notice is
    // held and starts by itself once the way is clear; in front of "not connected" nothing
    // is kept. Either way nothing is sent now and the text stays with the caller.
    const sentScope = scopeOverride === undefined ? scopeRef.current : scopeOverride
    if (
      !sendGate.admit({
        text: instruction,
        attachments: attachmentsOverride,
        scope: sentScope,
        skillUse,
      })
    ) {
      showWhatHoldsTheSend()
      return false
    }
    stickToBottomRef.current = true
    streamErrorRef.current = null
    runStopRef.current = null
    continueBaseRef.current = null
    setInputTruncated(false)
    runInstructionRef.current = instruction
    runChangesRef.current = []
    runForeignRef.current = null
    // the marks show what the last run did; a new run starts without them
    clearMarks()
    // the message takes the composer's attachments: echoed on the bubble, images sent with
    // it, the other files read through the files skill, now and in later turns
    const sentAtts = attachmentsOverride ?? attachmentsRef.current
    if (sentAtts.length > 0) {
      const seen = new Set(sentAttachmentsRef.current.map((a) => a.path))
      sentAttachmentsRef.current = [
        ...sentAttachmentsRef.current,
        ...sentAtts.filter((a) => !seen.has(a.path)),
      ]
      if (!attachmentsOverride) setAttachments([])
    }
    runAttachmentsRef.current = sentAtts
    runScopeRef.current = sentScope
    skillRef.current!.setSelection(sentScope)
    const scopeQuote: AiScopeQuoteData | undefined = sentScope
      ? {
          label: t('aiScopeSelection', { words: countWords(scopeText(sentScope)) }),
          text: scopeExcerpt(sentScope),
        }
      : undefined
    runToolsRef.current = []
    persistMessage('user', instruction, undefined, scopeQuote, skillUse.chips)
    setChat((prev) => [
      ...prev,
      {
        role: 'user',
        text: instruction,
        ...(sentAtts.length > 0 ? { attachments: sentAtts } : {}),
        ...(scopeQuote ? { scope: scopeQuote } : {}),
        ...(skillUse.chips.length > 0 ? { skills: skillUse.chips } : {}),
      },
      { role: 'assistant', text: '', streaming: true },
    ])
    setPrompt('')
    skillsRef.current.consume(skillUse)
    skillTemplatesRef.current.noteRequest(text)
    runRequestRef.current = text
    runSkillUseRef.current = skillUse
    runStepsRef.current = []
    const review = skillRef.current!.beginRun()
    reviewRun.current = review
    const owner: { release?: () => void } = {}
    preparingRun.current = owner
    const isCurrent = () => mountedRef.current && preparingRun.current === owner
    setBusy(true)
    void (async () => {
      try {
        const [settings, foreign, images] = await Promise.all([
          window.hwpApi.getAiSettings(),
          bridgeRef.current.foreignChanges().catch(() => null),
          sentAtts.length > 0 ? collectImages(sentAtts) : Promise.resolve([]),
          skillRef.current!.refreshContext(),
          // right after launch the list waits for the bundled Python check; the first
          // request must not go out before it says whether build_document is offered
          gosuReadRef.current,
          // a request held for the connection check goes out the moment the check ends
          refreshPictureTools(),
        ])
        if (!isCurrent()) return
        settingsRef.current = settings
        runForeignRef.current = foreign
        // what this run sends, fixed now that the document, the selection and the settings are read
        skillRef.current!.prepareRun({
          // a skill the person chose says what the work needs as much as their words do
          request: skillUse.text ? `${text}\n${skillUse.text}` : text,
          attachments: availableAttachmentsRef.current().map((attachment) => attachment.name),
          toolDrawers: toolDrawerMode(settings),
          mcpUsable: windowMcpUsableServers().size > 0,
        })
        setAiSettings(settings)
        const noted = revertedNoteDueRef.current
        revertedNoteDueRef.current = false
        // the skill text rides with this request only; the bubble and the record keep the chips
        const asked = instruction + skillUse.text
        // the chosen project's context, read now and fixed for this request (spec 5.4)
        const projectForSend = projectRef.current
        owner.release = () => projectForSend?.finishSend()
        await projectForSend?.prepareSend()
        if (!isCurrent()) return
        // Mask user prompt locally when privacy pseudonymization is active
        const rawPrompt = noted ? `${REVERTED_NOTE}\n\n${asked}` : asked
        const outgoingPrompt = privacyVaultRef.current
          ? maskUserMessageForPrivacy(rawPrompt, privacyModeRef.current, privacyVaultRef.current)
          : rawPrompt
        if (privacyModeRef.current !== 'off') {
          setPrivacyCount(privacyVaultRef.current?.size() ?? 0)
        }
        loop.run(outgoingPrompt, images.length > 0 ? images : undefined)
        if (isCurrent()) preparingRun.current = null
      } catch (err) {
        if (!isCurrent()) return
        cancelPreparation()
        patchLast({
          ...finishReview(true),
          streaming: false,
          text: err instanceof Error ? err.message : String(err),
          isError: true,
        })
      }
    })()
    return true
  }

  // a request that runs as soon as it arrives goes through the same gate as a typed one;
  // when that gate does not start it, it waits in the input box as a typed one would
  useEffect(() => {
    if (!prefill?.autoRun) return
    if (!send(prefill.text)) setPrompt(prefill.text)
    onPrefillTaken?.(prefill)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per handed request
  }, [prefill])

  const stop = (): void => {
    // a run waiting on the memo question stops now: the call is answered "keep"
    memoGateRef.current?.cancel()
    msgQueue.hold()
    if (preparingRun.current) {
      cancelPreparation()
      patchLast({ streaming: false, text: t('aiStopped'), ...finishReview(true) })
    }
    loopRef.current?.cancel()
  }

  useAiEscapeStop({
    busy,
    onStop: stop,
    isBlocked: () =>
      document.fullscreenElement !== null ||
      document.querySelector('.hwp-presentation, [data-hwp-presentation="true"]') !== null,
  })

  /** Enter while a reply runs: the draft joins the queue above the composer */
  const enqueueDraft = () => {
    const text = prompt.trim()
    if (!text) return
    skills.withSkills(text, (skillUse) => enqueueWith(text, skillUse))
  }
  const enqueueWith = (text: string, skillUse: SkillUse) => {
    skillsRef.current.consume(skillUse)
    // the queued message owns the composer's attachments and the selection it was written
    // about; the pump hands them back to send
    msgQueue.enqueue(text, {
      attachments: attachmentsRef.current,
      scope: scopeRef.current,
      skillUse,
    })
    setAttachments([])
    setPrompt('')
    // a message sent while a card waits closes it: the run goes on without the answer
    // (and cannot ask again in this run)
    inlineQuestions.closeOpenCard()
  }

  const retry = (): void => {
    send(
      runInstructionRef.current,
      runAttachmentsRef.current,
      runScopeRef.current,
      runSkillUseRef.current,
    )
  }

  /**
   * "Continue" on a run the app stopped after it had changed the document: the
   * same request goes again with a note from the app that part of the work is
   * already in the document, so the model goes on instead of starting over.
   */
  const continueRun = (): void => {
    const stop = runStopRef.current
    if (!stop) return
    const base = continueBaseRef.current ?? runSkillUseRef.current
    const sent = send(runInstructionRef.current, runAttachmentsRef.current, runScopeRef.current, {
      ...base,
      text: `${base.text}\n\n${runContinueNote(stop)}`,
    })
    if (sent) continueBaseRef.current = base
  }

  /** A send typed in the composer: the chosen skills are read first, then it goes out. */
  const sendPrompt = (): void => {
    const text = prompt.trim()
    if (!text && attachedMemos.length === 0) return
    inlineQuestions.supersedeOpen()
    const memoBlock = buildMemoBatchPromptSection(attachedMemos)
    const composed = memoBlock ? (text ? `${memoBlock}\n\n${text}` : memoBlock) : text
    if (attachedMemos.length > 0) setAttachedMemos([])
    skills.withSkills(composed, (skillUse) => send(composed, undefined, undefined, skillUse))
  }

  /** "Continue with …" on a blocked run: that provider becomes the selection, then the request reruns */
  const continueWith = (provider: AiProviderId): void => sendGate.continueWith(provider, retry)

  // the editor's history is one stack: only the newest run still in the document can be taken back
  const revertableIdx = revertableIndex(chat.map((entry) => entry.changes?.state))
  /** the newest user message: the one the last run (and its skills) belongs to */
  const lastUserIdx = chat.map((entry) => entry.role).lastIndexOf('user')

  const revert = (idx: number): void => {
    const changes = chat[idx]?.changes
    if (!changes || changes.state !== 'applied' || idx !== revertableIdx || busy || reverting)
      return
    const settle = (state: RunChanges['state']): void => {
      if (!mountedRef.current) return
      setChat((prev) =>
        prev.map((entry, i) =>
          i === idx && entry.changes ? { ...entry, changes: { ...entry.changes, state } } : entry,
        ),
      )
      if (state === 'reverted' || state === 'partial') {
        revertedNoteDueRef.current = true
        // what they marked was taken back, or moved under them
        clearMarks()
      }
      setReverting(false)
    }
    setReverting(true)
    bridgeRef.current.undo(changes.items.length, changes.foreign).then(
      (result) => settle(undoOutcome(result)),
      () => settle(undoOutcome(null)),
    )
  }

  /** Today's "new chat": the screen, the loop and everything the conversation carried start over. */
  const resetConversation = (): void => {
    stop()
    msgQueue.clear()
    sendGate.reset()
    loopRef.current?.reset()
    // servers off in this chat and "always allow in this chat" go too (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    void reviewRun.current?.finish(true)
    reviewRun.current = null
    revertedNoteDueRef.current = false
    sentAttachmentsRef.current = []
    setAttachments([])
    setScopeCleared(null)
    setBusy(false)
    setChat([])
    skills.resetConversation()
    skillRef.current?.resetConversation()
    skillCards.reset()
    skillTemplates.reset()
    // question cards belong to the chat: an open one answers skip, all states go
    inlineQuestions.resetConversation()
    clearMarks()
  }

  /** "New chat": a new chat of the chosen project, or (no project) today's reset (spec 5.3.7) */
  const startNewChat = (): void => {
    resetConversation()
    if (projectRef.current?.chat.projectId) void projectRef.current.chat.newChat()
  }

  /** A project chat, this document's earlier chat, or (no project) the document's own chat opened. */
  const openChat = (opened: ProjectChatOpened, initial = false): void => {
    // a send made while the panel started (a request handed to this tab) keeps its chat
    if (initial && (chatNowRef.current.length > 0 || loopRef.current?.busy)) return
    resetConversation()
    if (opened.kind === 'document') {
      const ids = chatIdsRef.current
      if (ids) loadDocumentChat(ids)
      return
    }
    showStoredChat(opened.entries)
  }

  /** Show a stored conversation and hand it to the model (role and text only). */
  const showStoredChat = (stored: readonly StoredEntry[]): void => {
    // skill cards come back closed; a saved card's record is not part of the conversation
    const messages = skillCardsRef.current.restore(stored)
    setChat(messages.map(chatEntryOf))
    // the next request re-reads the current text of the skills this conversation used
    skillsRef.current.restoreHistory(
      messages.map((message) =>
        message.role === 'user' ? skillChipRefsOf(message.skills) : undefined,
      ),
    )
    // a reopened conversation starts with no MCP choices of another chat (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    loopRef.current?.restore(
      messages.map((message) => ({ role: message.role, text: message.text })),
    )
  }

  /** This document's own conversation, as kept with it; nothing while a project chat shows. */
  const loadDocumentChat = (ids: { projectId: string; chatId: string }): void => {
    const api = window.projectApi
    if (!api) return
    void api
      .loadChat({ projectId: ids.projectId, chatId: ids.chatId, limit: 200 })
      .then((stored) => {
        if (!mountedRef.current || stored.length === 0) return
        // a message the user sent while the record loaded is not replaced. Decided here and
        // not in the state update, which React runs later: the model is to get the same
        if (chatNowRef.current.length > 0 || loopRef.current?.busy) return
        if (projectRef.current?.chat.chat) return
        showStoredChat(stored)
      })
      .catch(() => {
        // the panel opens without the earlier conversation
      })
  }

  // the conversation kept with this document: bound to its file, restored when the panel opens
  useEffect(() => {
    const api = window.projectApi
    if (!api) return
    void api
      .resolveChat({ filePath: filePathRef.current ?? null, tempChatId: `unsaved-${Date.now()}` })
      .then((ids) => {
        chatIdsRef.current = ids
        for (const msg of pendingPersistRef.current.splice(0)) {
          persistMessage(msg.role, msg.text, msg.tools, msg.scope, msg.skills)
        }
        loadDocumentChat(ids)
      })
      .catch(() => {
        // the panel opens without the earlier conversation
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a document saved under a name for the first time takes its conversation along
  const savedPathRef = useRef(filePath)
  useEffect(() => {
    filePathRef.current = filePath
    // a first save or a save under another name: a project chat notes the document (spec 5.3.6)
    if (filePath && filePath !== savedPathRef.current) {
      void projectRef.current?.chat.documentSaved()
    }
    savedPathRef.current = filePath
    const ids = chatIdsRef.current
    if (!window.projectApi || !ids || !filePath || !ids.chatId.startsWith('unsaved-')) return
    void window.projectApi
      .rebindChat({ projectId: ids.projectId, tempChatId: ids.chatId, newFilePath: filePath })
      .then((rebound) => {
        if (rebound?.chatId) chatIdsRef.current = rebound
      })
      .catch(() => {
        // the conversation stays where it was kept
      })
  }, [filePath])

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
    resizer.addEventListener('lostpointercapture', cleanup)
    resizer.setPointerCapture(e.pointerId)
  }

  const starter = (text: string): void => {
    setPrompt(text)
    inputRef.current?.focus()
  }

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
        chatMenu={project.chatMenu}
        actions={
          <>
            <AiPanelSideButton
              lang={lang}
              onMove={(side) => window.hwpApi.setAiPanelPrefs({ side })}
            />
            <button
              type="button"
              className={`hwp-topbar-button${privacyMode !== 'off' ? ' is-active' : ''}`}
              aria-pressed={privacyMode !== 'off'}
              onClick={cyclePrivacyMode}
              title={t('aiPrivacyTip')}
            >
              {privacyMode === 'off'
                ? t('aiPrivacyOff')
                : privacyMode === 'standard'
                  ? t('aiPrivacyStandard')
                  : t('aiPrivacyStrict')}
              {privacyMode !== 'off' && privacyCount > 0
                ? ` · ${t('aiPrivacyCount', { count: String(privacyCount) })}`
                : ''}
            </button>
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

      <div className="ai-chat" ref={chatRef} onScroll={onChatScroll}>
        {chat.length === 0 && (
          <div className="ai-chat-empty">
            <div className="ai-chat-empty-badge" aria-hidden="true">
              <AiMark size={24} />
            </div>
            <div className="ai-chat-empty-title">{t('aiEmptyTitle')}</div>
            <div className="ai-chat-empty-body">{t('aiEmptyBody')}</div>
            <div className="ai-starter-list">
              <button
                type="button"
                className="ai-starter"
                onClick={() => starter(t('aiStarterSummarizePrompt'))}
              >
                {t('aiStarterSummarize')}
              </button>
              <button
                type="button"
                className="ai-starter"
                onClick={() => starter(t('aiStarterProofreadPrompt'))}
              >
                {t('aiStarterProofread')}
              </button>
            </div>
            <AiEmptyHints lang={lang} showSkill={Boolean(skills.composer)} showDocMention />
          </div>
        )}
        {chatRows.map(({ entry, work, workBusy, workError }, i) => {
          if (entry.role === 'user') {
            return (
              <div key={i} className="ai-msg ai-msg-user">
                {entry.scope && <AiScopeQuote scope={entry.scope} />}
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
                        className="ai-retry-btn"
                        onClick={() =>
                          send(
                            entry.text,
                            entry.attachments ?? [],
                            null,
                            // the newest message is the run that failed: its skills go again
                            i === lastUserIdx ? runSkillUseRef.current : NO_SKILL_USE,
                          )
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
          if (!entry.text && !entry.streaming && !hasTools && !entry.changes) return null
          const isLast = i === chat.length - 1
          // Action row appears once per completed reply: on the turn's final segment only
          // (mid-turn segments have a following assistant entry; the live turn ends when !busy)
          const nextEntry = chat[i + 1]
          const turnEnded = nextEntry ? nextEntry.role === 'user' : !busy
          const showToolbar = !entry.streaming && turnEnded && !!entry.text && !entry.isError
          const blocked = entry.blocked
          return (
            <div
              key={i}
              className={`ai-msg ai-msg-assistant${entry.isError && !blocked && !entry.stop ? ' ai-msg-error' : ''}${entry.streaming ? ' ai-msg-streaming' : ''}`}
            >
              <ReplyToolSteps
                lang={lang}
                tools={work}
                restored={entry.restored}
                active={workBusy}
                isError={workError}
              />
              {blocked ? (
                <AiBlockedNotice
                  kind={blocked.kind}
                  provider={blocked.provider}
                  resetsAt={blocked.resetsAt}
                  freeCode={blocked.freeCode}
                  message={entry.text}
                  settings={aiSettings ?? {}}
                  // the continue button belongs to the run that just stopped, not to older replies
                  statuses={isLast && !busy ? (statuses ?? {}) : {}}
                  lang={lang}
                  onContinueWith={continueWith}
                />
              ) : entry.stop ? (
                <AiRunStopNotice
                  stop={entry.stop}
                  lang={lang}
                  // going on belongs to the run that just stopped, not to older replies
                  onContinue={isLast && !busy && !reverting ? continueRun : undefined}
                />
              ) : (
                entry.text && (
                  <div dir="auto">
                    <AiAssistantBody
                      lang={lang}
                      text={entry.text}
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
              {entry.reviewRoundId && !entry.restored && formReview && onOpenFormReview && (
                <FormReviewSummary
                  session={formReview}
                  roundId={entry.reviewRoundId}
                  onOpen={onOpenFormReview}
                />
              )}
              {entry.unfinished && <UnfinishedSteps steps={entry.unfinished} />}
              <SkillUsedNotes tools={entry.tools} />
              {project.messageParts(entry)}
              {entry.skillProposals?.map((key) => skillCards.render(key))}
              {entry.changes && (
                <AiChangesCard
                  lang={lang}
                  state={entry.changes.state}
                  count={hwpChangeCount(entry.changes.items)}
                  lines={entry.changes.items.map(hwpChangeLine)}
                  canRevert={i === revertableIdx && !busy && !reverting}
                  onRevert={() => revert(i)}
                  onClearMarks={i === revertableIdx && marksShown ? clearMarks : null}
                  onShowLine={(index) => {
                    const place = entry.changes?.items[index]?.place
                    if (place) void bridgeRef.current.reveal(place).catch(() => {})
                  }}
                />
              )}
              <AiReplyProgress
                lang={lang}
                reply={entry}
                thinking={t('aiThinking')}
                working={t('aiWorking')}
                paused={inlineQuestions.waitingForPerson}
              />
              {showToolbar && (
                <AiReplyFooter
                  lang={lang}
                  isLast={isLast}
                  copyText={entry.text}
                  nextSteps={
                    isLast
                      ? {
                          context: {
                            aiVisible: true,
                            streaming: Boolean(entry.streaming),
                            completedNormally: !entry.isError && !entry.blocked && !entry.stop,
                            editorKind: 'hwp',
                            editedDocument: Boolean(entry.changes),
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
        {sendGate.connectChoice && (
          <AiConnectPrompt
            choice={sendGate.connectChoice}
            statuses={statuses ?? {}}
            lang={lang}
            disabled={subscription.busy}
            attention={sendGate.connectAttention}
            onOpenSettings={() => void window.hwpApi.openAiModelSettings().catch(() => {})}
            onInstall={subscription.install}
            onUpdate={subscription.update}
            onCancelLogin={subscription.cancelLogin}
            onLogin={subscription.login}
            onRecheck={subscription.recheck}
            onAcceptMetered={subscription.acceptMetered}
            onOpenInstallHelp={subscription.openInstallHelp}
            onOpenConnectHelp={subscription.openConnectHelp}
          />
        )}
        {sendGate.noticeDue && (
          <AiFirstConnectionNotice
            lang={lang}
            codexKeepsHistory
            onAcknowledge={sendGate.acknowledgeNotice}
          />
        )}
        {inputTruncated && (
          <AiInputTruncatedNotice lang={lang} onDismiss={() => setInputTruncated(false)} />
        )}
        {aiSettings !== null && localModelCapabilities(aiSettings).tools === false && (
          <AiToolsUnsupportedNotice lang={lang} />
        )}
        {project.hint}
        {project.notices}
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
          header={
            (scope || attachedMemos.length > 0) && (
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
                {scope && (
                  <div className="ai-scope-row">
                    <span className="ai-scope-hint">
                      <button
                        className="ai-scope-label"
                        onClick={() => setScopePreviewOpen((open) => !open)}
                        aria-expanded={scopePreviewOpen}
                        data-tip={t('aiScopeSelectionTip')}
                      >
                        {t('aiScopeSelection', { words: countWords(scopeText(scope)) })}
                      </button>
                      <button
                        className="ai-scope-clear"
                        onClick={() => setScopeCleared(scope.key)}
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
                        {scopeText(scope).length > 400
                          ? `${scopeText(scope).slice(0, 400)}…`
                          : scopeText(scope)}
                      </div>
                    )}
                  </div>
                )}
              </>
            )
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
                onPickPc={() => void pickAttachments()}
                onPickedDocs={attachFromDrive}
                onPickedDrive={attachFromDrive}
                memoAttach={{
                  listMemos: async () => {
                    if (typeof bridgeRef.current?.listMemos !== 'function') return []
                    const listed = await bridgeRef.current.listMemos().catch(() => ({ memos: [] }))
                    return hwpMemosToReviewMemos(listed.memos)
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
              subscriptionStatuses={statuses ?? {}}
              onRefreshSubscriptions={subscription.refresh}
            />
          }
          footerBelow={project.picker}
          onPasteFiles={(files) => void onPasteFiles(files)}
          textareaRef={inputRef}
          onChange={setPrompt}
          onSend={sendPrompt}
          skills={skills.composer}
          docs={docMention}
          onStop={stop}
        />
      </div>

      {memoApproval && (
        <div className="memo-modal-backdrop ai-memo-approval-backdrop">
          <div
            className="memo-modal ai-memo-approval"
            role="dialog"
            aria-modal="true"
            aria-labelledby={memoApprovalTitleId}
            dir={lang === 'ar' || lang === 'he' ? 'rtl' : undefined}
          >
            <div className="memo-modal-head">
              <span id={memoApprovalTitleId} className="memo-modal-title">
                {t('aiMemoApprovalTitle', { count: memoApproval.count })}
              </span>
            </div>
            <div className="memo-modal-body">
              <ul className="ai-memo-approval-list">
                {memoApproval.memos.map((memo) => (
                  <li key={memo.id} className="ai-memo-approval-item">
                    <div className="ai-memo-approval-meta">
                      <span className="ai-memo-approval-author">
                        {memo.author.trim() || t('memoUnknownAuthor')}
                      </span>
                      {memo.page > 0 && (
                        <span className="ai-memo-approval-page">
                          {t('memoPage', { page: memo.page })}
                        </span>
                      )}
                    </div>
                    {memoApprovalPreview(memo) && (
                      <div className="ai-memo-approval-preview" dir="auto">
                        {memoApprovalPreview(memo)}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="memo-modal-foot">
              <div className="memo-modal-actions">
                <button
                  type="button"
                  className="memo-button"
                  autoFocus
                  onClick={() => memoGateRef.current?.answer(false)}
                >
                  {t('aiMemoApprovalKeep')}
                </button>
                <button
                  type="button"
                  className="memo-button memo-button-primary"
                  onClick={() => memoGateRef.current?.answer(true)}
                >
                  {t('aiMemoApprovalRemove')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}

/** The edits a run left undone, under its reply: the count, and their labels when opened. */
function UnfinishedSteps({ steps }: { steps: string[] }): ReactElement {
  const { t: tr } = useI18n()
  return (
    <details className="ai-unfinished">
      <summary className="ai-unfinished-summary">
        {tr('aiUnfinishedSteps', { n: steps.length })}
      </summary>
      <p className="ai-unfinished-note">{tr('aiUnfinishedNote')}</p>
      <ul className="ai-unfinished-list">
        {steps.map((step, j) => (
          <li key={j}>{step}</li>
        ))}
      </ul>
    </details>
  )
}

function IconNewChat(): ReactElement {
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
      <path
        d="M13.5 7.2v-3A1.7 1.7 0 0 0 11.8 2.5H4.2a1.7 1.7 0 0 0-1.7 1.7v6.1a1.7 1.7 0 0 0 1.7 1.7h1.1v2l2.6-2h1.3"
        strokeLinejoin="round"
      />
      <path d="M12.2 9.4v4M10.2 11.4h4" />
    </svg>
  )
}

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
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M5.5 2.5v11" />
      <path d="M12.5 8H8.1M9.8 5.9 7.7 8l2.1 2.1" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}
