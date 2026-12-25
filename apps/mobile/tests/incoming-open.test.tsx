// Documents other apps send: what the wait and a failed open look like (cold start included).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import {
  incomingErrorKey,
  incomingOpeningName,
  incomingStartup,
  receiveIncomingDocument,
  resetIncomingForTest,
  takeQueuedIncomingBatch,
} from '../src/renderer/home/incoming'
import { OpeningOverlay } from '../src/renderer/home/layer/OpeningOverlay'
import { MobileLocaleProvider } from '../src/renderer/i18n'

const session = (name: string) => ({ sessionId: name, name }) as unknown as MobileDocSession
const clientOf = (...queue: (MobileDocSession | null | Error)[]) =>
  ({
    consumePendingOpenIntent: async () => {
      const next = queue.shift() ?? null
      if (next instanceof Error) throw next
      return next
    },
  }) as unknown as MobileClient
const refusal = (code: string) =>
  new MobileCommandError({ code, messageKey: 'mobile.fs.x' } as never)

beforeEach(() => resetIncomingForTest())
afterEach(() => resetIncomingForTest())

describe('receiveIncomingDocument', () => {
  it('names the document while it opens and forgets it after', async () => {
    let during: string | null = null
    await receiveIncomingDocument(
      clientOf(session('a.hwpx')),
      async () => {
        during = incomingOpeningName()
      },
      () => {},
    )
    expect(during).toBe('a.hwpx')
    expect(incomingOpeningName()).toBeNull()
  })

  it('opens a file that arrives while another one opens, one after the other', async () => {
    const client = clientOf(session('a'), session('b'))
    const order: string[] = []
    const open = async (s: MobileDocSession) => {
      order.push(`start ${s.name}`)
      await Promise.resolve()
      order.push(`end ${s.name}`)
    }
    await Promise.all([
      receiveIncomingDocument(client, open, () => {}),
      receiveIncomingDocument(client, open, () => {}),
    ])
    expect(order).toEqual(['start a', 'end a', 'start b', 'end b'])
  })

  it('reports an open that fails and keeps taking later files', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const report = vi.fn()
    const client = clientOf(session('a'), session('b'))
    await receiveIncomingDocument(client, () => Promise.reject(new Error('studio')), report)
    expect(report).toHaveBeenCalledWith('incomingOpenFailed')
    expect(error).toHaveBeenCalled()
    const open = vi.fn(async () => {})
    await receiveIncomingDocument(client, open, report)
    expect(open).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })

  it('tells a denied read from other failures and says nothing about a cancel', () => {
    expect(incomingErrorKey(refusal('PERMISSION_DENIED'))).toBe('incomingUnreadable')
    expect(incomingErrorKey(refusal('INTERNAL_ERROR'))).toBe('incomingOpenFailed')
    expect(incomingErrorKey(refusal('USER_CANCELLED'))).toBeUndefined()
  })
})

describe('text shared without a file', () => {
  const textBatch = {
    id: 't1',
    entries: [
      {
        id: 'e0',
        name: 'Note.md',
        mime: 'application/x-ieum-shared-text',
        isPicture: false,
      },
    ],
  }
  const sharing = (batch: unknown, read: () => unknown = () => ({ bytesBase64: 'aGk=' })) => {
    const calls: string[] = []
    const waiting = [batch]
    const client = {
      transport: {
        invoke: async (command: string, args?: Record<string, unknown>) => {
          calls.push(command)
          if (command === 'mobile_home_take_incoming') return waiting.shift() ?? null
          if (command === 'mobile_home_open_incoming_entry') {
            expect(args).toEqual({ batchId: 't1', entryId: 'e0' })
            return session('staged')
          }
          return { ok: true }
        },
      },
      consumePendingOpenIntent: async () => null,
      readFileBytes: async () => read(),
    } as unknown as MobileClient
    return { client, calls }
  }

  it('opens as a new document, not as a received file', async () => {
    const { client } = sharing(textBatch)
    const open = vi.fn(async () => {})
    let during: string | null = null
    const openText = vi.fn(async () => {
      during = incomingOpeningName()
    })
    await receiveIncomingDocument(client, open, () => {}, openText)
    expect(open).not.toHaveBeenCalled()
    expect(openText).toHaveBeenCalledWith({ name: 'Note.md', bytesBase64: 'aGk=' })
    expect(during).toBe('Note.md')
    expect(incomingOpeningName()).toBeNull()
    expect(takeQueuedIncomingBatch()).toBeNull()
    expect(incomingStartup()).toBe('document')
    await receiveIncomingDocument(client, open, () => {}, openText)
    expect(openText).toHaveBeenCalledTimes(1)
  })

  it('reports text that cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client } = sharing(textBatch, () => {
      throw new Error('gone')
    })
    const report = vi.fn()
    const openText = vi.fn(async () => {})
    await receiveIncomingDocument(client, async () => {}, report, openText)
    expect(report).toHaveBeenCalledWith('incomingOpenFailed')
    expect(openText).not.toHaveBeenCalled()
    error.mockRestore()
  })
})

describe('opening overlay', () => {
  let root: Root
  let host: HTMLElement
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })
  const overlay = () => host.querySelector('[data-testid="home-run-opening"]')

  it('shows the announced name from the first screen until the start-up take settles', async () => {
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <OpeningOverlay />
        </MobileLocaleProvider>,
      ),
    )
    expect(overlay()).toBeNull()
    act(() => {
      ;(window as { __ieumIncomingPending?: string }).__ieumIncomingPending = 'plan.hwpx'
      window.dispatchEvent(new CustomEvent('ieum:incoming-pending'))
    })
    expect(overlay()?.textContent).toContain('plan.hwpx')
    await act(() =>
      receiveIncomingDocument(
        clientOf(),
        async () => {},
        () => {},
      ),
    )
    expect(overlay()).toBeNull()
  })
})
