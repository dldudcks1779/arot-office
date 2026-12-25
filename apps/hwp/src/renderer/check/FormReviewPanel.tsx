import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react'
import { IconChevronRight } from '@genoffice/ui/icons'
import type {
  AgentFormChange,
  AgentFormIssue,
  AgentFormReview,
  AgentFormReviewLocation,
  AgentFormReviewMerge,
  AgentFormTarget,
} from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../ai/agent-bridge'
import { useI18n, type StringKey, type TFunc } from '../i18n/locale'
import type { FormReviewSession } from './form-review-session'

const labels = {
  required: 'formReviewRequired',
  emptyField: 'formReviewEmptyField',
  placeholder: 'formReviewPlaceholder',
  forbidden: 'formReviewForbidden',
  clipped: 'formReviewClipped',
  possibleBlank: 'formReviewPossibleBlank',
  personal: 'formReviewPersonal',
  priority: 'formReviewPriority',
  candidate: 'formReviewCandidate',
  new: 'formReviewNew',
  existing: 'formReviewExisting',
  unknown: 'formReviewUnknown',
  body: 'formReviewBody',
  tables: 'formReviewTables',
  fields: 'formReviewFields',
  layout: 'formReviewLayout',
  structure: 'formReviewStructure',
  metadata: 'formReviewMetadata',
  checked: 'formReviewChecked',
  partial: 'formReviewPartial',
  unavailable: 'formReviewUnavailable',
  excluded: 'formReviewExcluded',
  unsupported: 'formReviewUnsupported',
  readError: 'formReviewReadError',
  limit: 'formReviewLimit',
  ambiguous: 'formReviewAmbiguous',
  noBaseline: 'formReviewNoBaseline',
  tableAdded: 'formReviewTableAdded',
  tableRemoved: 'formReviewTableRemoved',
  dimensions: 'formReviewDimensions',
  merges: 'formReviewMerges',
  editor: 'formReviewApplyFailed',
  protected: 'formReviewBlocked',
  locked: 'formReviewMemoLocked',
  empty: 'formReviewMissingValue',
  format: 'formReviewInvalid',
} as const satisfies Record<string, StringKey>

const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ')
const current = (r: AgentFormReview) => r.state === 'ready' || r.state === 'partial'
const firstCount = (r: AgentFormReview) =>
  r.issues.filter((item) => item.group === 'priority').length

function summary(r: AgentFormReview, t: TFunc) {
  const { before, after } = r.pages
  const count = firstCount(r)
  const message =
    r.state === 'checking'
      ? t('formReviewChecking')
      : r.state === 'failed'
        ? t('formReviewFailed')
        : r.state === 'stale'
          ? t('formReviewStale')
          : r.state === 'partial'
            ? t('formReviewPartialCount', { count: String(count) })
            : count
              ? t('formReviewCount', { count: String(count) })
              : t('formReviewEmpty')
  return join(
    message,
    current(r) &&
      after !== null &&
      (before !== null && before !== after
        ? t('formReviewPageChange', { before: String(before), after: String(after) })
        : t('formReviewPages', { count: String(after) })),
    r.interrupted && t('formReviewInterrupted'),
    r.mixedEdits && t('formReviewMixedEdits'),
  )
}

export function FormReviewSummary({
  session,
  roundId,
  onOpen,
}: {
  session: FormReviewSession
  roundId: string
  onOpen: () => void
}) {
  const { review } = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const { t } = useI18n()
  if (!review || review.roundId !== roundId) return null
  return (
    <button
      type="button"
      className="form-review-summary"
      onClick={onOpen}
      title={t('formReviewOpen')}
    >
      <span aria-live="polite">{summary(review, t)}</span>
      <IconChevronRight size={16} />
    </button>
  )
}

function address(at: AgentFormTarget, t: TFunc) {
  return join(
    at.page !== null && t('formReviewPage', { page: String(at.page) }),
    at.table !== null && t('formReviewTable', { table: String(at.table) }),
    at.row !== null &&
      at.col !== null &&
      t('formReviewCell', { row: String(at.row), col: String(at.col) }),
    at.field !== null && t('formReviewField', { field: String(at.field) }),
    at.kind === 'text' &&
      at.place !== null &&
      t('formReviewParagraph', { paragraph: String(at.place.para + 1) }),
  )
}
function issueName(item: AgentFormIssue, t: TFunc) {
  return join(item.label, address(item.target, t)) || t('formReviewNoLocation')
}
function changeName(change: AgentFormChange, t: TFunc) {
  const { before, after, kind, target } = change
  if (kind === 'tableCount')
    return t('formReviewTableCount', { before: String(before), after: String(after) })
  const ranges = (items: AgentFormReviewMerge[]) =>
    items
      .map(
        (m) =>
          t('formReviewCell', { row: String(m.row), col: String(m.col) }) +
          ' (' +
          m.rowSpan +
          '×' +
          m.colSpan +
          ')',
      )
      .join(', ') || '—'
  const size = (s: { rows: number; cols: number } | null) => (s ? s.rows + '×' + s.cols : '—')
  const diff =
    kind === 'merges' ? ranges(before) + ' → ' + ranges(after) : size(before) + ' → ' + size(after)
  return join(t(labels[kind]), target && address(target, t), diff)
}
function refOf({ documentId, revision, roundId, scanId }: AgentFormReview) {
  return { documentId, revision, roundId, scanId }
}

interface Props {
  session: FormReviewSession
  bridge: AgentBridge
  focusRequest: number
  closeRef: Ref<() => void>
  onClose: () => void
}

export function FormReviewPanel({ session, bridge, focusRequest, closeRef, onClose }: Props) {
  const { t } = useI18n()
  const { review, running } = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const [draft, setDraft] = useState<{
    origin: AgentFormReview
    issue: AgentFormIssue
    value: string
  } | null>(null)
  const [discard, setDiscard] = useState<(() => void) | null>(null)
  const [message, setMessage] = useState<StringKey | null>(null)
  const [applying, setApplying] = useState(false)
  const writing = useRef(false)
  const panel = useRef<HTMLElement>(null)
  const edit = useRef<HTMLTextAreaElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const sameRound =
    draft &&
    review &&
    draft.origin.documentId === review.documentId &&
    draft.origin.roundId === review.roundId
  const disabled = applying || running || review?.state === 'checking'

  useEffect(() => {
    if (focusRequest) {
      panel.current?.focus()
      panel.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [focusRequest])
  useEffect(() => {
    setDraft(null)
    setDiscard(null)
    setMessage(null)
  }, [review?.documentId, review?.roundId])
  useEffect(() => {
    if (!discard) edit.current?.focus()
  }, [draft?.issue, discard])
  function afterDiscard(next: () => void) {
    if (writing.current) return
    const proceed = () => {
      setDiscard(null)
      setDraft(null)
      setMessage(null)
      next()
    }
    if (draft?.value) setDiscard(() => proceed)
    else proceed()
  }
  useImperativeHandle(closeRef, () => () => afterDiscard(onClose))
  const cancel = () => {
    setMessage(null)
    setDraft(null)
    if (returnFocus.current?.isConnected) returnFocus.current.focus()
    else panel.current?.focus()
  }
  function active(r: AgentFormReview) {
    const now = session.getSnapshot()
    return now.review === r && !now.running && current(r)
  }

  async function reveal(r: AgentFormReview, where: AgentFormReviewLocation) {
    if (writing.current || !active(r)) return
    setMessage(null)
    await session.checkRevision()
    if (!active(r)) return
    const result = await bridge.revealFormReview(where).catch(() => null)
    if (!active(r)) return
    if (result?.status === 'stale') session.invalidate()
    else if (result?.status !== 'shown') setMessage('formReviewNoLocation')
  }
  async function apply() {
    if (!draft || writing.current || !active(draft.origin)) return
    const { origin, issue, value } = draft
    if (!value.trim() || (issue.target.kind === 'field' && /[\r\n]/.test(value))) {
      setMessage(value.trim() ? 'formReviewSingleLine' : 'formReviewMissingValue')
      edit.current?.focus()
      return
    }
    writing.current = true
    setApplying(true)
    setMessage(null)
    try {
      await session.checkRevision()
      if (!active(origin)) return
      const result = await bridge
        .applyFormRepair({ ...refOf(origin), issueId: issue.id, value })
        .catch(() => null)
      // A successful write itself invalidates the old revision. A new scan
      // or another document, however, must not receive this response.
      const live = session.getSnapshot().review
      if (live?.scanId !== origin.scanId || live.documentId !== origin.documentId) return
      if (result?.status !== 'applied') {
        if (result?.status === 'stale') session.invalidate()
        else setMessage(result ? labels[result.reason] : 'formReviewApplyFailed')
        return
      }
      setDraft(null)
      session.invalidate()
      await session.scan('repair', { documentId: origin.documentId, revision: result.revision })
      const updated = session.getSnapshot().review
      if (
        updated?.documentId === origin.documentId &&
        updated.roundId === origin.roundId &&
        updated.source === 'repair'
      ) {
        setMessage(updated.state === 'failed' ? 'formReviewRecheckFailed' : 'formReviewApplied')
        panel.current?.focus()
      }
    } finally {
      writing.current = false
      setApplying(false)
    }
  }
  const location = (
    r: AgentFormReview,
    at: AgentFormTarget | null,
    where: AgentFormReviewLocation,
    name: string,
  ) =>
    at && (at.place || at.page !== null) ? (
      <button
        className="form-review-location"
        type="button"
        disabled={disabled}
        aria-label={t('formReviewGoTo') + ' · ' + name}
        onClick={() => void reveal(r, where)}
      >
        <bdi>{name}</bdi>
        <IconChevronRight size={16} />
      </button>
    ) : (
      <bdi>{name}</bdi>
    )

  return (
    <section className="form-review" aria-label={t('formReviewTitle')} tabIndex={-1} ref={panel}>
      <div className="form-review-head">
        {review && <strong>{t('formReviewTitle')}</strong>}
        <button
          type="button"
          className="doc-check-fix"
          disabled={disabled}
          onClick={() => afterDiscard(() => void session.scan('manual'))}
        >
          {t(review ? 'formReviewRecheck' : 'formReviewTitle')}
        </button>
      </div>
      <div role="status">
        {review && <p>{summary(review, t)}</p>}
        {review && current(review) && review.comparison !== 'complete' && (
          <p>
            {t(
              review.comparison === 'none' ? 'formReviewNoBaseline' : 'formReviewPartialComparison',
            )}
          </p>
        )}
        {running ? <p>{t('formReviewBusy')}</p> : message && <p>{t(message)}</p>}
      </div>
      {draft && sameRound && (
        <div className="form-review-editor">
          {discard ? (
            <div role="alert">
              <p>{t('formReviewConfirmDiscard')}</p>
              <div className="doc-check-row">
                <button
                  type="button"
                  className="doc-check-fix"
                  autoFocus
                  onClick={() => setDiscard(null)}
                >
                  {t('formReviewKeep')}
                </button>
                <button type="button" className="doc-check-fix" onClick={discard}>
                  {t('formReviewDiscard')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <label>
                <bdi>{issueName(draft.issue, t)}</bdi>
                <textarea
                  ref={edit}
                  dir="auto"
                  spellCheck={false}
                  autoComplete="off"
                  rows={2}
                  value={draft.value}
                  aria-label={t('formReviewValue')}
                  readOnly={disabled || !active(draft.origin)}
                  onChange={(e) => {
                    setMessage(null)
                    setDraft({ ...draft, value: e.currentTarget.value })
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      if (!writing.current) cancel()
                    }
                  }}
                />
              </label>
              <p>{t('formReviewLocal')}</p>
              <div className="doc-check-row">
                <button
                  type="button"
                  className="doc-check-fix"
                  disabled={applying}
                  onClick={cancel}
                >
                  {t('formReviewCancel')}
                </button>
                <button
                  type="button"
                  className="doc-check-fix form-review-apply"
                  disabled={disabled || !active(draft.origin)}
                  onClick={() => void apply()}
                >
                  {t('formReviewApply')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {review && current(review) && (
        <>
          {(['priority', 'candidate', 'personal'] as const).map((group) => {
            const issues = review.issues.filter((item) => item.group === group)
            if (!issues.length) return null
            return (
              <details key={review.scanId + group} data-group={group} open={group === 'priority'}>
                <summary>
                  {t(labels[group])} ({issues.length})
                </summary>
                <ul>
                  {issues.map((item) => (
                    <li key={item.id}>
                      {location(
                        review,
                        item.target,
                        { ...refOf(review), issueId: item.id },
                        issueName(item, t),
                      )}
                      <div className="form-review-actions">
                        <span>
                          {join(
                            ...item.reasons.map((reason) => t(labels[reason])),
                            item.clipOrigin && t(labels[item.clipOrigin]),
                          )}
                        </span>
                        {item.editable && group !== 'personal' && (
                          <button
                            className="doc-check-fix"
                            type="button"
                            disabled={disabled}
                            onClick={(e) => {
                              const button = e.currentTarget
                              if (draft?.origin === review && draft.issue === item) {
                                edit.current?.focus()
                                return
                              }
                              afterDiscard(() => {
                                returnFocus.current = button
                                setDraft({ origin: review, issue: item, value: '' })
                              })
                            }}
                          >
                            {t('formReviewEdit')}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )
          })}
          {!!review.changes.length && (
            <details data-group="changes">
              <summary>
                {t('formReviewChanges')} ({review.changes.length})
              </summary>
              <ul>
                {review.changes.map((change, i) => (
                  <li key={i}>
                    {location(
                      review,
                      change.target,
                      { ...refOf(review), changeIndex: i },
                      changeName(change, t),
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {review && review.coverage.length > 0 && (
        <details
          data-group="coverage"
          open={review.state === 'partial' || review.state === 'failed'}
        >
          <summary>{t('formReviewCoverage')}</summary>
          <ul>
            {review.coverage.map(({ area, status, reason }) => (
              <li key={area}>
                {join(t(labels[area]), t(labels[status]), reason && t(labels[reason]))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
