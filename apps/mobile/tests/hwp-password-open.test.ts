// Opening a password-protected HWP/HWPX document: the prompt comes back after a wrong password,
// a cancel opens nothing (quietly), a protection the app cannot open is said in the app's
// language, and a document opened with its password is remembered as such (no PDF export).
import { describe, expect, it, vi } from 'vitest'
import type { MobileHwpOpenResult } from '@genoffice/mobile-bridge/hwp'
import {
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import {
  needsHwpPassword,
  openedWithPassword,
  unlockHwpWithPrompt,
  type HwpPasswordPrompt,
} from '../src/renderer/editors/hwpPassword'

function session(id: string): MobileDocSession {
  return {
    sessionId: id,
    docKey: 'doc-' + id,
    name: '협의록.hwpx',
    ext: 'hwpx',
    format: 'hwpx',
    writable: true,
    ephemeral: false,
  } as MobileDocSession
}

const client = {
  getAppPrefs: async () => ({ lang: 'ko' }),
} as unknown as MobileClient

const plain: MobileHwpOpenResult = {
  bytes: new Uint8Array([1, 2, 3]),
  trackingDropped: false,
  encrypted: false,
  distribution: false,
}

const wrongPassword = () =>
  new MobileCommandError({ code: 'PASSWORD_PROTECTED', messageKey: 'mobile.hwp.wrongPassword' })

describe('HWP password open', () => {
  it('asks again after a wrong password and opens with the right one', async () => {
    const asked: boolean[] = []
    const ask: HwpPasswordPrompt = async ({ wrong }) => {
      asked.push(wrong)
      return asked.length === 1 ? 'nope' : '비밀 1234'
    }
    const unlockDocument = vi.fn(async (_s: MobileDocSession, password: string) => {
      if (password !== '비밀 1234') throw wrongPassword()
      return plain
    })
    const opened = await unlockHwpWithPrompt({
      session: session('a'),
      client,
      hwpApi: { unlockDocument },
      ask,
    })
    expect(opened).toBe(plain)
    expect(asked).toEqual([false, true])
    expect(unlockDocument).toHaveBeenCalledTimes(2)
    expect(openedWithPassword('a')).toBe(true)
    expect(openedWithPassword('other')).toBe(false)
  })

  it('opens nothing, quietly, when the prompt is cancelled', async () => {
    const unlockDocument = vi.fn()
    const err = await unlockHwpWithPrompt({
      session: session('b'),
      client,
      hwpApi: { unlockDocument },
      ask: async () => null,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(MobileCommandError)
    expect((err as MobileCommandError).code).toBe('USER_CANCELLED')
    expect((err as MobileCommandError).message).toBe('')
    expect(unlockDocument).not.toHaveBeenCalled()
    expect(openedWithPassword('b')).toBe(false)
  })

  it('says so in the app language when the protection cannot be opened', async () => {
    const err = await unlockHwpWithPrompt({
      session: session('c'),
      client,
      hwpApi: {
        unlockDocument: async () => {
          throw new MobileCommandError({
            code: 'PASSWORD_PROTECTED',
            messageKey: 'mobile.hwp.passwordUnsupported',
          })
        },
      },
      ask: async () => 'anything',
    }).catch((e: unknown) => e)
    expect((err as Error).message).toBe('이 한글 문서의 보호 방식은 아직 열 수 없습니다.')
  })

  it('asks only for protected documents that are not distribution documents', () => {
    expect(needsHwpPassword({ ...plain, encrypted: true })).toBe(true)
    expect(needsHwpPassword({ ...plain, encrypted: true, distribution: true })).toBe(false)
    expect(needsHwpPassword(plain)).toBe(false)
  })
})
