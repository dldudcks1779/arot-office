import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeviceDoc } from '@genoffice/mobile-bridge/home'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { FoldersTab } from '../src/renderer/home/FoldersTab'
import {
  filterDeviceDocs,
  newestFirst,
  presentKinds,
} from '../src/renderer/home/folders/deviceDocsModel'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomeRuntimeForTest } from '../src/renderer/home/homeRuntime'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Handler = (args: Record<string, unknown> | undefined) => unknown

interface Fake {
  readonly host: HomeHost
  readonly openSession: ReturnType<typeof vi.fn>
  readonly showToast: ReturnType<typeof vi.fn>
  calls(command: string): (Record<string, unknown> | undefined)[]
}

/** A backend that answers the commands it knows and `{ ok: true }` to the rest, like the preview. */
function fakeHost(handlers: Record<string, Handler> = {}): Fake {
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    const handler = handlers[command]
    return handler ? handler(args) : { ok: true }
  })
  const openSession = vi.fn(async () => {})
  const showToast = vi.fn()
  const client = { transport: { invoke, listen: vi.fn() } } as unknown as MobileClient
  const host: HomeHost = {
    client,
    openSession,
    createNew: vi.fn(async () => {}),
    showToast,
    refreshHome: vi.fn(async () => {}),
    openSettings: vi.fn(),
  }
  return {
    host,
    openSession,
    showToast,
    calls: (command) =>
      invoke.mock.calls
        .filter((call) => call[0] === command)
        .map((call) => call[1] as Record<string, unknown> | undefined),
  }
}

const roots: Root[] = []
const containers: HTMLElement[] = []

function render(node: ReactNode): void {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>{node}</BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
}

function byTestId(id: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${id}"]`)
}

async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('element missing')
  act(() => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

async function type(el: Element | null, value: string): Promise<void> {
  if (!el) throw new Error('element missing')
  const input = el as HTMLInputElement
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}

async function systemBack(): Promise<void> {
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await flush()
}

async function becomeVisible(): Promise<void> {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await flush()
}

const DOCS: DeviceDoc[] = [
  { id: 'd1', name: '가정통신문.hwpx', format: 'hwpx', modifiedAt: 300, location: 'Download' },
  { id: 'd2', name: '예산.xlsx', format: 'xlsx', modifiedAt: 200, location: 'Documents' },
  { id: 'd3', name: '보고서.pdf', format: 'pdf', modifiedAt: 100 },
  { id: 'd4', name: '메모.md', format: 'md', modifiedAt: 50, location: 'Documents/Notes' },
]

const granted = { supported: true, granted: true }
const offered = { supported: true, granted: false }

const session = { sessionId: 's1', format: 'hwpx', name: '가정통신문.hwpx' } as MobileDocSession

beforeEach(() => {
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  resetHomePrefsForTest()
  resetHomeRuntimeForTest()
})

afterEach(() => {
  act(() => {
    while (roots.length > 0) roots.pop()?.unmount()
  })
  while (containers.length > 0) containers.pop()?.remove()
  vi.restoreAllMocks()
})

describe('device documents in the folders tab', () => {
  it('shows nothing new where the device has no such access (stub answers)', async () => {
    const fake = fakeHost()
    render(<FoldersTab host={fake.host} />)
    await flush()
    expect(fake.calls('mobile_home_device_docs_access')).toHaveLength(1)
    expect(byTestId('home-device-docs-offer')).toBeNull()
    expect(byTestId('home-device-docs-entry')).toBeNull()
    expect(byTestId('home-folders-empty')).not.toBeNull()
    expect(fake.calls('mobile_home_list_device_docs')).toHaveLength(0)
  })

  it('offers the access while it is off, and a refusal leaves the offer with a short note', async () => {
    const fake = fakeHost({
      mobile_home_device_docs_access: () => offered,
      mobile_home_request_device_docs_access: () => offered,
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    const offer = byTestId('home-device-docs-offer')
    expect(offer?.textContent).toContain('이 기기의 문서')
    expect(offer?.textContent).toContain('어디로도 보내지 않아요')
    await click(byTestId('home-device-docs-allow'))
    expect(fake.calls('mobile_home_request_device_docs_access')).toHaveLength(1)
    expect(byTestId('home-device-docs-offer')).not.toBeNull()
    expect(fake.showToast).toHaveBeenCalledWith({
      message: '아직 허용하지 않았어요. 필요할 때 다시 누르면 돼요.',
    })
    expect(fake.calls('mobile_home_list_device_docs')).toHaveLength(0)
  })

  it('allowing opens the list, and Back returns to the folders', async () => {
    const fake = fakeHost({
      mobile_home_device_docs_access: () => offered,
      mobile_home_request_device_docs_access: () => granted,
      mobile_home_list_device_docs: () => DOCS,
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-allow'))
    expect(byTestId('home-device-docs')).not.toBeNull()
    expect(byTestId('home-device-docs-count')?.textContent).toBe('문서 4개')
    await systemBack()
    expect(byTestId('home-device-docs')).toBeNull()
    expect(byTestId('home-device-docs-entry')).not.toBeNull()
  })

  it('re-checks the access when the app comes back to the front', async () => {
    let state = offered
    const fake = fakeHost({ mobile_home_device_docs_access: () => state })
    render(<FoldersTab host={fake.host} />)
    await flush()
    expect(byTestId('home-device-docs-offer')).not.toBeNull()
    state = granted
    await becomeVisible()
    expect(byTestId('home-device-docs-offer')).toBeNull()
    expect(byTestId('home-device-docs-entry')).not.toBeNull()
  })

  it('lists newest first with type, time and folder, filters by kind and name, and opens', async () => {
    const fake = fakeHost({
      mobile_home_device_docs_access: () => granted,
      mobile_home_list_device_docs: () => [DOCS[2], DOCS[0], DOCS[3], DOCS[1], { bad: 1 }],
      mobile_home_open_device_doc: () => session,
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-open'))
    const rows = Array.from(document.body.querySelectorAll('[data-testid^="home-device-doc-d"]'))
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'home-device-doc-d1',
      'home-device-doc-d2',
      'home-device-doc-d3',
      'home-device-doc-d4',
    ])
    expect(rows[0]?.textContent).toContain('HWPX')
    expect(rows[0]?.textContent).toContain('Download')

    // kind chips: only kinds that have documents
    expect(byTestId('home-device-docs-kind-word')).toBeNull()
    await click(byTestId('home-device-docs-kind-excel'))
    expect(byTestId('home-device-docs-count')?.textContent).toBe('문서 1개')
    expect(byTestId('home-device-doc-d2')).not.toBeNull()
    await click(byTestId('home-device-docs-kind-other'))
    expect(byTestId('home-device-doc-d4')).not.toBeNull()
    await click(byTestId('home-device-docs-kind-all'))

    await type(byTestId('home-device-docs-search'), 'notes')
    expect(byTestId('home-device-docs-count')?.textContent).toBe('문서 1개')
    await type(byTestId('home-device-docs-search'), '없는 이름')
    expect(byTestId('home-device-docs-nomatch')).not.toBeNull()
    await type(byTestId('home-device-docs-search'), '')

    await click(byTestId('home-device-doc-d1'))
    expect(fake.calls('mobile_home_open_device_doc')).toEqual([{ id: 'd1' }])
    expect(fake.openSession).toHaveBeenCalledWith(session)
  })

  it('shows the empty state when no documents are found', async () => {
    const fake = fakeHost({
      mobile_home_device_docs_access: () => granted,
      mobile_home_list_device_docs: () => [],
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-open'))
    expect(byTestId('home-device-docs-empty')).not.toBeNull()
  })

  it('goes back to the offer when the access was turned off meanwhile', async () => {
    let state = granted
    const fake = fakeHost({
      mobile_home_device_docs_access: () => state,
      mobile_home_list_device_docs: () => {
        state = offered
        throw { code: 'PERMISSION_DENIED', messageKey: 'mobile.fs.permissionDenied' }
      },
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-open'))
    expect(byTestId('home-device-docs')).toBeNull()
    expect(byTestId('home-device-docs-offer')).not.toBeNull()
  })

  it('a failed listing offers to search again', async () => {
    let fail = true
    const fake = fakeHost({
      mobile_home_device_docs_access: () => granted,
      mobile_home_list_device_docs: () => {
        if (fail) throw { code: 'INTERNAL_ERROR', messageKey: 'mobile.home.failed' }
        return DOCS
      },
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-open'))
    expect(byTestId('home-device-docs-failed')).not.toBeNull()
    fail = false
    await click(byTestId('home-device-docs-retry'))
    expect(byTestId('home-device-docs-count')?.textContent).toBe('문서 4개')
  })

  it('draws long lists a page at a time without leaving any out', async () => {
    const many: DeviceDoc[] = Array.from({ length: 450 }, (_, i) => ({
      id: `m${i}`,
      name: `문서${i}.pdf`,
      format: 'pdf',
      modifiedAt: 1000 - i,
    }))
    const fake = fakeHost({
      mobile_home_device_docs_access: () => granted,
      mobile_home_list_device_docs: () => many,
    })
    render(<FoldersTab host={fake.host} />)
    await flush()
    await click(byTestId('home-device-docs-open'))
    const count = () => document.body.querySelectorAll('[data-testid^="home-device-doc-m"]').length
    expect(count()).toBe(200)
    await click(byTestId('home-device-docs-more'))
    expect(count()).toBe(400)
    await click(byTestId('home-device-docs-more'))
    expect(count()).toBe(450)
    expect(byTestId('home-device-docs-more')).toBeNull()
  })
})

describe('device documents model', () => {
  it('sorts newest first, unknown times last', () => {
    const docs: DeviceDoc[] = [
      { id: 'a', name: 'a.pdf', format: 'pdf' },
      { id: 'b', name: 'b.pdf', format: 'pdf', modifiedAt: 5 },
      { id: 'c', name: 'c.pdf', format: 'pdf', modifiedAt: 9 },
    ]
    expect(newestFirst(docs).map((d) => d.id)).toEqual(['c', 'b', 'a'])
  })

  it('keeps only kinds that are present, all first', () => {
    expect(presentKinds(DOCS)).toEqual(['all', 'hwp', 'excel', 'pdf', 'other'])
    expect(presentKinds([])).toEqual(['all'])
  })

  it('matches every word of the query against the name and folder, any case', () => {
    expect(filterDeviceDocs(DOCS, 'all', 'DOCUMENTS 예산').map((d) => d.id)).toEqual(['d2'])
    expect(filterDeviceDocs(DOCS, 'hwp', '').map((d) => d.id)).toEqual(['d1'])
    expect(filterDeviceDocs(DOCS, 'all', '  ')).toHaveLength(4)
  })
})
