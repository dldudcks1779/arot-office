/**
 * The ChatGPT sign-in failure record (`chatgpt-sign-in-failures.jsonl` in the
 * data folder).
 *
 * A browser sign-in that fails left its reason only on the in-memory status,
 * which the next start of the app throws away. A report could then say only
 * "the browser said connected and the app went back to the first screen", and
 * nobody could tell which step of the sign-in had failed (the browser did not
 * open, the token endpoint refused the code, the ID token was rejected, the
 * plan scope was not granted). One line per failure keeps the reason on this
 * PC across restarts.
 *
 * A line holds the time, the app version, the system, and the fixed names the
 * status already carries: the reason, the step, the token endpoint's HTTP
 * status and an OAuth error code of an identifier's shape. No tokens, no
 * authorization codes, no account, nothing OpenAI or the browser wrote. The
 * file stays on this PC and is kept under CHATGPT_SIGN_IN_LOG_MAX_BYTES by
 * dropping its older half.
 */
import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'

import {
  AI_SUBSCRIPTION_LOGIN_FAILURE_REASONS,
  AI_SUBSCRIPTION_LOGIN_FAILURE_STEPS,
  type AiSubscriptionLoginFailure,
} from '../types'

export const CHATGPT_SIGN_IN_LOG_FILE = 'chatgpt-sign-in-failures.jsonl'
export const CHATGPT_SIGN_IN_LOG_MAX_BYTES = 64 * 1024

/** An OAuth error code is kept only with this shape: an identifier, never text. */
const OAUTH_ERROR_CODE = /^[a-z0-9_.-]{1,64}$/

export interface ChatGptSignInFailureEntry {
  readonly failure: AiSubscriptionLoginFailure
  /** the app's version, so a report names the build it happened on */
  readonly appVersion?: string | undefined
  /** `process.platform` when absent */
  readonly platform?: string | undefined
}

/**
 * Only the names the contract allows survive, whatever the caller passed: a
 * record on disk must never carry text an endpoint or the browser wrote.
 */
function recordedFailureOf(failure: AiSubscriptionLoginFailure): AiSubscriptionLoginFailure {
  const reason = AI_SUBSCRIPTION_LOGIN_FAILURE_REASONS.find((known) => known === failure.reason)
  if (!reason) return { reason: 'network' }
  const recorded: AiSubscriptionLoginFailure = { reason }
  const step = AI_SUBSCRIPTION_LOGIN_FAILURE_STEPS.find((known) => known === failure.step)
  if (step) recorded.step = step
  const status = failure.httpStatus
  if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
    recorded.httpStatus = status
  }
  const code = failure.oauthError
  if (typeof code === 'string' && OAUTH_ERROR_CODE.test(code)) recorded.oauthError = code
  return recorded
}

function trim(file: string, maxBytes: number): void {
  let size: number
  try {
    size = statSync(file).size
  } catch {
    return
  }
  if (size <= maxBytes) return
  const text = readFileSync(file, 'utf8')
  const half = text.slice(Math.floor(text.length / 2))
  const firstBreak = half.indexOf('\n')
  writeFileSync(file, firstBreak === -1 ? '' : half.slice(firstBreak + 1))
}

/** Best effort: a record that cannot be written never turns into a second error. */
export function appendChatGptSignInFailure(
  file: string,
  entry: ChatGptSignInFailureEntry,
  now: Date = new Date(),
  maxBytes: number = CHATGPT_SIGN_IN_LOG_MAX_BYTES,
): void {
  try {
    const failure = recordedFailureOf(entry.failure)
    const line = JSON.stringify({
      time: now.toISOString(),
      app: entry.appVersion ?? 'unknown',
      os: entry.platform ?? process.platform,
      reason: failure.reason,
      step: failure.step ?? null,
      http: failure.httpStatus ?? null,
      oauth: failure.oauthError ?? null,
    })
    appendFileSync(file, `${line}\n`)
    trim(file, maxBytes)
  } catch {
    // the data folder may be unwritable; the sign-in itself is unaffected
  }
}
