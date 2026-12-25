/**
 * The ChatGPT sign-in failure record: one line per failed attempt, naming the
 * step and the endpoint's answer, so a report can be told apart after the app
 * restarted. No tokens, no codes, no account.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  CHATGPT_SIGN_IN_LOG_FILE,
  CHATGPT_SIGN_IN_LOG_MAX_BYTES,
  appendChatGptSignInFailure,
} from '../src/chatgpt/sign-in-log'

const dirs: string[] = []

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ieum-chatgpt-sign-in-'))
  dirs.push(dir)
  return join(dir, CHATGPT_SIGN_IN_LOG_FILE)
}

/** the lines as the JSON they hold */
function linesOf(file: string): Record<string, unknown>[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('appendChatGptSignInFailure', () => {
  it('writes the time, the build, the step and the endpoint answer', () => {
    const file = tempFile()
    appendChatGptSignInFailure(
      file,
      {
        failure: {
          reason: 'denied',
          step: 'token-refused',
          httpStatus: 400,
          oauthError: 'invalid_grant',
        },
        appVersion: '0.13.2',
        platform: 'linux',
      },
      new Date('2026-12-18T01:02:03.000Z'),
    )
    expect(linesOf(file)).toEqual([
      {
        time: '2026-12-18T01:02:03.000Z',
        app: '0.13.2',
        os: 'linux',
        reason: 'denied',
        step: 'token-refused',
        http: 400,
        oauth: 'invalid_grant',
      },
    ])
  })

  it('leaves out what the attempt did not have', () => {
    const file = tempFile()
    appendChatGptSignInFailure(
      file,
      { failure: { reason: 'network', step: 'browser' }, appVersion: '0.13.2' },
      new Date('2026-12-18T00:00:00.000Z'),
    )
    const [line] = linesOf(file)
    expect(line).toMatchObject({ reason: 'network', step: 'browser', http: null, oauth: null })
  })

  // the file is written beside the app's data: nothing OpenAI or the browser wrote may land there
  it('keeps an OAuth code only when it has an identifier shape', () => {
    const file = tempFile()
    appendChatGptSignInFailure(file, {
      failure: { reason: 'denied', oauthError: 'the code was already used by someone@example.com' },
    })
    appendChatGptSignInFailure(file, { failure: { reason: 'denied', oauthError: 'Bad_Code!' } })
    const [first, second] = linesOf(file)
    expect(first?.oauth).toBeNull()
    expect(second?.oauth).toBeNull()
  })

  it('drops a status that is not an HTTP status', () => {
    const file = tempFile()
    appendChatGptSignInFailure(file, { failure: { reason: 'denied', httpStatus: 12 } })
    expect(linesOf(file)[0]?.http).toBeNull()
  })

  it('drops the older half when the file passed the size cap, keeping the newest line', () => {
    const file = tempFile()
    for (let index = 0; index < 40; index += 1) {
      appendChatGptSignInFailure(file, { failure: { reason: 'network', step: 'browser' } })
    }
    const before = linesOf(file).length

    // a cap smaller than what is there: the older half goes, the newest line stays
    appendChatGptSignInFailure(
      file,
      { failure: { reason: 'timeout', step: 'loopback' } },
      new Date('2026-12-18T00:00:00.000Z'),
      Math.floor(readFileSync(file, 'utf8').length / 2),
    )
    const after = linesOf(file)
    expect(after.length).toBeLessThan(before)
    expect(after.at(-1)).toMatchObject({ reason: 'timeout', step: 'loopback' })
  })

  it('never throws when the folder is not there', () => {
    const missing = join(tempFile(), 'nowhere', CHATGPT_SIGN_IN_LOG_FILE)
    expect(() =>
      appendChatGptSignInFailure(missing, { failure: { reason: 'network' } }),
    ).not.toThrow()
  })

  it('keeps the file inside the default cap', () => {
    const file = tempFile()
    writeFileSync(file, `${JSON.stringify({ pad: 'x'.repeat(90) })}\n`.repeat(800))
    appendChatGptSignInFailure(file, { failure: { reason: 'network' } })
    expect(readFileSync(file, 'utf8').length).toBeLessThanOrEqual(CHATGPT_SIGN_IN_LOG_MAX_BYTES)
    expect(linesOf(file).at(-1)).toMatchObject({ reason: 'network' })
  })
})
