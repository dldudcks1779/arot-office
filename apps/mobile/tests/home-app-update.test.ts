import { describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'
import {
  checkAppUpdateNow,
  shouldTellOnHome,
  updateNoticeKey,
  updateToast,
} from '../src/renderer/home/appUpdate'
import { translateMobile } from '../src/renderer/i18n'

const t = ((key: string, params?: Record<string, string | number>) =>
  translateMobile('ko', key as never, params)) as Parameters<typeof updateToast>[1]

function client(answer: (command: string) => unknown) {
  const invoke = vi.fn(async (command: string) => answer(command))
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), invoke }
}

describe('update notice rules', () => {
  it('remembers the App Store version, or the Play version code', () => {
    expect(updateNoticeKey({ state: 'available', version: '1.0.1' })).toBe('1.0.1')
    expect(updateNoticeKey({ state: 'available', build: 1234 })).toBe('play-1234')
    expect(updateNoticeKey({ state: 'available' })).toBeNull()
    expect(updateNoticeKey({ state: 'none', version: '1.0.0' })).toBeNull()
  })

  it('tells once per version and never when off', () => {
    const check = { state: 'available', version: '1.0.1' } as const
    expect(shouldTellOnHome(check, { updateNotice: true, updateNoticeShown: '' })).toBe(true)
    expect(shouldTellOnHome(check, { updateNotice: true, updateNoticeShown: '1.0.1' })).toBe(false)
    expect(shouldTellOnHome(check, { updateNotice: false, updateNoticeShown: '' })).toBe(false)
    const play = { state: 'available', build: 1235 } as const
    expect(shouldTellOnHome(play, { updateNotice: true, updateNoticeShown: 'play-1234' })).toBe(
      true,
    )
  })
})

describe('Help > check for a new version', () => {
  it('offers [Update] when one is out and starts it', async () => {
    const { client: c, invoke } = client((command) =>
      command === 'mobile_app_update_check' ? { state: 'available', version: '1.0.1' } : null,
    )
    const shown = vi.fn()
    await checkAppUpdateNow(c, t, shown)
    const toast = shown.mock.calls[0]![0]
    expect(toast.message).toBe('새 버전(1.0.1)이 나왔습니다.')
    expect(toast.action.label).toBe('업데이트')
    toast.action.onPress()
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('mobile_app_update_start', undefined),
    )
  })

  it('does not start it while a recording runs, which it would end', async () => {
    const { client: c, invoke } = client((command) => {
      if (command === 'mobile_app_update_check') return { state: 'available', version: '1.0.1' }
      return command === 'mobile_voice_state' ? { available: true, session: 'abc', news: [] } : null
    })
    const shown = vi.fn()
    await checkAppUpdateNow(c, t, shown)
    shown.mock.calls[0]![0].action.onPress()
    await vi.waitFor(() => expect(shown).toHaveBeenCalledTimes(2))
    expect(shown.mock.calls[1]![0].message).toBe('녹음을 마친 뒤에 업데이트할 수 있습니다.')
    expect(invoke).not.toHaveBeenCalledWith('mobile_app_update_start', undefined)
  })

  it('says it is the latest, or that it cannot tell', async () => {
    const shown = vi.fn()
    await checkAppUpdateNow(client(() => ({ state: 'none' })).client, t, shown)
    await checkAppUpdateNow(client(() => ({ ok: true })).client, t, shown)
    expect(shown.mock.calls.map((call) => call[0].message)).toEqual([
      '최신 버전을 쓰고 있습니다.',
      '지금은 새 버전을 확인할 수 없습니다.',
    ])
  })

  it('tells when the store cannot be opened', async () => {
    const { client: c } = client((command) => {
      if (command === 'mobile_app_update_start') throw { code: 'INTERNAL_ERROR' }
      return { state: 'available' }
    })
    const shown = vi.fn()
    await checkAppUpdateNow(c, t, shown)
    shown.mock.calls[0]![0].action.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(shown.mock.calls[1]![0]).toMatchObject({
      message: '스토어를 열지 못했습니다.',
      tone: 'error',
    })
  })
})
