import { Button, EmptyState, IconButton, iconPx } from '../ds'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import type { AgentMessage, AgentRunStop } from '@genoffice/agent-core'
import { FREE_SOLAR_NAME, SUBSCRIPTION_CHATGPT_USAGE_URL } from '@genoffice/ai-provider/browser'
import { htmlLang, type Lang } from '@genoffice/i18n'
import {
  AI_RUN_STOP_LABELS,
  AiChangesCard,
  AiMark,
  AiQuestionCard,
  aiSubscriptionText,
  freeSolarStopText,
  runStopNotice,
  type ActiveQuestionCardState,
  type AiChangeLine,
  type QuestionCardSubmission,
} from '@genoffice/ui'
import { evaluateMobileAiSendGate } from '@genoffice/mobile-bridge/ai-bridge'
import type {
  MobileAiSettingsSnapshot,
  MobileChatGptStatus,
} from '@genoffice/mobile-bridge/transport'
import { useMobileLocale, type MobileStringKey } from '../i18n'
import { FreeSolarStartSheet } from '../ai/FreeSolarParts'
import { mobileFreeSolarBridge } from '../ai/freeSolar'
import { ModelPickerSheet } from '../ai/ModelPickerSheet'
import type { MobileCurrentModel, MobileModelGroup } from '../ai/modelChoice'
import type { AiNoticeKind } from '../ai/notices'
import type { PendingPhoto } from '../ai/photos'
import { QueueStrip, type QueueStripItem } from '../ai/QueueStrip'
import type { AiTurn } from '../ai/turns'
import type { EditorAiLinks, EditorAiStart } from '../editors/editorKind'
import { AiReplyActions, AiReplyText, AiTurnSteps } from './AiTurnParts'
import { IconAiPhoto } from './icons/ai'
import { IconClose, IconSend, IconStop } from './MobileIcons'
import './AiSheetPanel.css'

/** How close to the end the message list must be to keep following new messages (one hit size). */
const FOLLOW_SLACK_PX = 48

/** A quick request: its id, its name, and the instruction it sends. */
type QuickRequest = readonly [id: string, label: MobileStringKey, prompt: MobileStringKey]

const SUMMARY: QuickRequest = ['summary', 'aiQuickSummary', 'aiQuickSummaryPrompt']
const TRANSLATE: QuickRequest = ['translate', 'aiQuickTranslate', 'aiQuickTranslatePrompt']
const TEXT_REQUESTS: readonly QuickRequest[] = [
  ['easy', 'aiQuickEasy', 'aiQuickEasyPrompt'],
  TRANSLATE,
  SUMMARY,
]
const EDIT_REQUESTS: readonly QuickRequest[] = [
  ...TEXT_REQUESTS,
  ['polish', 'aiQuickPolish', 'aiQuickPolishPrompt'],
]
const SHEET_REQUESTS: readonly QuickRequest[] = [
  SUMMARY,
  ['check', 'aiQuickCheck', 'aiQuickCheckPrompt'],
  ['totals', 'aiQuickTotals', 'aiQuickTotalsPrompt'],
  TRANSLATE,
]

/** The notice the panel shows; the name stays for the ChatGPT notices it started with. */
export type ChatGptRecoveryNoticeKind = AiNoticeKind | null

/** One run as the panel shows it, under the message it answers. */
export interface AiPanelTurn extends AiTurn {
  /** its message in `messages` */
  readonly messageIndex: number
}

/** The card of a run that changed the document (decision 0151). */
export interface AiPanelChangeCard {
  readonly id: number
  /** the message the card sits under (an index into `messages`); out of range: after the last */
  readonly afterIndex: number
  /** the editor's own summary, shown as a line of its own under the card */
  readonly summary: string
  readonly state: 'applied' | 'reverted'
  /** the changes one by one, where the editor can tell */
  readonly lines?: readonly AiChangeLine[]
  readonly onShowLine?: (index: number) => void
  /** only the most recent changing run's card can take its run back */
  readonly onUndo?: () => void
  /** the undo was pressed and the editor has not answered yet */
  readonly undoBusy?: boolean
}

/** The queue strip above the composer (PC's useChatRunQueue). */
export interface AiPanelQueue {
  readonly items: readonly QueueStripItem[]
  readonly paused: boolean
  readonly onResume: () => void
  readonly onClear: () => void
  readonly onUpdate: (id: string, text: string) => void
  readonly onMove: (id: string, toIndex: number) => void
  readonly onRemove: (id: string) => void
}

export interface AiSheetPanelProps {
  readonly aiEnabled: boolean
  readonly aiSettings: MobileAiSettingsSnapshot | null
  readonly chatgptStatus: MobileChatGptStatus | null
  readonly messages: readonly AgentMessage[]
  readonly turns?: readonly AiPanelTurn[]
  /** the links of an answer the open document can follow */
  readonly links?: EditorAiLinks
  readonly onFollowLink?: (href: string) => void
  readonly streaming: boolean
  readonly canMutate: boolean
  /** the kind's AI only reads (aiEditing 'readOnly'): one notice line in place of the read-only hint */
  readonly readOnlyKind?: boolean
  /** the AI can rewrite this document's text: shows the [Polish] chip */
  readonly canPolish?: boolean
  /** a workbook: the quick requests are about its cells, not about prose */
  readonly spreadsheet?: boolean
  /** what this document offers of its own before the first message */
  readonly start?: EditorAiStart
  readonly autoSwitchedNotice: boolean
  readonly recoveryNotice: ChatGptRecoveryNoticeKind
  /** free-limit: when the free allowance resets (epoch ms), when known */
  readonly noticeResetsAt?: number | null
  /** free-ai: why Solar Free stopped (a `FreePartnerStopCode`) */
  readonly noticeFreeCode?: string | null
  /** sends now, or queues while a run is going (the hook decides); `label` is shown in its place */
  readonly onSend: (prompt: string, label?: string) => void
  readonly onStop: () => void
  readonly onOpenSettings: () => void
  readonly onAcknowledgeSubscriptionNotice: () => void
  readonly onChatgptReconsent: () => void
  readonly onChatgptReconnect: () => void
  readonly onRetryLast?: () => void
  /** has the last message answered once more; absent when that run changed the document */
  readonly onAnswerAgain?: () => void
  /** run-stopped: which rule stopped the run */
  readonly noticeStop?: AgentRunStop | null
  /** run-stopped after the document was changed: goes on from there */
  readonly onContinueRun?: () => void
  /** The shared A2UI question card the AI is asking with (ask_questions), if any. */
  readonly questionCard?: ActiveQuestionCardState | null
  readonly onQuestionSubmit?: (answer: QuestionCardSubmission) => void
  readonly onQuestionSkip?: () => void
  /** the model the next turn runs on (the chip at the top) */
  readonly currentModel?: MobileCurrentModel | null
  readonly modelGroups?: readonly MobileModelGroup[]
  readonly modelSheetOpen?: boolean
  readonly onOpenModelSheet?: () => void
  readonly onCloseModelSheet?: () => void
  readonly onChooseModel?: (provider: string, model: string) => void
  readonly changeCards?: readonly AiPanelChangeCard[]
  readonly queue?: AiPanelQueue | null
  /** photos picked for the next message */
  readonly photos?: readonly PendingPhoto[]
  /** the model in use can look at pictures */
  readonly photosAllowed?: boolean
  readonly onAddPhoto?: () => void
  readonly onRemovePhoto?: (id: string) => void
  /** the last picked file was not a readable picture */
  readonly photoError?: boolean
  /** text put back into the composer (a message not sent); a new nonce applies it again */
  readonly restoreDraft?: { readonly text: string; readonly nonce: number } | null
  /** what the next message is about: the text that was selected when the panel was opened */
  readonly scopeText?: string | null
  readonly onClearScope?: () => void
  /** Opens the report sheet for one finished AI answer. */
  readonly onReportAnswer?: (answer: string) => void
}

function resetTimeText(lang: Lang, at: number): string | null {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return null
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  try {
    return new Intl.DateTimeFormat(
      htmlLang(lang),
      sameDay
        ? { hour: '2-digit', minute: '2-digit' }
        : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
    ).format(date)
  } catch {
    return date.toISOString()
  }
}

function Notice({
  testId,
  title,
  text,
  children,
}: {
  readonly testId: string
  readonly title: string
  readonly text: string
  readonly children?: ReactNode
}) {
  return (
    <div className="mobile-inline-alert" role="alert" data-testid={testId}>
      <strong>{title}</strong>
      <p className="mobile-alert-text">{text}</p>
      {children}
    </div>
  )
}

export function AiSheetPanel({
  aiEnabled,
  aiSettings,
  chatgptStatus,
  messages,
  turns = [],
  links,
  onFollowLink,
  streaming,
  canMutate,
  readOnlyKind = false,
  canPolish = false,
  spreadsheet = false,
  start,
  autoSwitchedNotice,
  recoveryNotice,
  noticeResetsAt,
  noticeFreeCode,
  noticeStop,
  onContinueRun,
  onSend,
  onStop,
  onOpenSettings,
  onAcknowledgeSubscriptionNotice,
  onChatgptReconsent,
  onChatgptReconnect,
  onRetryLast,
  onAnswerAgain,
  questionCard,
  onQuestionSubmit,
  onQuestionSkip,
  currentModel = null,
  modelGroups = [],
  modelSheetOpen = false,
  onOpenModelSheet,
  onCloseModelSheet,
  onChooseModel,
  changeCards = [],
  queue = null,
  photos = [],
  photosAllowed = false,
  onAddPhoto,
  onRemovePhoto,
  photoError = false,
  restoreDraft = null,
  scopeText = null,
  onClearScope,
  onReportAnswer,
}: AiSheetPanelProps) {
  const { t, lang } = useMobileLocale()
  const [draft, setDraft] = useState('')

  const restoreNonce = restoreDraft?.nonce
  useEffect(() => {
    if (restoreDraft) setDraft(restoreDraft.text)
    // applied once per nonce
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreNonce])

  const [photoReason, setPhotoReason] = useState(false)

  // Grows with what is written, up to the height the style sheet allows. Past one line the
  // buttons move under the text, and stay there until it is empty: going back and forth at
  // the edge of a line would move the text under the person's finger.
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const [tall, setTall] = useState(false)
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    const oneLine = parseFloat(getComputedStyle(input).lineHeight) || Infinity
    setTall((was) => draft !== '' && (was || input.scrollHeight > oneLine * 1.5))
    input.style.height = `${input.scrollHeight}px`
  }, [draft, tall])

  // The message list follows what arrives while the person is where it arrives; scrolled up
  // to read, it stays where it is. An answer longer than the list is followed only until its
  // question reaches the top: it is read from its beginning, not from its end.
  const listRef = useRef<HTMLDivElement | null>(null)
  const followRef = useRef(true)
  const askingRef = useRef(false)
  askingRef.current = questionCard?.status === 'open' || (recoveryNotice !== null && !streaming)
  const followTarget = (list: HTMLElement): number => {
    const end = list.scrollHeight - list.clientHeight
    const asked = list.querySelectorAll<HTMLElement>('.mobile-ai-user')
    const question = asked[asked.length - 1]
    // what waits for the person is at the very end
    if (!question || askingRef.current) return end
    const top =
      question.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    return Math.max(0, Math.min(end, top))
  }
  const last = messages[messages.length - 1]
  const lastTurn = turns[turns.length - 1]
  const contentKey = [
    messages.length,
    last && last.role !== 'tool' ? last.text.length : 0,
    lastTurn ? `${lastTurn.liveText.length},${lastTurn.steps.length}` : '',
    changeCards.map((card) => `${card.id}${card.state}`).join(),
    questionCard?.id ?? '',
    recoveryNotice ?? '',
    // the notice and its button count as waiting for the person only once the run is over
    streaming,
    onContinueRun !== undefined,
  ].join('|')
  useLayoutEffect(() => {
    const list = listRef.current
    // without a conversation there is nothing to follow: the connect prompt starts at its top
    if (!list || !followRef.current || messages.length === 0) return
    list.scrollTop = Math.max(list.scrollTop, followTarget(list))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey])
  const onListScroll = () => {
    const list = listRef.current
    if (!list) return
    followRef.current = followTarget(list) - list.scrollTop <= FOLLOW_SLACK_PX
  }

  const gate = evaluateMobileAiSendGate(aiSettings, chatgptStatus)

  // Solar Free's offer while nothing is connected: what was typed waits for the start
  const [startOpen, setStartOpen] = useState(false)
  const [sendOnceOn, setSendOnceOn] = useState(false)
  const solarOffer = aiEnabled && gate.kind === 'connect' && mobileFreeSolarBridge() !== undefined
  const closeStart = useCallback(() => setStartOpen(false), [])
  const solarStarted = useCallback(() => {
    setStartOpen(false)
    setSendOnceOn(true)
  }, [])
  useEffect(() => {
    if (!sendOnceOn || gate.kind !== 'run') return
    setSendOnceOn(false)
    const text = draft.trim()
    if (!text || streaming) return
    setDraft('')
    followRef.current = true
    onSend(text)
  }, [sendOnceOn, gate.kind, draft, streaming, onSend])

  if (!aiEnabled) {
    return (
      <div className="mobile-ai-panel" data-testid="mobile-ai-off">
        <div className="mobile-ai-empty">
          <span className="mobile-ai-empty-mark">
            <AiMark size={iconPx('m')} />
          </span>
          <p className="mobile-muted">{t('aiOffNotice')}</p>
        </div>
      </div>
    )
  }

  const effectiveRecovery: ChatGptRecoveryNoticeKind =
    recoveryNotice ??
    (chatgptStatus?.sharing === false || chatgptStatus?.loginFailure?.reason === 'no-plan'
      ? 'sharing-declined'
      : chatgptStatus?.state === 'error'
        ? 'connection-error'
        : null)
  const stopNotice = noticeStop ? runStopNotice(noticeStop, lang) : null
  const stopLabels = AI_RUN_STOP_LABELS[lang] ?? AI_RUN_STOP_LABELS.en
  /** The way on from a run that broke off: the rest of it when it had changed the document. */
  const runAgainButton = (label: string) =>
    onContinueRun ? (
      <Button
        variant="secondary"
        data-testid="ai-notice-continue"
        disabled={streaming}
        onClick={onContinueRun}
      >
        {stopLabels.continueAction}
      </Button>
    ) : (
      onRetryLast && (
        <Button
          variant="secondary"
          data-testid="ai-notice-resend"
          disabled={streaming}
          onClick={onRetryLast}
        >
          {label}
        </Button>
      )
    )
  const keyRoute = currentModel !== null && currentModel.provider !== 'chatgpt'
  const photoBlocked = photos.length > 0 && !photosAllowed

  /** The one send path of the composer, the quick requests and [resend]: the gate first. */
  const sendText = (text: string, label?: string): boolean => {
    const trimmed = text.trim()
    if (!trimmed) return false
    if (gate.kind === 'connect') {
      if (solarOffer) setStartOpen(true)
      return false
    }
    if (gate.kind === 'notice') {
      onAcknowledgeSubscriptionNotice()
      return false
    }
    if (photoBlocked) return false
    // the person's own message always brings the list to its end
    followRef.current = true
    onSend(trimmed, label)
    return true
  }

  const submitDraft = () => {
    if (sendText(draft)) setDraft('')
  }
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    submitDraft()
  }

  const resetsText =
    (effectiveRecovery === 'free-limit' || effectiveRecovery === 'free-ai') &&
    typeof noticeResetsAt === 'number'
      ? resetTimeText(lang, noticeResetsAt)
      : null

  const cardsAfter = (index: number) =>
    changeCards.filter((card) =>
      index === messages.length - 1
        ? card.afterIndex >= index || card.afterIndex < 0
        : card.afterIndex === index,
    )
  const renderCard = (card: AiPanelChangeCard) => (
    <div
      key={`card-${card.id}`}
      className="mobile-ai-change"
      data-testid="ai-changes-card"
      data-state={card.state}
    >
      <AiChangesCard
        lang={lang}
        state={card.state}
        lines={card.lines}
        onShowLine={card.onShowLine}
        canRevert={!streaming && !card.undoBusy}
        onRevert={card.state === 'applied' ? card.onUndo : undefined}
      />
      {card.summary && (
        <p className="mobile-ai-change-summary" dir="auto">
          {card.summary}
        </p>
      )}
    </div>
  )

  const showQuick = gate.kind !== 'connect' && !streaming && !draft.trim()
  const quickRequests = start
    ? start.requests
    : spreadsheet
      ? SHEET_REQUESTS
      : canPolish
        ? EDIT_REQUESTS
        : TEXT_REQUESTS
  const placeholder = t(readOnlyKind || !canMutate ? 'aiPlaceholderAsk' : 'aiPlaceholder')

  // what the AI can do with this document: said before the first message, not over every answer
  const limits = (
    <>
      {readOnlyKind ? (
        <div className="mobile-inline-info" role="status" data-testid="ai-readonly-kind-notice">
          {t('aiReadOnlyKindNotice')}
        </div>
      ) : (
        !canMutate && (
          <div className="mobile-inline-info" role="status">
            {t('aiReadOnlyHint')}
          </div>
        )
      )}
      {start && (
        <div className="mobile-inline-info" role="status" data-testid="ai-start-lines">
          {start
            .lines()
            .map((line) => t(line))
            .join(' ')}
        </div>
      )}
    </>
  )
  // about the last message, so they come after it
  const notices = (
    <>
      {autoSwitchedNotice && (
        <div className="mobile-inline-info" role="status" data-testid="ai-auto-edit-notice">
          {t('aiSwitchedToEditNotice')}
        </div>
      )}

      {effectiveRecovery === 'usage-limit' && (
        <Notice
          testId="ai-recovery-usage-limit"
          title={t('aiUsageLimitTitle')}
          text={t('aiUsageLimitDesc')}
        >
          <a
            href={SUBSCRIPTION_CHATGPT_USAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-link-btn"
          >
            {t('aiManageUsage')}
          </a>
        </Notice>
      )}

      {effectiveRecovery === 'sharing-declined' && (
        <Notice
          testId="ai-recovery-sharing"
          title={t('aiSharingDeclinedTitle')}
          text={t('aiSharingDeclinedDesc')}
        >
          <Button variant="primary" onClick={onChatgptReconsent}>
            {t('aiEnableSharing')}
          </Button>
        </Notice>
      )}

      {effectiveRecovery === 'reauth' && (
        <Notice testId="ai-recovery-reauth" title={t('aiReauthTitle')} text={t('aiReauthDesc')}>
          <Button variant="primary" onClick={onChatgptReconnect}>
            {t('aiReconnect')}
          </Button>
        </Notice>
      )}

      {effectiveRecovery === 'connection-error' && (
        <Notice
          testId="ai-recovery-error"
          title={keyRoute ? t('aiKeyConnectionErrorTitle') : t('aiConnectionErrorTitle')}
          text={onContinueRun ? stopLabels.keptChanges : t('aiConnectionErrorDesc')}
        >
          {runAgainButton(t('aiRetry'))}
        </Notice>
      )}

      {effectiveRecovery === 'free-limit' && (
        <Notice
          testId="ai-recovery-free-limit"
          title={t('aiFreeLimitTitle')}
          text={t('aiFreeLimitDesc')}
        >
          {resetsText && (
            <p className="mobile-alert-text" data-testid="ai-free-limit-resets">
              {t('aiFreeLimitResets', { time: resetsText })}
            </p>
          )}
        </Notice>
      )}

      {effectiveRecovery === 'free-ai' && (
        <Notice
          testId="ai-recovery-free-ai"
          title={FREE_SOLAR_NAME}
          text={freeSolarStopText(lang, noticeFreeCode, resetsText ?? undefined)}
        >
          {noticeFreeCode !== 'off_topic' && (
            <Button variant="secondary" data-testid="ai-notice-free-other" onClick={onOpenSettings}>
              {aiSubscriptionText(lang, 'freeSolarOtherAi')}
            </Button>
          )}
        </Notice>
      )}

      {effectiveRecovery === 'free-tier-model' && (
        <Notice
          testId="ai-recovery-free-tier-model"
          title={t('aiFreeTierModelTitle')}
          text={t('aiFreeTierModelDesc')}
        >
          {onOpenModelSheet && (
            <Button
              variant="secondary"
              data-testid="ai-notice-pick-model"
              disabled={streaming}
              onClick={onOpenModelSheet}
            >
              {t('aiModelPickTitle')}
            </Button>
          )}
        </Notice>
      )}

      {effectiveRecovery === 'credits' && (
        <Notice
          testId="ai-recovery-credits"
          title={t('aiCreditsTitle')}
          text={t('aiCreditsDesc')}
        />
      )}

      {effectiveRecovery === 'overloaded' && (
        <Notice
          testId="ai-recovery-overloaded"
          title={t('aiOverloadedTitle')}
          text={onContinueRun ? stopLabels.keptChanges : t('aiOverloadedDesc')}
        >
          {runAgainButton(t('aiResend'))}
        </Notice>
      )}

      {effectiveRecovery === 'run-stopped' && stopNotice && (
        <Notice
          testId="ai-recovery-run-stopped"
          title={stopNotice.reason}
          text={[stopNotice.cause, stopNotice.next].filter(Boolean).join(' ')}
        >
          {runAgainButton(t('aiResend'))}
        </Notice>
      )}

      {effectiveRecovery === 'auth' && (
        <Notice testId="ai-recovery-auth" title={t('aiAuthTitle')} text={t('aiAuthDesc')}>
          <Button variant="primary" data-testid="ai-notice-open-settings" onClick={onOpenSettings}>
            {t('aiOpenSettings')}
          </Button>
        </Notice>
      )}

      {effectiveRecovery === 'blocked-hidden' && (
        <Notice
          testId="ai-blocked-hidden"
          title={t('aiBlockedHiddenTitle')}
          text={t('aiBlockedHiddenDesc')}
        >
          <Button
            variant="secondary"
            data-testid="ai-blocked-resend"
            disabled={streaming || !draft.trim()}
            onClick={() => {
              if (sendText(draft)) setDraft('')
            }}
          >
            {t('aiResend')}
          </Button>
        </Notice>
      )}

      {gate.kind === 'notice' && (
        <div className="mobile-card" data-testid="ai-subscription-notice">
          <p className="mobile-muted">{t('settingsChatgptConnectedPlan')}</p>
          <Button variant="primary" onClick={onAcknowledgeSubscriptionNotice}>
            {t('settingsChatgptContinue')}
          </Button>
        </div>
      )}
    </>
  )

  // after an answer they follow it, so the answer keeps the room
  const quick = showQuick && (
    <div className="mobile-ai-quick" data-testid="ai-quick-chips">
      {quickRequests.map(([id, label, prompt]) => (
        <Button
          key={id}
          variant="secondary"
          data-testid={`ai-quick-${id}`}
          onClick={() => sendText(t(prompt), t(label))}
        >
          {t(label)}
        </Button>
      ))}
    </div>
  )

  return (
    <div className="mobile-ai-panel" data-testid="mobile-ai-panel">
      <div
        className="mobile-ai-messages"
        data-testid="ai-message-list"
        ref={listRef}
        onScroll={onListScroll}
      >
        {gate.kind === 'connect' && (
          <EmptyState
            plain
            testId="ai-connect-prompt"
            icon={<AiMark size={iconPx('xl')} />}
            title={t('aiNotConnectedTitle')}
            {...(solarOffer
              ? {
                  body: (
                    <span className="m-free-solar-offer" data-testid="free-solar-offer">
                      <span>{aiSubscriptionText(lang, 'freeSolarOfferBody')}</span>
                      <span className="m-free-solar-by">
                        {aiSubscriptionText(lang, 'freeSolarProvidedBy')}
                      </span>
                    </span>
                  ),
                  action: (
                    <Button
                      variant="primary"
                      wide
                      onClick={() => setStartOpen(true)}
                      data-testid="free-solar-offer-start"
                    >
                      {aiSubscriptionText(lang, 'freeSolarStartTitle')}
                    </Button>
                  ),
                  secondaryAction: (
                    <Button
                      variant="ghost"
                      wide
                      onClick={onOpenSettings}
                      data-testid="ai-connect-settings"
                    >
                      {t('aiOpenSettings')}
                    </Button>
                  ),
                }
              : {
                  action: (
                    <Button
                      variant="primary"
                      onClick={onOpenSettings}
                      data-testid="ai-connect-settings"
                    >
                      {t('aiOpenSettings')}
                    </Button>
                  ),
                })}
          />
        )}
        {messages.length === 0 ? (
          <>
            {limits}
            {gate.kind !== 'connect' && (
              <div className="mobile-ai-empty">
                <span className="mobile-ai-empty-mark">
                  <AiMark size={iconPx('m')} />
                </span>
                <p className="mobile-muted">{t('aiEmptyHint')}</p>
              </div>
            )}
            {changeCards.map(renderCard)}
            {notices}
          </>
        ) : (
          messages.map((msg, idx) => {
            const turn = turns.find((item) => item.messageIndex === idx)
            const isLast = idx === messages.length - 1
            return (
              <Fragment key={`${msg.role}-${idx}`}>
                {msg.role === 'user' && (
                  <div className="mobile-ai-bubble mobile-ai-user" dir="auto">
                    {turn?.scope && (
                      <span className="mobile-ai-scope-sent" dir="auto">
                        {turn.scope}
                      </span>
                    )}
                    {turn?.label ?? msg.text}
                  </div>
                )}
                {turn && <AiTurnSteps turn={turn} waiting={questionCard?.status === 'open'} />}
                {turn?.running && turn.liveText && (
                  <AiReplyText text={turn.liveText} links={links} onFollow={onFollowLink} />
                )}
                {msg.role === 'assistant' && msg.text.trim() !== '' && (
                  <>
                    <AiReplyText text={msg.text} links={links} onFollow={onFollowLink} />
                    <AiReplyActions
                      text={msg.text}
                      onRetry={isLast && !streaming ? onAnswerAgain : undefined}
                      onReport={onReportAnswer}
                    />
                  </>
                )}
                {cardsAfter(idx).map(renderCard)}
              </Fragment>
            )
          })
        )}
        {questionCard && (
          <AiQuestionCard
            key={questionCard.id}
            lang={lang}
            view={questionCard.view}
            status={questionCard.status}
            answer={questionCard.answer}
            onSubmit={onQuestionSubmit}
            onSkip={onQuestionSkip}
          />
        )}
        {messages.length > 0 && notices}
        {messages.length > 0 && quick}
      </div>

      {queue && (
        <QueueStrip
          items={queue.items}
          paused={queue.paused}
          onResume={queue.onResume}
          onClear={queue.onClear}
          onUpdate={queue.onUpdate}
          onMove={queue.onMove}
          onRemove={queue.onRemove}
        />
      )}

      {photos.length > 0 && (
        <ul className="mobile-ai-photos" data-testid="ai-photo-chips">
          {photos.map((photo) => (
            <li key={photo.id} className="mobile-ai-photo" data-testid="ai-photo-chip">
              <img
                className="mobile-ai-photo-thumb"
                src={`data:${photo.mime};base64,${photo.base64}`}
                alt={photo.name}
                draggable={false}
              />
              {onRemovePhoto && (
                <button
                  type="button"
                  className="mobile-ai-photo-remove"
                  aria-label={t('aiPhotoRemove')}
                  title={t('aiPhotoRemove')}
                  onClick={() => onRemovePhoto(photo.id)}
                >
                  <IconClose size={iconPx('s')} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {photoError && (
        <div className="mobile-inline-alert" role="alert" data-testid="ai-photo-error">
          {t('aiPhotoUnreadable')}
        </div>
      )}

      {/* said when the button is pressed, and while a picked photo cannot go to this model */}
      {gate.kind !== 'connect' && !photosAllowed && (photoReason || photos.length > 0) && (
        <p className="mobile-ai-photo-reason" role="status" data-testid="ai-photo-no-vision">
          {t('aiPhotoNoVision')}
        </p>
      )}

      {messages.length === 0 && quick}

      {scopeText && (
        <div className="mobile-ai-scope" data-testid="ai-scope">
          <div className="mobile-ai-scope-text">
            <strong>{t('aiScopeTitle')}</strong>
            <span dir="auto">{scopeText}</span>
          </div>
          <IconButton
            label={t('aiScopeRemove')}
            icon={<IconClose size={iconPx('m')} />}
            onClick={onClearScope}
            data-testid="ai-scope-remove"
          />
        </div>
      )}

      <form className="mobile-ai-composer" data-tall={tall || undefined} onSubmit={handleSubmit}>
        {onAddPhoto && (
          <button
            type="button"
            className="mobile-ai-photo-btn"
            data-testid="ai-photo-btn"
            onClick={photosAllowed ? onAddPhoto : () => setPhotoReason(true)}
            disabled={gate.kind === 'connect'}
            aria-disabled={!photosAllowed || undefined}
            aria-label={t('aiPhotoAttach')}
            title={photosAllowed ? t('aiPhotoAttach') : t('aiPhotoNoVision')}
          >
            <IconAiPhoto size={iconPx('m')} />
          </button>
        )}
        <textarea
          ref={inputRef}
          rows={1}
          className="mobile-ai-composer-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          // a phone's Enter starts a new line; a keyboard's Ctrl+Enter sends
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
            e.preventDefault()
            submitDraft()
          }}
          placeholder={placeholder}
          disabled={gate.kind === 'connect' && !solarOffer}
          aria-label={placeholder}
        />
        <div className="mobile-ai-composer-send">
          {streaming && (
            <button
              type="button"
              className="mobile-ai-send-btn mobile-btn-secondary"
              onClick={onStop}
              aria-label={t('aiStop')}
              title={t('aiStop')}
              data-testid="ai-stop-btn"
            >
              <IconStop size={iconPx('s')} />
            </button>
          )}
          {(!streaming || draft.trim()) && (
            <button
              type="submit"
              className="mobile-ai-send-btn mobile-btn-primary"
              disabled={!draft.trim() || (gate.kind === 'connect' && !solarOffer) || photoBlocked}
              aria-label={t('aiSend')}
              title={t('aiSend')}
            >
              <IconSend size={iconPx('m')} />
            </button>
          )}
        </div>
      </form>

      <FreeSolarStartSheet
        open={startOpen}
        button={aiSubscriptionText(lang, 'freeSolarStartTitle')}
        onClose={closeStart}
        onStarted={solarStarted}
      />

      {onChooseModel && onCloseModelSheet && (
        <ModelPickerSheet
          open={modelSheetOpen && !streaming}
          groups={modelGroups}
          current={currentModel}
          onChoose={onChooseModel}
          onClose={onCloseModelSheet}
        />
      )}
    </div>
  )
}
