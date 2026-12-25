import React, { useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import { IconStepDone, IconStepError, IconStepRunning } from './icons'
import { aiPanelText } from './strings-ai-panel'

export interface AiWorkStep {
  readonly name: string
  readonly summary: string
  /** Step is currently running; shown in the collapsed summary */
  readonly running?: boolean | undefined
  readonly isError?: boolean | undefined
  /** Truncated tool output shown when the step is expanded */
  readonly output?: string | undefined
  /** Hide intermediate retry failures from the normal step timeline */
  readonly hiddenFromSteps?: boolean | undefined
}

export interface AiWorkStepsProps<T extends AiWorkStep = AiWorkStep> {
  readonly lang: Lang
  readonly steps: readonly T[]
  /** Override the summary header label (e.g. docked-card waiting state in HTML) */
  readonly summaryLabel?: string | undefined
  /** The request is still active between tool calls. */
  readonly active?: boolean | undefined
  /** Override whether a step can expand (e.g. structured display payload in Slides) */
  readonly hasDetail?: ((step: T, index: number) => boolean) | undefined
  /** Custom detail renderer for an expanded step; falls back to monospace output */
  readonly renderDetail?: ((step: T, index: number) => React.ReactNode) | undefined
  /** Whether the overall run ended in error; reveals hidden steps by default when true */
  readonly isError?: boolean | undefined
  /** Control whether hidden steps are revealed on error (or as a shorthand when isError is omitted) */
  readonly showHiddenOnError?: boolean | undefined
}

/**
 * Tools whose call is all or nothing and that the model sends again after a refusal. The
 * refusal stays in the list, but the call that went through later is the work of the run.
 */
const RESENT_TOOLS: ReadonlySet<string> = new Set(['propose_operations'])

/** The failure was made good: a later call of the same tool did the work. */
function failureMadeGood(steps: readonly AiWorkStep[], index: number): boolean {
  const { name } = steps[index]!
  return (
    RESENT_TOOLS.has(name) &&
    steps.slice(index + 1).some((step) => step.name === name && !step.isError && !step.running)
  )
}

function StepStatusIcon({ status }: { readonly status: 'running' | 'done' | 'error' }) {
  if (status === 'running') return <IconStepRunning size={14} />
  if (status === 'error') return <IconStepError size={14} />
  return <IconStepDone size={14} />
}

/** What a step under way is called: by what its tool does, not by the tool's name. */
export function aiStepRunningLabel(lang: Lang, name: string): string {
  if (name === 'read_attachment') return aiPanelText(lang, 'workAttachment')
  if (name === 'insert_table') return aiPanelText(lang, 'workTable')
  if (name === 'generate_image') return aiPanelText(lang, 'workImage')
  if (/^(build_document|generate_deck|create_document)$/.test(name))
    return aiPanelText(lang, 'workBuild')
  if (/(^|_)(search|find)(_|$)/.test(name)) return aiPanelText(lang, 'workSearch')
  if (/^(read|get|list|inspect|describe|load|lookup|analyze|query)(_|$)/.test(name))
    return aiPanelText(lang, 'workRead')
  if (
    /^(edit|apply|insert|set|add|delete|remove|replace|update|format|write|move|merge|split|style|resize|append|propose_operations)(_|$)/.test(
      name,
    )
  )
    return aiPanelText(lang, 'workEdit')
  return aiPanelText(lang, 'workingSteps')
}

export function AiWorkSteps<T extends AiWorkStep = AiWorkStep>({
  lang,
  steps,
  summaryLabel,
  active,
  hasDetail,
  renderDetail,
  isError,
  showHiddenOnError,
}: AiWorkStepsProps<T>): React.JSX.Element | null {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())
  const [open, setOpen] = useState(false)

  const revealHidden =
    isError !== undefined ? isError && showHiddenOnError !== false : showHiddenOnError === true

  const visibleEntries = revealHidden
    ? steps.map((step, originalIndex) => ({ step, originalIndex }))
    : steps.flatMap((step, originalIndex) =>
        step.hiddenFromSteps === true ? [] : [{ step, originalIndex }],
      )

  if (visibleEntries.length === 0) return null

  const toggleStep = (index: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const current = visibleEntries.find(({ step }) => step.running)?.step
  const anyRunning = Boolean(current || active)
  const anyError = visibleEntries.some(
    ({ step, originalIndex }) => step.isError && !failureMadeGood(steps, originalIndex),
  )
  const failed = isError || visibleEntries.every(({ step }) => step.isError)
  const summaryStatus = anyRunning ? 'running' : failed || anyError ? 'error' : 'done'
  const label =
    summaryLabel ??
    (anyRunning
      ? aiStepRunningLabel(lang, current?.name ?? '')
      : failed
        ? aiPanelText(lang, 'workFailed')
        : anyError
          ? aiPanelText(lang, 'workPartial')
          : visibleEntries.length === 1
            ? aiPanelText(lang, 'workedStepOne')
            : aiPanelText(lang, 'workedSteps', { n: visibleEntries.length }))

  return (
    <div className="ai-work-group">
      <button
        type="button"
        className={`ai-work-group-summary${anyRunning ? ' running' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className={`ai-work-group-summary-icon ${summaryStatus}`} aria-hidden="true">
          <StepStatusIcon status={summaryStatus} />
        </span>
        <span className="ai-work-group-label" aria-live="polite" title={label}>
          <span key={label}>{label}</span>
        </span>
        {anyRunning && (
          <span className="ai-work-count">
            {aiPanelText(lang, 'workCount', { n: visibleEntries.length })}
          </span>
        )}
        <span className={`ai-tool-chip-caret${open ? ' open' : ''}`} aria-hidden="true">
          ›
        </span>
      </button>
      <div inert={!open} className={`ai-work-group-body${open ? ' open' : ''}`}>
        <div className="ai-work-group-body-inner">
          {visibleEntries.map(({ step, originalIndex }) => {
            const canExpand =
              !step.running && (hasDetail ? hasDetail(step, originalIndex) : Boolean(step.output))
            const isOpen = expanded.has(originalIndex)
            const status: 'running' | 'done' | 'error' = step.running
              ? 'running'
              : step.isError
                ? 'error'
                : 'done'
            return (
              <div key={originalIndex} className="ai-step-row">
                <span className={`ai-step-icon ${status}`} aria-hidden="true">
                  <StepStatusIcon status={status} />
                </span>
                <div className="ai-step-content">
                  {canExpand ? (
                    <button
                      type="button"
                      className="ai-step-title clickable"
                      data-tip={step.name}
                      aria-expanded={isOpen}
                      onClick={() => toggleStep(originalIndex)}
                    >
                      {step.running && !summaryLabel
                        ? aiStepRunningLabel(lang, step.name)
                        : step.summary}
                    </button>
                  ) : (
                    <span className="ai-step-title" data-tip={step.name}>
                      {step.running && !summaryLabel
                        ? aiStepRunningLabel(lang, step.name)
                        : step.summary}
                    </span>
                  )}
                  {canExpand && isOpen && (
                    <div className="ai-step-detail">
                      {renderDetail ? (
                        renderDetail(step, originalIndex)
                      ) : (
                        <div className="ai-tool-output">
                          <div className="ai-tool-output-pre">{step.output}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
