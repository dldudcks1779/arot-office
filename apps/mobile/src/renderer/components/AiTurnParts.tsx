// The parts of one AI turn in the panel: what the AI is doing, its reply, and what can be
// done with a finished reply.
import { useEffect, useMemo, useRef, useState } from 'react'
import { aiPanelText, aiStepRunningLabel, AiWorkSteps, Markdown } from '@genoffice/ui'
import { IconButton, iconPx, Spinner } from '../ds'
import { readableAiText } from '../ai/aiLinks'
import type { AiTurn } from '../ai/turns'
import type { EditorAiLinks } from '../editors/editorKind'
import { copyText } from '../editors/readers/shared/externalUrl'
import { useMobileLocale } from '../i18n'
import { IconAiCopy, IconAiRetry } from './icons/ai'
import { IconCheck } from './MobileIcons'
import './AiTurnParts.css'

/** Finished steps shown above the one under way; earlier ones are in the list after the run. */
const STEPS_SHOWN = 2
/** The wait is counted out loud from here on. */
const SHOW_SECONDS_FROM = 3

function useElapsedSeconds(): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return seconds
}

function LiveSteps({ turn, waiting }: { readonly turn: AiTurn; readonly waiting: boolean }) {
  const { lang } = useMobileLocale()
  const seconds = useElapsedSeconds()
  const shown = turn.steps.filter((step) => !step.hiddenFromSteps)
  const current = shown.find((step) => step.running)
  const done = shown.filter((step) => !step.running && !step.isError).slice(-STEPS_SHOWN)
  const label = current ? aiStepRunningLabel(lang, current.name) : aiPanelText(lang, 'workingSteps')
  return (
    <ul className="mobile-ai-steps" data-testid="ai-live-steps">
      {done.map((step, i) => (
        <li key={i} className="mobile-ai-step" dir="auto">
          <IconCheck size={iconPx('s')} />
          <span>{step.summary}</span>
        </li>
      ))}
      {/* while the reply is being written, the reply itself shows that it goes on */}
      {(current || !turn.liveText) && !waiting && (
        <li className="mobile-ai-step mobile-ai-step-now">
          <Spinner label={label} immediate size="s" />
          <span role="status">{label}</span>
          {seconds >= SHOW_SECONDS_FROM && (
            <span className="mobile-ai-step-time" aria-hidden="true">{`${seconds}s`}</span>
          )}
        </li>
      )}
    </ul>
  )
}

/** What the AI did for a message: live while it works, one line that opens afterwards. */
export function AiTurnSteps({
  turn,
  waiting,
}: {
  readonly turn: AiTurn
  /** a question card waits for the person: nothing is under way */
  readonly waiting: boolean
}) {
  const { lang } = useMobileLocale()
  if (turn.running) return <LiveSteps turn={turn} waiting={waiting} />
  return <AiWorkSteps lang={lang} steps={turn.steps} hasDetail={() => false} />
}

export function AiReplyText({
  text,
  links,
  onFollow,
}: {
  readonly text: string
  readonly links?: EditorAiLinks
  readonly onFollow?: (href: string) => void
}) {
  const scheme = links?.scheme
  const readable = useMemo(
    () => readableAiText(text, scheme === undefined ? undefined : { scheme }),
    [text, scheme],
  )
  const followRef = useRef(onFollow)
  followRef.current = onFollow
  const nav = useMemo(
    () =>
      scheme === undefined
        ? undefined
        : { scheme, onNavigate: (href: string) => followRef.current?.(href) },
    [scheme],
  )
  return (
    <div className="mobile-ai-bubble mobile-ai-assistant ai-md" dir="auto">
      <Markdown text={readable} {...(nav ? { nav } : {})} />
    </div>
  )
}

const COPIED_MS = 1600

/** The row under a finished reply. */
export function AiReplyActions({
  text,
  onRetry,
  onReport,
}: {
  readonly text: string
  readonly onRetry?: () => void
  readonly onReport?: (text: string) => void
}) {
  const { t, lang } = useMobileLocale()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div className="mobile-ai-reply-actions">
      <IconButton
        label={aiPanelText(lang, copied ? 'copiedReply' : 'copyReply')}
        icon={copied ? <IconCheck size={iconPx('m')} /> : <IconAiCopy size={iconPx('m')} />}
        data-testid="ai-reply-copy"
        onClick={() => {
          void copyText(readableAiText(text)).then((ok) => {
            if (ok) setCopied(true)
          })
        }}
      />
      {onRetry && (
        <IconButton
          label={aiPanelText(lang, 'regenerateReply')}
          icon={<IconAiRetry size={iconPx('m')} />}
          data-testid="ai-reply-retry"
          onClick={onRetry}
        />
      )}
      {onReport && (
        <button
          type="button"
          className="ai-report-open"
          onClick={() => onReport(text)}
          data-testid="ai-report-open"
        >
          {t('aiReportOpen')}
        </button>
      )}
    </div>
  )
}
