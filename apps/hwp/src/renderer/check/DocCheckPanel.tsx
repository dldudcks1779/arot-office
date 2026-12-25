import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { IconClose } from '@genoffice/ui/icons'
import {
  ADMINISTRATION_RULES,
  RULE_SETS,
  audit,
  getRuleSet,
  type AuditResult,
  type BuiltinRuleSetId,
  type Finding,
  type Place,
  type RuleId,
} from '@genoffice/doc-rules'
import type {
  AgentDocumentProfile,
  AgentPageFitProfile,
} from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../ai/agent-bridge'
import { FormReviewPanel } from './FormReviewPanel'
import { createFormReviewSession, type FormReviewSession } from './form-review-session'
import { useI18n } from '../i18n/locale'
import type { HwpFormat } from '../../shared/ipc'

/**
 * The checks that are off by default: they fire on most documents that were written
 * before the guideline, so they stay out of the way until someone asks for them.
 */
const EXTRA_RULES: Partial<Record<RuleId, boolean>> = {
  'font.outside-recommended': true,
  'numbering.mixed': true,
  'numbering.order': true,
  'blank.run': true,
  'readability.short-last-line': true,
  'readability.dense-line-spacing': true,
  'readability.narrow-cell-justify': true,
  'readability.long-centered': true,
  'official.closing-mark': true,
}

/** Places listed under one finding; the count says how many there really are. */
const MAX_SHOWN_PLACES = 6

/** The font the guideline names first: what a Korean-word-processor font is replaced with. */
const REPLACEMENT_FONT = '함초롬바탕'

/** How long to wait after the document changes before reading it again. */
const REREAD_DELAY_MS = 1200

interface Props {
  bridge: AgentBridge
  format: HwpFormat
  onClose: () => void
  /** Hands a request to the AI panel's input box; it is not sent. */
  onHandOff?: (request: string) => void
  /** Bumped when the document was changed outside this panel, by an AI run. */
  revision?: number
  formReview?: FormReviewSession
  focusRequest?: number
  closeRef?: RefObject<(() => void) | null>
}

/**
 * The format check of `@genoffice/doc-rules` over the open document. It reads the document
 * once through the editor's plugin and judges it here, with no model and no network: the
 * panel works with AI turned off. Form answers are user edits. The AI handoff
 * only receives the results of the document rules.
 */
export function DocCheckPanel({
  bridge,
  format,
  onClose,
  onHandOff,
  revision = 0,
  formReview,
  focusRequest = 0,
  closeRef,
}: Props) {
  const { t } = useI18n()
  const [profile, setProfile] = useState<AgentDocumentProfile | null>(null)
  const [ruleSetId, setRuleSetId] = useState<BuiltinRuleSetId>('administration-ko')
  const [fitProfile, setFitProfile] = useState<AgentPageFitProfile>('readable')
  const [fitStatus, setFitStatus] = useState<
    { kind: 'done'; applied: number; before: number; after: number } | { kind: 'none' } | null
  >(null)
  const session = useMemo(() => formReview ?? createFormReviewSession(bridge), [formReview, bridge])
  const localClose = useRef<(() => void) | null>(null)
  const guardClose = closeRef ?? localClose
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [extra, setExtra] = useState(false)
  const [fixing, setFixing] = useState<string | null>(null)
  const [handedOff, setHandedOff] = useState(false)

  const activeRuleSet = useMemo(() => getRuleSet(ruleSetId) ?? ADMINISTRATION_RULES, [ruleSetId])

  // the document is read once; switching rule sets or extra checks re-judges the same facts
  const result: AuditResult | null = useMemo(
    () =>
      profile
        ? audit({ ...profile, format }, activeRuleSet, extra ? { rules: EXTRA_RULES } : {})
        : null,
    [profile, format, activeRuleSet, extra],
  )

  const run = useCallback(async () => {
    setBusy(true)
    setFailed(false)
    try {
      setProfile(await bridge.documentProfile())
    } catch {
      setProfile(null)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }, [bridge])

  useEffect(() => {
    void run()
  }, [run])

  // an AI run changes the document: read it again once the run has stopped writing. Only
  // a change after the panel opened: the count it opens with was read on opening, and a
  // second read then would take the hand-off button away (busy) under the user's click
  const openedAtRevision = useRef(revision)
  useEffect(() => {
    if (revision === openedAtRevision.current) return
    const timer = setTimeout(() => void run(), REREAD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [revision, run])

  const goTo = useCallback(
    (place: Place) => {
      const path = place.anchor.path?.map((step) => ({
        controlIndex: step.controlIndex,
        cellIndex: step.cellIndex,
        cellParaIndex: step.cellParaIndex ?? 0,
      }))
      void bridge
        .reveal({
          sec: place.anchor.section ?? 0,
          para: place.anchor.para,
          ...(path && path.length > 0 ? { path } : {}),
          offset: 0,
          length: 0,
        })
        .catch(() => {})
    },
    [bridge],
  )

  const replaceFont = useCallback(
    async (from: string) => {
      setFixing(from)
      setFailed(false)
      try {
        await bridge.replaceFont(from, REPLACEMENT_FONT)
        await run()
      } catch {
        setFailed(true)
      } finally {
        setFixing(null)
      }
    },
    [bridge, run],
  )

  const runPageFit = useCallback(async () => {
    setFixing('pagefit')
    setFitStatus(null)
    setFailed(false)
    try {
      const res = await bridge.fitPages({ profile: fitProfile })
      const applied = res.applied.reduce((sum, item) => sum + item.count, 0)
      setFitStatus(
        applied > 0
          ? { kind: 'done', applied, before: res.pagesBefore, after: res.pagesAfter }
          : { kind: 'none' },
      )
      await run()
    } catch {
      setFailed(true)
    } finally {
      setFixing(null)
    }
  }, [bridge, fitProfile, run])

  const handOff = useCallback(() => {
    if (!result || !onHandOff) return
    onHandOff(requestFor(result))
    setHandedOff(true)
  }, [onHandOff, result])

  const severityLabel = (severity: Finding['severity']): string =>
    severity === 'violation'
      ? t('checkViolation')
      : severity === 'check'
        ? t('checkReview')
        : t('checkSuggestion')

  return (
    <section className="doc-check" aria-label={t('checkTitle')}>
      <header className="doc-check-head">
        <span className="doc-check-title">{t('checkTitle')}</span>
        <button
          type="button"
          className="doc-check-close"
          onClick={() => guardClose.current?.()}
          aria-label={t('dismiss')}
        >
          <IconClose size={14} />
        </button>
      </header>

      <div className="doc-check-body">
        <div className="doc-check-tools">
          <div className="doc-check-row">
            <label className="doc-check-label" htmlFor="doc-check-ruleset">
              {t('checkRuleSetLabel')}
            </label>
            <select
              id="doc-check-ruleset"
              className="doc-check-select"
              value={ruleSetId}
              onChange={(e) => setRuleSetId(e.target.value as BuiltinRuleSetId)}
            >
              {RULE_SETS.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.title}
                </option>
              ))}
            </select>
          </div>

          <div className="doc-check-row">
            <select
              aria-label={t('checkPageFitTitle')}
              className="doc-check-select"
              value={fitProfile}
              onChange={(e) => setFitProfile(e.target.value as AgentPageFitProfile)}
            >
              <option value="minimal">{t('checkPageFitMinimal')}</option>
              <option value="readable">{t('checkPageFitReadable')}</option>
              <option value="gongmun">{t('checkPageFitGongmun')}</option>
            </select>
            <button
              type="button"
              className="doc-check-fix"
              disabled={busy || fixing !== null}
              onClick={() => void runPageFit()}
            >
              {t('checkPageFitRun')}
            </button>
          </div>
          {fitStatus && (
            <p className="doc-check-note">
              {fitStatus.kind === 'done'
                ? t('checkPageFitDone', {
                    applied: String(fitStatus.applied),
                    before: String(fitStatus.before),
                    after: String(fitStatus.after),
                  })
                : t('checkPageFitNoChange')}
            </p>
          )}
          <FormReviewPanel
            session={session}
            bridge={bridge}
            focusRequest={focusRequest}
            closeRef={guardClose}
            onClose={onClose}
          />
        </div>

        {busy && <p className="doc-check-note">{t('checkRunning')}</p>}
        {!busy && failed && (
          <p className="doc-check-note doc-check-failed" role="alert">
            {t('checkFailed')}
          </p>
        )}
        {!busy && !failed && result && (
          <>
            <div className="doc-check-summary">
              {(['violation', 'check', 'suggestion'] as const).map((severity) =>
                result.counts[severity] > 0 ? (
                  <span key={severity} className={`doc-check-badge ${severity}`}>
                    {severityLabel(severity)} {result.counts[severity]}
                  </span>
                ) : null,
              )}
            </div>
            {result.findings.length === 0 && <p className="doc-check-note">{t('checkEmpty')}</p>}
            {result.findings.map((finding) => (
              <article key={finding.id} className="doc-check-finding">
                <div className="doc-check-finding-head">
                  <span className={`doc-check-badge ${finding.severity}`}>
                    {severityLabel(finding.severity)}
                  </span>
                  <strong className="doc-check-finding-title">{finding.title}</strong>
                  <span className="doc-check-count">{finding.count}</span>
                </div>
                <p className="doc-check-why">{finding.why}</p>
                {finding.detail && <p className="doc-check-detail">{finding.detail}</p>}
                {finding.id === 'font.hangul-only' ? (
                  <div className="doc-check-fonts">
                    {finding.places.map((place, index) => (
                      <div key={`${finding.id}-${index}`} className="doc-check-font">
                        <button
                          type="button"
                          className="doc-check-place"
                          onClick={() => goTo(place)}
                        >
                          {place.label}
                        </button>
                        <button
                          type="button"
                          className="doc-check-fix"
                          disabled={fixing !== null}
                          onClick={() => void replaceFont(place.label)}
                        >
                          {t('checkReplaceWith', { font: REPLACEMENT_FONT })}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  finding.places.length > 0 && (
                    <div className="doc-check-places">
                      {finding.places.slice(0, MAX_SHOWN_PLACES).map((place, index) => (
                        <button
                          key={`${finding.id}-${index}`}
                          type="button"
                          className="doc-check-place"
                          onClick={() => goTo(place)}
                        >
                          {place.label || `${place.anchor.para + 1}`}
                        </button>
                      ))}
                      {finding.places.length > MAX_SHOWN_PLACES && (
                        <span className="doc-check-note">
                          {t('checkMorePlaces', {
                            count: finding.places.length - MAX_SHOWN_PLACES,
                          })}
                        </span>
                      )}
                    </div>
                  )
                )}
              </article>
            ))}
            {result.truncated && <p className="doc-check-note">{t('checkTruncated')}</p>}
            <p className="doc-check-source">{t('checkSource')}</p>
          </>
        )}
      </div>

      <footer className="doc-check-foot">
        <label className="doc-check-extra">
          <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
          <span>{t('checkShowAll')}</span>
        </label>
        {onHandOff && result && result.findings.length > 0 && (
          <button type="button" className="doc-check-again" onClick={handOff} disabled={busy}>
            {t('checkAskAi')}
          </button>
        )}
        <button
          type="button"
          className="doc-check-again"
          disabled={busy}
          onClick={() => void run()}
        >
          {t('checkAgain')}
        </button>
      </footer>
      {handedOff && <p className="doc-check-hint">{t('checkHandedOff')}</p>}
    </section>
  )
}

/**
 * What the panel hands to the AI: the findings, then the rules it must not break. The
 * user reads it in the input box and sends it themselves.
 */
function requestFor(result: AuditResult): string {
  const lines = [
    '문서 점검에서 걸린 항목을 골라 고쳐 주세요. 위에서부터 차례대로 처리해 주세요.',
    '',
  ]
  for (const finding of result.findings) {
    const places = finding.places
      .slice(0, 3)
      .map((place) => place.label)
      .filter((label) => label !== '')
    lines.push(
      `- [${finding.title}] ${finding.count}곳${places.length > 0 ? `: ${places.join(', ')}` : ''}`,
    )
  }
  lines.push(
    '',
    '지킬 것:',
    '- 표를 지우거나 칸을 합치지 마세요. 표 안의 표와 병합은 내용이 사라질 수 있으니 짚어만 주세요.',
    '- 글꼴은 replace_font로 바꾸고, 제목·번호는 문단을 넣거나 글자를 고쳐서 맞춰 주세요.',
    '- 고친 뒤에 무엇을 바꿨는지 한 줄씩 알려 주세요.',
  )
  return lines.join('\n')
}
