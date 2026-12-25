import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { HomeFileRow, type HomeFileItem } from '../src/renderer/home/actions'
import {
  clearHomeThumbnailMemoryCache,
  paperLook,
} from '../src/renderer/home/actions/useHomeThumbnail'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []

beforeEach(() => {
  clearHomeThumbnailMemoryCache()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  while (containers.length > 0) containers.pop()?.remove()
})

function makeItem(overrides: Partial<HomeFileItem> = {}): HomeFileItem {
  return {
    key: 'recent:r1',
    name: 'proposal.hwpx',
    format: 'hwpx',
    time: 1_700_000_000_000,
    favorite: false,
    groupId: null,
    fileRef: { kind: 'recent', id: 'r1' },
    ...overrides,
  }
}

function mockThumbClient(payload: unknown) {
  const transport: MobileTransport = {
    invoke: async <T,>(cmd: string): Promise<T> => {
      if (cmd === 'mobile_home_get_thumbnail') return payload as T
      return { ok: true } as T
    },
    listen: vi.fn(async () => () => {}),
  }
  return createMobileClient(transport)
}

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10))
  })
}

/** 136×176 RGBA of white paper, inked `across` columns wide on rows `from` to `to`. */
function paper(from = 0, to = 0, { across = 136, ink = 0 } = {}): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(136 * 176 * 4).fill(255)
  for (let y = from; y < to; y += 1) {
    for (let x = 0; x < across; x += 1) pixels.fill(ink, (y * 136 + x) * 4, (y * 136 + x) * 4 + 3)
  }
  return pixels
}
const NEAR_EMPTY = paper(8, 10, { across: 60 })

/** Stands in for the decoder and canvas jsdom lacks: every picture decodes to `pixels`. */
function stubPicture(pixels: Uint8ClampedArray) {
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null
      naturalWidth = 724
      naturalHeight = 1024
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        fillRect: () => {},
        drawImage: () => {},
        getImageData: () => ({ data: pixels }),
      }) as unknown as null,
  )
}

async function renderImageRow(view: 'list' | 'grid') {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  const client = mockThumbClient({ kind: 'image', mime: 'image/png', dataBase64: 'iVBORw0KGgo=' })
  act(() => {
    createRoot(container).render(
      <MobileLocaleProvider lang="ko">
        <ul className="mobile-doc-list" data-view={view}>
          <HomeFileRow
            item={makeItem()}
            client={client}
            selecting={false}
            selected={false}
            onOpen={() => {}}
            onToggleSelect={() => {}}
            onStartSelect={() => {}}
            onOpenMenu={() => {}}
          />
        </ul>
      </MobileLocaleProvider>,
    )
  })
  await flushMicrotasks()
  return container.querySelector('[data-testid="home-file-thumb-recent:r1"]')!
}

describe('previews that show nothing', () => {
  it('tells blank paper, a near-empty page and an ordinary one apart', () => {
    expect(paperLook(paper(), 136)).toBe('blank')
    // compression noise is not content
    expect(paperLook(paper(0, 176, { ink: 252 }), 136)).toBe('blank')
    expect(paperLook(NEAR_EMPTY, 136)).toBe('faint')
    expect(paperLook(paper(8, 48), 136)).toBe('clear')
    // a dark cover is no paper at all
    expect(paperLook(paper(0, 176), 136)).toBe('clear')
  })

  it('shows the format icon for a blank preview, as for a file without one', async () => {
    stubPicture(paper())
    const thumb = await renderImageRow('grid')
    expect(thumb.getAttribute('data-thumb-kind')).toBe('none')
    expect(thumb.querySelector('img.home-act-thumb-img')).toBeNull()
    expect(thumb.querySelector('svg, img')).not.toBeNull()
  })

  it('keeps a near-empty page for the grid and gives the list its icon', async () => {
    stubPicture(NEAR_EMPTY)
    const thumb = await renderImageRow('list')
    expect(thumb.getAttribute('data-thumb-kind')).toBe('image')
    expect(thumb.getAttribute('data-thumb-faint')).toBe('true')
    expect(thumb.querySelector('.home-act-thumb-img')).not.toBeNull()
    expect(thumb.querySelector('.home-act-thumb-list-fallback')).not.toBeNull()
  })

  it('leaves an ordinary page as it was', async () => {
    stubPicture(paper(8, 48))
    const thumb = await renderImageRow('list')
    expect(thumb.getAttribute('data-thumb-faint')).toBeNull()
    expect(thumb.querySelector('.home-act-thumb-img')).not.toBeNull()
    expect(thumb.querySelector('.home-act-thumb-list-fallback')).toBeNull()
  })
})

describe('home file row document thumbnails', () => {
  it('renders the fallback format icon when no client is provided', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    containers.push(container)

    act(() => {
      createRoot(container).render(
        <MobileLocaleProvider lang="ko">
          <ul>
            <HomeFileRow
              item={makeItem()}
              selecting={false}
              selected={false}
              onOpen={() => {}}
              onToggleSelect={() => {}}
              onStartSelect={() => {}}
              onOpenMenu={() => {}}
            />
          </ul>
        </MobileLocaleProvider>,
      )
    })

    const thumb = container.querySelector('[data-testid="home-file-thumb-recent:r1"]')
    expect(thumb?.getAttribute('data-thumb-kind')).toBe('none')
    expect(container.querySelector('.home-act-thumb-img')).toBeNull()
  })

  it('renders an image thumbnail with format badge when backend returns an image payload', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    containers.push(container)
    const client = mockThumbClient({
      kind: 'image',
      mime: 'image/png',
      dataBase64: 'iVBORw0KGgo=',
    })

    act(() => {
      createRoot(container).render(
        <MobileLocaleProvider lang="ko">
          <ul className="mobile-doc-list" data-view="grid">
            <HomeFileRow
              item={makeItem()}
              client={client}
              selecting={false}
              selected={false}
              onOpen={() => {}}
              onToggleSelect={() => {}}
              onStartSelect={() => {}}
              onOpenMenu={() => {}}
            />
          </ul>
        </MobileLocaleProvider>,
      )
    })

    await flushMicrotasks()
    const thumb = container.querySelector('[data-testid="home-file-thumb-recent:r1"]')
    expect(thumb?.getAttribute('data-thumb-kind')).toBe('image')
    const img = container.querySelector<HTMLImageElement>('.home-act-thumb-img')
    expect(img?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(container.querySelector('.home-act-thumb-badge')?.textContent).toBe('HWPX')
  })

  it('renders a paper text card when backend returns a text snippet payload', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    containers.push(container)
    const client = mockThumbClient({
      kind: 'text',
      title: 'Meeting Notes',
      snippet: 'Agenda items for next sprint.',
    })

    act(() => {
      createRoot(container).render(
        <MobileLocaleProvider lang="ko">
          <ul className="mobile-doc-list" data-view="grid">
            <HomeFileRow
              item={makeItem({ key: 'recent:md1', name: 'notes.md', format: 'md' })}
              client={client}
              selecting={false}
              selected={false}
              onOpen={() => {}}
              onToggleSelect={() => {}}
              onStartSelect={() => {}}
              onOpenMenu={() => {}}
            />
          </ul>
        </MobileLocaleProvider>,
      )
    })

    await flushMicrotasks()
    const thumb = container.querySelector('[data-testid="home-file-thumb-recent:md1"]')
    expect(thumb?.getAttribute('data-thumb-kind')).toBe('text')
    expect(container.querySelector('.home-act-thumb-title')?.textContent).toBe('Meeting Notes')
    expect(container.querySelector('.home-act-thumb-snippet')?.textContent).toBe(
      'Agenda items for next sprint.',
    )
  })
})
