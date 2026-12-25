/**
 * What the loop keeps of a run that failed or was stopped before it answered.
 * The failed request leaves the conversation (`rollbackFailedRun`), so the next
 * request alone would not tell the model what "go on" or "try again" means.
 * The next request carries this note instead: the earlier request, why it
 * stopped, and what it had already changed in the document. The note tells
 * the model to use it only when the person asks to carry on, so a failed
 * request is still never done again behind the person's back.
 */

/** A failed run, as the next request describes it to the model */
export interface FailedRun {
  /**
   * The person's words, oldest first: the first request that failed and the
   * last one, when a request that carried this note failed in turn
   */
  readonly requests: readonly string[]
  /** why the last run stopped (the error the person was shown) */
  readonly reason: string
  /** the changes the failed runs left in the document, oldest first (tool name and its answer) */
  readonly applied: readonly string[]
}

const REQUEST_MAX_CHARS = 1_500
const REASON_MAX_CHARS = 300
const APPLIED_LINE_MAX_CHARS = 160
const APPLIED_MAX_LINES = 12

/** The sentence for a run the person stopped before it had done anything kept */
export const STOPPED_BY_PERSON_REASON = 'The person stopped it.'

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** One applied change as the note lists it */
export function appliedLine(toolName: string, output: string): string {
  return clip(`${toolName}: ${output}`, APPLIED_LINE_MAX_CHARS)
}

/**
 * The failure of a run, joined to the failure its request carried (if any):
 * the first request and its changes stay in view, however often "go on" fails.
 */
export function failedRunOf(
  request: string,
  reason: string,
  applied: readonly string[],
  carried: FailedRun | null,
): FailedRun {
  const first = carried?.requests[0]
  return {
    requests: first !== undefined && first !== request ? [first, request] : [request],
    reason: clip(reason, REASON_MAX_CHARS) || 'unknown',
    applied: [...(carried?.applied ?? []), ...applied],
  }
}

/** The note that goes with the next request */
export function failedRunNote(failed: FailedRun): string {
  const requests = failed.requests.map((r) => `«${clip(r, REQUEST_MAX_CHARS)}»`)
  const shown = failed.applied.slice(-APPLIED_MAX_LINES)
  const earlier = failed.applied.length - shown.length
  return [
    '[Note from the app, not written by the person] The previous request did not finish and was taken out of the conversation.',
    'Use this note only if the person now asks to continue, retry or carry on with it. Otherwise ignore it, and do not redo that request.',
    requests.length > 1
      ? `Previous request: ${requests[0]} (then: ${requests[1]})`
      : `Previous request: ${requests[0]}`,
    `Why it stopped: ${failed.reason}`,
    failed.applied.length > 0
      ? [
          'Already applied to the document before it stopped (these changes are still there; do not make them again):',
          ...(earlier > 0 ? [`- (${earlier} earlier changes)`] : []),
          ...shown.map((line) => `- ${line}`),
        ].join('\n')
      : 'It changed nothing in the document.',
    'If you continue it, read the document as it is now first and do only what is left.',
  ].join('\n')
}
