// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  MobileCommandError,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { createTextChunkSource, detectTextChunkHeader } from '@genoffice/mobile-bridge/html'
import { ChunkedTextViewer } from '../src/renderer/editors/ChunkedTextViewer'
import { markdownEditorKind } from '../src/renderer/editors/markdownKind'
import { LARGE_MARKDOWN_PREVIEW_CHARS } from '../src/renderer/editors/markdownLimits'
import {
  isVisuallyEmptyText,
  MarkdownMobileEditor,
} from '../src/renderer/editors/MarkdownMobileEditor'
import { incomingErrorKey } from '../src/renderer/home/incoming'
import { translateMobile } from '../src/renderer/i18n'
import type { EditorHost } from '../src/renderer/editors/editorKind'

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

function makeSession(overrides: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 'md-resilience-1',
    docKey: 'mdres001',
    name: 'note.md',
    ext: 'md',
    format: 'md',
    writable: true,
    ephemeral: false,
    uriHint: 'content://docs/note.md',
    ...overrides,
  }
}

function mockClient(handler: (command: string, args?: Record<string, unknown>) => unknown) {
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      return handler(command, args) as T
    },
    async listen() {
      return () => {}
    },
  }
  return createMobileClient(transport)
}

function stubHost(client: ReturnType<typeof createMobileClient>): EditorHost {
  return {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: () => {},
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
}

const roots: Array<{ root: ReturnType<typeof createRoot>; div: HTMLElement }> = []

function mount(element: React.JSX.Element): HTMLElement {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  act(() => {
    root.render(element)
  })
  roots.push({ root, div })
  return div
}

afterEach(() => {
  while (roots.length > 0) {
    const entry = roots.pop()!
    act(() => {
      entry.root.unmount()
    })
    entry.div.remove()
  }
  vi.restoreAllMocks()
})

describe('Markdown/TXT resilience against black screen and silent open failures', () => {
  it('treats empty, whitespace, NUL-only, and zero-width text as visually empty', () => {
    expect(isVisuallyEmptyText('')).toBe(true)
    expect(isVisuallyEmptyText('   \t\r\n  ')).toBe(true)
    expect(isVisuallyEmptyText('\0\0\0\0\0\0\0\0')).toBe(true)
    expect(isVisuallyEmptyText('\uFEFF\u200B\u200C\u200D')).toBe(true)
    expect(isVisuallyEmptyText('\0a\0')).toBe(false)
    expect(isVisuallyEmptyText('한글')).toBe(false)
  })

  it('shows the empty-document notice for a NUL-only file instead of a blank screen', () => {
    const div = mount(
      <MarkdownMobileEditor
        value={'\0'.repeat(16)}
        mode="view"
        isPlainText
        onChange={() => {}}
        emptyText={translateMobile('ko', 'markdownEmptyDocument')}
      />,
    )
    expect(div.querySelector('[data-testid="markdown-empty"]')?.textContent).toBe(
      translateMobile('ko', 'markdownEmptyDocument'),
    )
  })

  it('opens large text files in read-only chunked mode via byte-range IPC and shares original bytes', async () => {
    const body = 'HEAD-LINE\n' + '가나다라마바사아자차\n'.repeat(25_000) + 'TAIL-MARKER\n'
    const fullBytes = new TextEncoder().encode(body)
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []

    const client = mockClient((command, args) => {
      calls.push({ command, args })
      if (command === 'mobile_text_probe') {
        return {
          totalBytes: fullBytes.byteLength,
          inline: false,
          bytesBase64: b64(fullBytes.subarray(0, 64 * 1024)),
        }
      }
      if (command === 'mobile_text_read_range') {
        const offset = Number(args?.offset ?? 0)
        const length = Number(args?.length ?? 0)
        return {
          offset,
          totalBytes: fullBytes.byteLength,
          bytesBase64: b64(
            fullBytes.subarray(offset, Math.min(fullBytes.byteLength, offset + length)),
          ),
        }
      }
      if (command === 'mobile_share_file') {
        return { ok: true }
      }
      throw new Error(`unexpected ${command}`)
    })

    const session = makeSession({ name: 'huge.txt', format: 'txt', ext: 'txt' })
    const opened = await markdownEditorKind.open({
      session,
      client,
      isUntitled: false,
      lang: 'ko',
    })
    expect(opened.noticeKey).toBe('webLargeTextChunkedNotice')

    const doc = opened.start(stubHost(client))
    expect(doc.editable).toBe(false)
    expect(doc.aiAvailable).toBe(false)

    await doc.share({
      session,
      dirty: false,
      isUntitled: false,
      encrypted: false,
      distribution: false,
      trackingDropped: false,
    })
    const shareCall = calls.find((c) => c.command === 'mobile_share_file')
    expect(shareCall?.args).toEqual({
      sessionId: session.sessionId,
      mode: 'original',
      bytesBase64: null,
      suggestedName: 'huge.txt',
    })
  })

  it('virtualizes ChunkedTextViewer DOM so only nearby chunks stay mounted and tail chunks load on scroll', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      bottom: 400,
      right: 360,
      width: 360,
      height: 400,
      toJSON: () => ({}),
    })
    const chunkSize = 1024
    const totalChunks = 60
    const text = Array.from(
      { length: totalChunks },
      (_, i) => `CHUNK-${String(i).padStart(3, '0')}:${'x'.repeat(chunkSize - 11)}\n`,
    ).join('')
    const fullBytes = new TextEncoder().encode(text)
    const header = detectTextChunkHeader(fullBytes.subarray(0, 4096), fullBytes.byteLength)
    const source = createTextChunkSource({
      header,
      totalBytes: fullBytes.byteLength,
      chunkBytes: chunkSize,
      readRange: async (offset, length) =>
        fullBytes.subarray(offset, Math.min(fullBytes.byteLength, offset + length)),
    })

    const div = mount(
      <ChunkedTextViewer
        source={source}
        emptyText={translateMobile('ko', 'markdownEmptyDocument')}
      />,
    )

    // Flush async initial chunk fetches.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const viewport = div.querySelector('[data-testid="chunked-text-viewport"]') as HTMLDivElement
    expect(viewport).not.toBeNull()
    expect(viewport.dataset.chunked).toBe('true')
    expect(Number(viewport.dataset.chunkCount)).toBe(source.chunkCount)

    const initialSlices = div.querySelectorAll('[data-chunk-index]')
    expect(initialSlices.length).toBeGreaterThan(0)
    expect(initialSlices.length).toBeLessThan(12)
    expect(div.textContent).toContain('CHUNK-000:')
    expect(div.textContent).not.toContain('CHUNK-059:')

    // Scroll to the bottom of the virtual canvas and verify the tail chunk loads.
    const canvas = div.querySelector('.mobile-chunked-canvas') as HTMLDivElement
    const canvasHeight = Number.parseFloat(canvas.style.height)
    Object.defineProperty(viewport, 'clientHeight', { value: 800, configurable: true })
    viewport.scrollTop = Math.max(0, canvasHeight - 800)

    await act(async () => {
      viewport.dispatchEvent(new Event('scroll'))
      await new Promise((r) => setTimeout(r, 40))
      await Promise.resolve()
    })

    const tailSlices = div.querySelectorAll('[data-chunk-index]')
    expect(tailSlices.length).toBeLessThan(12)
    expect(div.textContent).toContain('CHUNK-059:')
  })

  it('shows a retry button when a chunk read fails and recovers after clicking retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let failOnce = true
    const source = {
      totalBytes: 4096,
      encoding: 'utf-8',
      utf8: true,
      chunkBytes: 1024,
      chunkCount: 2,
      async readChunk(idx: number) {
        if (idx === 0 && failOnce) {
          failOnce = false
          throw new MobileCommandError({
            code: 'INTERNAL_ERROR',
            messageKey: 'mobile.read.failed',
            detail: 'content://secret/path/file.txt',
          })
        }
        return idx === 0 ? 'RECOVERED-CHUNK-0\n' : 'CHUNK-1\n'
      },
    }

    const div = mount(
      <ChunkedTextViewer
        source={source}
        loadFailedText={translateMobile('ko', 'webChunkLoadFailed')}
        retryLabel={translateMobile('ko', 'webChunkRetry')}
      />,
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const errBox = div.querySelector('[data-chunk-error="true"]')
    expect(errBox?.textContent).toContain(translateMobile('ko', 'webChunkLoadFailed'))
    const retryBtn = div.querySelector('[data-chunk-retry="0"]') as HTMLButtonElement | null
    expect(retryBtn).not.toBeNull()

    await act(async () => {
      retryBtn!.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(div.querySelector('[data-chunk-error="true"]')).toBeNull()
    expect(div.textContent).toContain('RECOVERED-CHUNK-0')
  })

  it('notifies the user with a toast when sharing a chunked document fails and never logs URI detail', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const toasts: unknown[] = []
    const fullBytes = new TextEncoder().encode('hello\n'.repeat(60_000))
    const client = mockClient((command) => {
      if (command === 'mobile_text_probe') {
        return {
          totalBytes: fullBytes.byteLength,
          inline: false,
          bytesBase64: b64(fullBytes.subarray(0, 64 * 1024)),
        }
      }
      if (command === 'mobile_share_file') {
        throw new MobileCommandError({
          code: 'PERMISSION_DENIED',
          messageKey: 'mobile.share.failed',
          detail: 'content://private/user/secret.txt',
        })
      }
      throw new Error(`unexpected ${command}`)
    })

    const session = makeSession({ name: 'big.txt', format: 'txt', ext: 'txt' })
    const opened = await markdownEditorKind.open({
      session,
      client,
      isUntitled: false,
      lang: 'ko',
    })
    const doc = opened.start({
      ...stubHost(client),
      showToast: (t) => toasts.push(t),
    })

    await doc.share({
      session,
      dirty: false,
      isUntitled: false,
      encrypted: false,
      distribution: false,
      trackingDropped: false,
    })

    expect(toasts).toContainEqual({
      message: translateMobile('ko', 'webShareFailed'),
      tone: 'error',
    })
    const logged = errorSpy.mock.calls.flat().map(String).join(' ')
    expect(logged).toContain('PERMISSION_DENIED')
    expect(logged).not.toContain('content://private/user/secret.txt')
  })

  it('falls back to plain text preview for large inline Markdown recovery copies', () => {
    const largeMd = '# Heading\n\n' + 'a'.repeat(LARGE_MARKDOWN_PREVIEW_CHARS + 128)
    const div = mount(
      <MarkdownMobileEditor
        value={largeMd}
        mode="view"
        isPlainText={false}
        onChange={() => {}}
        emptyText={translateMobile('ko', 'markdownEmptyDocument')}
      />,
    )
    expect(div.querySelector('.mobile-plain-text-view')).not.toBeNull()
    expect(div.querySelector('.ai-md-document')).toBeNull()
  })

  it('maps incoming permission and unexpected errors without swallowing failures', () => {
    expect(incomingErrorKey(new Error('unexpected read failure'))).toBe('incomingOpenFailed')
    expect(
      incomingErrorKey(
        new MobileCommandError({ code: 'PERMISSION_DENIED', messageKey: 'mobile.perm' }),
      ),
    ).toBe('incomingUnreadable')
  })

  it('logs diagnostic details via console.error when markdownKind.open fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = mockClient((command) => {
      if (command === 'mobile_text_probe') {
        throw new MobileCommandError({
          code: 'PERMISSION_DENIED',
          messageKey: 'mobile.permission',
        })
      }
      throw new Error(`unexpected ${command}`)
    })

    await expect(
      markdownEditorKind.open({
        session: makeSession({ name: 'locked.txt', format: 'txt', ext: 'txt' }),
        client,
        isUntitled: false,
        lang: 'ko',
      }),
    ).rejects.toThrow()

    expect(errorSpy).toHaveBeenCalledWith(
      '[mobile markdown] failed to open document',
      { format: 'txt', ephemeral: false, hasRecovery: false },
      expect.stringContaining('mobile.permission'),
    )
  })
})
