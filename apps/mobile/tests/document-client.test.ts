import { describe, expect, it, vi } from 'vitest'
import { createMobileClient, invokeMobileCommand } from '@genoffice/mobile-bridge/transport'
import { documentClient } from '../src/renderer/documentClient'

function setUp() {
  const ends: Array<(fail?: boolean) => void> = []
  const invoke = vi.fn(
    (_command: string) =>
      new Promise<never>((resolve, reject) => {
        ends.push((fail) => (fail ? reject(new Error('no')) : resolve({} as never)))
      }),
  )
  const lease = { ended: false }
  const running = new Set<Promise<unknown>>()
  const client = documentClient(
    createMobileClient({ invoke: invoke as never, listen: async () => () => {} }),
    lease,
    running,
  )
  const ways = {
    'the text and page editors': () =>
      client.saveAsFileBytes({
        sessionId: 's',
        suggestedName: 'a',
        format: 'md',
        bytesBase64: '',
      }),
    'the spreadsheet editor': () =>
      invokeMobileCommand(client.transport, 'mobile_sheets_save_as', { sessionId: 's' }),
  }
  return { ends, invoke, lease, running, client, ways }
}

describe.each(['the text and page editors', 'the spreadsheet editor'] as const)(
  'Save As of %s',
  (who) => {
    it.each([false, true])('is known while it runs (fails: %s)', async (fails) => {
      const app = setUp()
      const saving = Promise.resolve(app.ways[who]()).catch(() => {})
      expect(app.running.size).toBe(1)
      app.ends[0](fails)
      await saving
      await Promise.resolve()
      expect(app.running.size).toBe(0)
    })

    it('has no result for a document that was left meanwhile', async () => {
      const app = setUp()
      const saving = app.ways[who]()
      app.lease.ended = true
      app.ends[0]()
      await expect(saving).rejects.toMatchObject({ code: 'USER_CANCELLED' })
    })

    it('does not begin for a document that was left', async () => {
      const app = setUp()
      app.lease.ended = true
      await expect(app.ways[who]()).rejects.toMatchObject({ code: 'USER_CANCELLED' })
      expect(app.invoke).not.toHaveBeenCalled()
    })
  },
)

it('lets a save in place and the rest through', async () => {
  const app = setUp()
  app.lease.ended = true
  void app.client.saveFileBytes('s', '')
  void app.client.transport.invoke('mobile_sheets_save_to_original')
  expect(app.invoke).toHaveBeenCalledTimes(2)
  expect(app.running.size).toBe(0)
})
