import { describe, expect, it, vi } from 'vitest'
import { checkAppUpdate, startAppUpdate } from '../src/home'
import { createMobileClient, type MobileClient, type MobileTransport } from '../src/transport'

function makeClient(answer: (command: string) => unknown): {
  client: MobileClient
  invoke: ReturnType<typeof vi.fn>
} {
  const invoke = vi.fn(async (command: string) => answer(command))
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), invoke }
}

describe('app update bridge', () => {
  it('asks mobile_app_update_check and passes a clear answer through', async () => {
    const { client, invoke } = makeClient(() => ({ state: 'available', version: '1.0.1' }))
    expect(await checkAppUpdate(client)).toEqual({ state: 'available', version: '1.0.1' })
    expect(invoke).toHaveBeenCalledWith('mobile_app_update_check', undefined)
  })

  it('leaves the version out when the store gives none (Google Play)', async () => {
    const { client } = makeClient(() => ({ state: 'none' }))
    expect(await checkAppUpdate(client)).toEqual({ state: 'none' })
    const play = makeClient(() => ({ state: 'available', build: 1234 }))
    expect(await checkAppUpdate(play.client)).toEqual({ state: 'available', build: 1234 })
  })

  it('reads anything else, and a failure, as unknown', async () => {
    expect(await checkAppUpdate(makeClient(() => ({ ok: true })).client)).toEqual({
      state: 'unknown',
    })
    const failing = makeClient(() => {
      throw new Error('no such command')
    })
    expect(await checkAppUpdate(failing.client)).toEqual({ state: 'unknown' })
  })

  it('starts the update with mobile_app_update_start', async () => {
    const { client, invoke } = makeClient(() => null)
    await startAppUpdate(client)
    expect(invoke).toHaveBeenCalledWith('mobile_app_update_start', undefined)
  })
})
