// HOME-T10: the T6 app layer inside the whole app (spec 3.8–3.10, 3.12–3.14, 4).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { LANGS } from '@genoffice/i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseDocx } from '@genoffice/docx-engine'
import type { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import {
  createMobileClient,
  type MobileAiSettingsSnapshot,
  type MobileAppPrefs,
  type MobileChatGptStatus,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../src/renderer/App'
import { resetHomeRuntimeForTest } from '../src/renderer/home/homeRuntime'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
import { ReceiveScreen } from '../src/renderer/home/layer/ReceiveScreen'
import { tipAnchor } from '../src/renderer/home/layer/tipModel'
import {
  providePdfToolsLink,
  type PdfToolFlowProps,
  type PdfToolsLink,
} from '../src/renderer/home/pdfToolsLink'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { pressOpenFile } from './helpers/homeEntry'

// Pin the registry to the kinds exercised by these app-layer tests.
vi.mock('../src/renderer/editors/registry', async () => {
  const { hwpEditorKind } = await import('../src/renderer/editors/hwpKind')
  const { markdownEditorKind } = await import('../src/renderer/editors/markdownKind')
  const { docxEditorKind } = await import('../src/renderer/editors/docx/docxKind')
  const { htmlEditorKind } = await import('../src/renderer/editors/html/kind')
  const kinds = [hwpEditorKind, markdownEditorKind, docxEditorKind, htmlEditorKind]
  return {
    EDITOR_KINDS: kinds,
    findEditorKind: (format: string) =>
      kinds.find((kind) => (kind.formats as readonly string[]).includes(format)) ?? null,
    openableExtensions: () => kinds.flatMap((kind) => kind.openExtensions),
  }
})

vi.mock('../src/renderer/editors/docx/read/parseOffThread', async () => {
  const { parseDocxForRead } = await import('../src/renderer/editors/docx/read/parse')
  return {
    parseDocxOffThread: (bytes: Uint8Array) => ({
      result: parseDocxForRead(bytes).then((parsed) => ({ parsed })),
      dispose() {},
    }),
  }
})

vi.mock('../src/renderer/editors/docx/page/PageView', () => ({
  default: ({ savedBytes }: { savedBytes: Uint8Array | null }) => (
    <div data-testid="docx-page-view" data-saved={savedBytes !== null} />
  ),
}))

type Call = { command: string; args?: Record<string, unknown> }

interface MockOptions {
  readonly prefs?: Partial<MobileAppPrefs>
  readonly pendingIntent?: MobileDocSession | null
  readonly batch?: unknown
  readonly appInfo?: unknown
  readonly linkFolder?: () => unknown
  /** Whole-device documents: the state read on mount, and the one after the settings page. */
  readonly deviceDocs?: { readonly supported: boolean; readonly granted: boolean }
  readonly deviceDocsAfterRequest?: { readonly supported: boolean; readonly granted: boolean }
  readonly incomingSessions?: Record<string, MobileDocSession>
  readonly pickedDocument?: MobileDocSession
  readonly savedDocument?: MobileDocSession
  readonly docBytes?: Uint8Array
  readonly interruptedSafWrite?: boolean
  /** What `mobile_app_update_check` answers (default: no answer, read as unknown). */
  readonly updateCheck?: unknown
}

function makeMockTransport(options: MockOptions = {}): {
  transport: MobileTransport
  calls: Call[]
} {
  const calls: Call[] = []
  let prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: false,
    ...options.prefs,
  }
  const aiSettings: MobileAiSettingsSnapshot = {
    selectedProvider: 'auto',
    modelByProvider: {},
    configuredProviders: {},
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
  }
  const chatgptStatus: MobileChatGptStatus = { state: 'hidden' }
  let pendingIntent = options.pendingIntent ?? null
  let batch = options.batch ?? null

  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      switch (command) {
        case 'mobile_get_app_prefs':
          return prefs as T
        case 'mobile_home_interrupted_saf_write':
          return (options.interruptedSafWrite ?? false) as T
        case 'mobile_set_app_prefs':
          prefs = { ...prefs, ...(args as Partial<MobileAppPrefs>) }
          return prefs as T
        case 'mobile_get_ai_settings':
        case 'mobile_set_ai_settings':
          return aiSettings as T
        case 'mobile_chatgpt_status':
          return chatgptStatus as T
        case 'mobile_list_recent_docs':
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_pick_open_file':
          return options.pickedDocument as T
        case 'mobile_save_as_file_bytes':
          return options.savedDocument as T
        case 'mobile_consume_pending_open_intent': {
          const next = pendingIntent
          pendingIntent = null
          return next as T
        }
        case 'mobile_home_take_incoming': {
          const next = batch
          batch = null
          return next as T
        }
        case 'mobile_home_open_incoming_entry': {
          const session = options.incomingSessions?.[String(args?.entryId)]
          if (!session) throw { code: 'INVALID_ARGUMENT', messageKey: 'mobile.format.notOpenable' }
          return session as T
        }
        case 'mobile_home_app_info':
          return (options.appInfo ?? { ok: true }) as T
        case 'mobile_app_update_check':
          return (options.updateCheck ?? { ok: true }) as T
        case 'mobile_home_device_docs_access':
          return (options.deviceDocs ?? { ok: true }) as T
        case 'mobile_home_request_device_docs_access':
          return (options.deviceDocsAfterRequest ?? options.deviceDocs ?? { ok: true }) as T
        case 'mobile_home_link_folder':
          if (!options.linkFolder) throw { code: 'USER_CANCELLED', messageKey: 'cancelled' }
          return options.linkFolder() as T
        case 'mobile_create_untitled_session': {
          const format = args?.format ?? 'md'
          return {
            sessionId: 'untitled-1',
            docKey: 'untitled-abc',
            name: `Untitled.${format}`,
            ext: format,
            format,
            writable: false,
            ephemeral: false,
          } as T
        }
        case 'mobile_read_file_bytes':
          return {
            bytesBase64: (options.docBytes
              ? Buffer.from(options.docBytes)
              : Buffer.from('# Shared\nBody.', 'utf8')
            ).toString('base64'),
          } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return { transport, calls }
}

const roots: Root[] = []
const containers: HTMLElement[] = []

function resetPdfToolsLink() {
  // the link has no "remove"; tests put back the state before T3 provides it
  providePdfToolsLink(null as unknown as PdfToolsLink)
}

beforeEach(() => {
  resetHomePrefsForTest()
  resetHomeRuntimeForTest()
  resetIncomingForTest()
  resetPdfToolsLink()
})

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  for (const container of containers.splice(0)) container.remove()
  resetPdfToolsLink()
})

async function wait(ms = 120) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

async function renderApp(options?: MockOptions) {
  const { transport, calls } = makeMockTransport(options)
  const client = createMobileClient(transport)
  const div = document.createElement('div')
  document.body.appendChild(div)
  containers.push(div)
  const root = createRoot(div)
  roots.push(root)
  await act(async () => {
    root.render(<MobileApp client={client} />)
  })
  await wait()
  return { div, calls }
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await wait()
}

function q(div: ParentNode, testId: string): HTMLElement | null {
  return div.querySelector(`[data-testid="${testId}"]`)
}

it.each([true, false])(
  'shows the SAF backup notice only when the native check reports one (%s)',
  async (interruptedSafWrite) => {
    const { div, calls } = await renderApp({ interruptedSafWrite })
    expect(
      calls.filter(({ command }) => command === 'mobile_home_interrupted_saf_write'),
    ).toHaveLength(1)
    expect(Boolean(q(div, 'home-saf-recovery'))).toBe(interruptedSafWrite)
  },
)

function prefWrites(calls: Call[], key: string): unknown[] {
  return calls
    .filter((call) => call.command === 'mobile_set_app_prefs' && call.args && key in call.args)
    .map((call) => call.args?.[key])
}

const MD_DOC: MobileDocSession = {
  sessionId: 'doc-1',
  docKey: 'key-doc-1',
  name: 'notes.md',
  ext: 'md',
  format: 'md',
  writable: true,
  ephemeral: false,
  uriHint: 'content://notes.md',
}

const SHARED_DOC: MobileDocSession = {
  sessionId: 'ext-1',
  docKey: 'untitled-share-1',
  name: 'shared.md',
  ext: 'md',
  format: 'md',
  writable: false,
  ephemeral: true,
}

const SHARED_WORD: MobileDocSession = {
  ...SHARED_DOC,
  name: 'University form.docx',
  format: 'docx',
  ext: 'docx',
}

async function wordForm(protectedForm: boolean): Promise<Uint8Array> {
  const specimen = await readFile(
    resolve(__dirname, '../../../packages/docx2hwp/tests/fixtures/notice.docx'),
  )
  const zip = await JSZip.loadAsync(specimen)
  const document = (await zip.file('word/document.xml')!.async('string')).replace(
    '<w:body>',
    '<w:body><w:p><w:r><w:t>University form </w:t></w:r><w:sdt>' +
      '<w:sdtPr><w14:checkbox><w14:checked w14:val="0"/></w14:checkbox></w:sdtPr>' +
      '<w:sdtContent><w:r><w:t>&#x2610;</w:t></w:r></w:sdtContent></w:sdt></w:p>',
  )
  zip.file('word/document.xml', document)
  if (protectedForm) {
    zip.file(
      'word/settings.xml',
      '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:documentProtection w:edit="forms" w:enforcement="1"/></w:settings>',
    )
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

describe('asking before a file opens in an editor that is off', () => {
  it('[Turn on and open] saves the editor on and opens the file', async () => {
    const { div, calls } = await renderApp({
      prefs: { editorsOff: ['markdown'] },
      pendingIntent: MD_DOC,
    })
    const dialog = q(div, 'home-run-editor-off')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('마크다운 편집기가 꺼져 있어요')
    expect(div.querySelector('[data-editor="markdown"]')).toBeNull()

    await click(q(div, 'home-run-editor-off-ok'))
    expect(prefWrites(calls, 'editorsOff')).toEqual([[]])
    expect(q(div, 'home-run-editor-off')).toBeNull()
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
  })

  it('[Cancel] leaves the file closed and the editor off', async () => {
    const { div, calls } = await renderApp({
      prefs: { editorsOff: ['markdown'] },
      pendingIntent: MD_DOC,
    })
    await click(q(div, 'home-run-editor-off-cancel'))
    expect(q(div, 'home-run-editor-off')).toBeNull()
    expect(div.querySelector('[data-editor="markdown"]')).toBeNull()
    expect(q(div, 'mobile-home-screen')).not.toBeNull()
    expect(prefWrites(calls, 'editorsOff')).toEqual([])
  })
})

describe('editing received documents', () => {
  it.each([
    ['md', 'markdown-editor-textarea', '# Edited Markdown'],
    ['txt', 'markdown-editor-textarea', 'Edited plain text'],
    ['html', 'web-html-source', '<h1>Edited HTML</h1>'],
  ] as const)(
    'edits a received %s and saves the original format to a new file',
    async (format, editorId, edited) => {
      const source = { ...SHARED_DOC, format, ext: format, name: `received.${format}` }
      const savedDocument = {
        ...source,
        sessionId: 'saved-text',
        docKey: 'saved-text-key',
        name: `saved.${format}`,
        writable: true,
        ephemeral: false,
      }
      const { div, calls } = await renderApp({
        pickedDocument: source,
        savedDocument,
        docBytes: new TextEncoder().encode(format === 'html' ? '<h1>Original</h1>' : 'Original'),
      })
      await pressOpenFile(div, click)
      await vi.waitFor(
        async () => {
          await wait(0)
          expect(q(div, 'editor-header')?.textContent).toContain(source.name)
        },
        { timeout: 6500 },
      )
      if (format === 'html') {
        await click(q(div, 'editor-more-btn'))
        await click(q(div, 'editor-more-webHtmlShowSource'))
      }
      await click(q(div, 'editor-mode-toggle'))
      const textarea = q(div, editorId) as HTMLTextAreaElement
      expect(textarea?.readOnly).toBe(false)
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
          textarea,
          edited,
        )
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await click(q(div, 'editor-save-btn'))
      const save = calls.find((call) => call.command === 'mobile_save_as_file_bytes')
      expect(save?.args).toMatchObject({
        sessionId: source.sessionId,
        suggestedName: source.name,
        format,
      })
      expect(Buffer.from(String(save?.args?.bytesBase64), 'base64').toString('utf8')).toBe(edited)
      expect(calls.some((call) => call.command === 'mobile_save_file_bytes')).toBe(false)
      expect(q(div, 'editor-header')?.textContent).toContain(savedDocument.name)
    },
    10000,
  )

  it('opens received Markdown in normal edit mode and only announces Save As once', async () => {
    const { div, calls } = await renderApp({ pendingIntent: SHARED_DOC })
    expect(q(div, 'home-run-readonly-strip')).toBeNull()
    await click(q(div, 'editor-mode-toggle'))
    expect(div.querySelector('[data-editor="markdown"]')?.getAttribute('data-mode')).toBe('edit')
    expect(q(div, 'mobile-toast')?.textContent).toBe(translateMobile('ko', 'homeRunSaveAsReceived'))
    const firstToast = q(div, 'mobile-toast')
    await click(q(div, 'editor-mode-toggle'))
    await click(q(div, 'editor-mode-toggle'))
    expect(q(div, 'mobile-toast')).toBe(firstToast)
    expect(calls.some((c) => c.command === 'mobile_create_untitled_session')).toBe(false)
  })

  it('does not show the Save As notice for a writable document', async () => {
    const { div } = await renderApp({ pendingIntent: MD_DOC })
    await click(q(div, 'editor-mode-toggle'))
    expect(q(div, 'mobile-toast')).toBeNull()
  })

  it.each([true, false])(
    'shows Word forms protection below the header (writable=%s)',
    async (writable) => {
      const { div, calls } = await renderApp({
        pickedDocument: {
          ...SHARED_WORD,
          sessionId: `word-form-${writable}`,
          writable,
          ephemeral: !writable,
        },
        docBytes: await wordForm(true),
      })
      await pressOpenFile(div, click)
      expect(calls.some((call) => call.command === 'mobile_pick_open_file')).toBe(true)
      await vi.waitFor(
        async () => {
          await wait(0)
          expect(
            q(div, 'editor-notice-banner')?.textContent ?? '',
            div.textContent?.slice(0, 280),
          ).toContain(translateMobile('ko', 'docxReadProtected'))
        },
        // Reading the form document takes about 8 s on a loaded CI runner.
        { timeout: 30000 },
      )
      expect(q(div, 'editor-header')?.nextElementSibling).toBe(q(div, 'editor-notice-banner'))
      expect(q(div, 'editor-mode-toggle')).toBeNull()
      expect(q(div, 'home-run-strip-copy')).toBeNull()
    },
    40000,
  )

  it('edits a received Word file and returns to the saved page view from Done', async () => {
    const waitForWord = { timeout: 30000 }
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (value: string) => value })
    try {
      const savedDocument: MobileDocSession = {
        ...SHARED_WORD,
        sessionId: 'word-saved',
        docKey: 'word-saved-key',
        name: 'Saved university form.docx',
        writable: true,
        ephemeral: false,
      }
      const { div, calls } = await renderApp({
        pendingIntent: SHARED_WORD,
        docBytes: await wordForm(false),
        savedDocument,
      })
      await vi.waitFor(async () => {
        await wait(0)
        expect(q(div, 'editor-mode-toggle')).not.toBeNull()
        expect(q(div, 'docx-page-view')?.getAttribute('data-saved')).toBe('false')
      }, waitForWord)
      expect(q(div, 'home-run-readonly-strip')).toBeNull()
      await click(q(div, 'editor-mode-toggle'))
      expect(q(div, 'docx-page-view')).toBeNull()
      expect(q(div, 'mobile-toast')?.textContent).toBe(
        translateMobile('ko', 'homeRunSaveAsReceived'),
      )
      const editor = await vi.waitFor(async () => {
        await wait(0)
        const view = div.querySelector<HTMLElement & { editor: Editor }>(
          '.ProseMirror[contenteditable="true"]',
        )
        expect(view?.textContent).toContain('University form')
        return view!.editor
      }, waitForWord)
      const addedText = 'Added on mobile. '
      await act(async () => {
        expect(editor.commands.insertContentAt(1, addedText)).toBe(true)
      })
      expect(q(div, 'editor-save-btn')?.getAttribute('data-state')).toBe('dirty')
      await click(q(div, 'editor-mode-toggle'))
      await vi.waitFor(async () => {
        await wait(0)
        expect(q(div, 'editor-header')?.textContent).toContain(savedDocument.name)
      }, waitForWord)
      const save = calls.find((call) => call.command === 'mobile_save_as_file_bytes')
      expect(save?.args).toMatchObject({
        sessionId: SHARED_WORD.sessionId,
        suggestedName: SHARED_WORD.name,
        format: 'docx',
      })
      const bytes = new Uint8Array(Buffer.from(String(save?.args?.bytesBase64), 'base64'))
      const reopened = await parseDocx(bytes)
      expect(
        reopened.blocks
          .flatMap((block) => block.runs ?? [])
          .map((run) => run.text)
          .join(''),
      ).toContain(addedText)
      expect(calls.some((call) => call.command === 'mobile_save_file_bytes')).toBe(false)
      expect(calls.some((call) => call.command === 'mobile_create_untitled_session')).toBe(false)
      expect(q(div, 'docx-page-view')?.getAttribute('data-saved')).toBe('true')
    } finally {
      canvas.mockRestore()
      vi.unstubAllGlobals()
    }
  }, 45000)
})

const PICTURES = {
  id: 'batch-1',
  entries: [
    { id: 'p1', name: 'one.jpg', mime: 'image/jpeg', isPicture: true, sizeBytes: 10 },
    { id: 'p2', name: 'two.png', mime: 'image/png', isPicture: true, sizeBytes: 20 },
  ],
}

function fakeLink(seen: PdfToolFlowProps[]): PdfToolsLink {
  return {
    Flow: (props: PdfToolFlowProps) => {
      seen.push(props)
      return <div data-testid="fake-tool-flow">{props.start.kind}</div>
    },
  }
}

describe('the receive screen', () => {
  it('removes a received row from the list without invoking file deletion', async () => {
    const { transport, calls } = makeMockTransport()
    const div = document.createElement('div')
    document.body.appendChild(div)
    containers.push(div)
    const root = createRoot(div)
    roots.push(root)
    const showToast = vi.fn()
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ReceiveScreen
            batch={PICTURES}
            host={{
              client: createMobileClient(transport),
              openSession: vi.fn(),
              createNew: vi.fn(),
              refreshHome: vi.fn(),
              openSettings: vi.fn(),
              showToast,
            }}
            onClose={vi.fn()}
          />
        </MobileLocaleProvider>,
      )
    })
    await click(q(div, 'home-file-row-more-incoming:batch-1:p1'))
    await click(q(div, 'home-act-menu-removeFromList'))
    expect(q(div, 'home-run-receive-list')?.textContent).not.toContain('one.jpg')
    expect(q(div, 'home-run-receive-list')?.textContent).toContain('two.png')
    expect(calls.some(({ command }) => command === 'mobile_home_delete')).toBe(false)
    expect(showToast).toHaveBeenCalledWith('원본은 파일을 보낸 앱이나 파일 관리자에서 지워 주세요.')
  })

  it('lists a received batch and offers [Make PDF] only once T3 has linked its tools', async () => {
    const { div } = await renderApp({ batch: PICTURES })
    const screen = q(div, 'home-run-receive')
    expect(screen).not.toBeNull()
    expect(screen?.textContent).toContain('one.jpg')
    expect(screen?.textContent).toContain('two.png')
    expect(q(div, 'home-run-receive-imagesToPdf')).toBeNull()
    expect(q(div, 'home-run-receive-not-openable')?.textContent).toContain('열 수 없습니다')

    const seen: PdfToolFlowProps[] = []
    await act(async () => providePdfToolsLink(fakeLink(seen)))
    await wait()
    await click(q(div, 'home-run-receive-imagesToPdf'))
    expect(q(div, 'fake-tool-flow')?.textContent).toBe('imagesToPdf')
    const start = seen[seen.length - 1]?.start
    expect(start?.kind === 'imagesToPdf' ? start.inputs.map((i) => i.name) : []).toEqual([
      'one.jpg',
      'two.png',
    ])
  })

  it('with PDF tools off says so and [Turn on and continue] brings the button', async () => {
    providePdfToolsLink(fakeLink([]))
    const { div, calls } = await renderApp({
      prefs: { editorsOff: ['pdfTools'] },
      batch: PICTURES,
    })
    expect(q(div, 'home-run-receive-imagesToPdf')).toBeNull()
    expect(q(div, 'home-run-receive-off')?.textContent).toContain('PDF 도구가 꺼져 있어요')
    await click(q(div, 'home-run-receive-pdf-on'))
    expect(prefWrites(calls, 'editorsOff')).toEqual([[]])
    expect(q(div, 'home-run-receive-off')).toBeNull()
    expect(q(div, 'home-run-receive-imagesToPdf')).not.toBeNull()
  })

  it('opens a document of a mixed batch with [Open] and closes the screen', async () => {
    providePdfToolsLink(fakeLink([]))
    const { div, calls } = await renderApp({
      batch: {
        id: 'batch-2',
        entries: [
          { id: 'f1', name: 'paper.pdf', mime: 'application/pdf', format: 'pdf', isPicture: false },
          { id: 'f2', name: 'memo.md', mime: 'text/markdown', format: 'md', isPicture: false },
        ],
      },
      incomingSessions: { f2: { ...SHARED_DOC, sessionId: 'in-2', name: 'memo.md' } },
    })
    expect(q(div, 'home-run-receive-merge')).toBeNull()
    expect(q(div, 'home-run-receive-open-incoming:batch-2:f1')).toBeNull()
    await click(q(div, 'home-run-receive-open-incoming:batch-2:f2'))
    expect(
      calls.some(
        (c) =>
          c.command === 'mobile_home_open_incoming_entry' &&
          c.args?.batchId === 'batch-2' &&
          c.args?.entryId === 'f2',
      ),
    ).toBe(true)
    expect(q(div, 'home-run-receive')).toBeNull()
    expect(div.querySelector('[data-editor="markdown"]')).not.toBeNull()
    expect(q(div, 'editor-mode-toggle')).not.toBeNull()
  })
})

describe('the first-run guide', () => {
  it('waits for a receive screen opened at start-up and shows once it closes', async () => {
    const { div } = await renderApp({ prefs: { firstRunDone: false }, batch: PICTURES })
    expect(q(div, 'home-run-receive')).not.toBeNull()
    expect(q(div, 'home-run-first')).toBeNull()
    await click(q(div, 'home-run-receive-close'))
    expect(q(div, 'home-run-receive')).toBeNull()
    expect(q(div, 'home-run-first')).not.toBeNull()
  })

  it('lets a document received at start-up open first and shows on the next home', async () => {
    const { div } = await renderApp({ prefs: { firstRunDone: false }, pendingIntent: SHARED_DOC })
    expect(q(div, 'editor-header')).not.toBeNull()
    expect(q(div, 'home-run-first')).toBeNull()
    await click(q(div, 'editor-back-btn'))
    expect(q(div, 'mobile-home-screen')).not.toBeNull()
    expect(q(div, 'home-run-first')).not.toBeNull()
  })

  it('does not show when the settings have no such field', async () => {
    const { div } = await renderApp()
    expect(q(div, 'mobile-home-screen')).not.toBeNull()
    expect(q(div, 'home-run-first')).toBeNull()
  })

  async function toAccessPage(div: HTMLElement) {
    for (let i = 0; i < 4; i += 1) await click(q(div, 'home-run-first-next'))
  }

  function currentPage(div: HTMLElement): HTMLElement | null {
    return div.querySelector('.home-run-first-page:not([inert])')
  }

  it('turns through five pages and records completion only when the guide is dismissed', async () => {
    const { div, calls } = await renderApp({ prefs: { firstRunDone: false } })
    const overlay = q(div, 'home-run-first')
    expect(overlay).not.toBeNull()
    expect(overlay?.getAttribute('data-step')).toBe('welcome')
    expect(q(div, 'mobile-home-screen')).not.toBeNull()
    expect(currentPage(div)?.textContent).toContain(translateMobile('ko', 'homeRunIntroBody'))
    expect(document.activeElement).toBe(currentPage(div)?.querySelector('h2'))
    expect(q(div, 'home-run-first-progress')?.textContent).toBe('1 / 5')
    expect(q(div, 'home-run-first-start')).toBeNull()
    // the later pages are drawn beside it but cannot be reached
    expect(q(div, 'home-run-first-pick')?.closest('[inert]')).not.toBeNull()
    expect(overlay?.querySelectorAll('.home-run-first-page[inert]')).toHaveLength(4)

    const steps: (string | null | undefined)[] = []
    for (let i = 0; i < 4; i += 1) {
      await click(q(div, 'home-run-first-next'))
      steps.push(overlay?.getAttribute('data-step'))
      expect(document.activeElement).toBe(currentPage(div)?.querySelector('h2'))
      expect(overlay?.getAttribute('aria-labelledby')).toBe(
        currentPage(div)?.querySelector('h2')?.id,
      )
    }
    expect(steps).toEqual(['documents', 'editing', 'free', 'access'])
    expect(q(div, 'home-run-first-progress')?.textContent).toBe('5 / 5')
    expect(q(div, 'home-run-first-next')).toBeNull()
    // skip stays on the last page too (apps/mobile/DESIGN.md, first run)
    expect(q(div, 'home-run-first-skip')).not.toBeNull()
    expect(q(div, 'home-run-first-pick')?.closest('[inert]')).toBeNull()
    // a short permission page: not the full access list, which stays in Help
    expect(q(div, 'home-access-guide')).toBeNull()
    expect(q(div, 'home-run-first-device')).toBeNull()
    expect(q(div, 'home-run-first-folder')?.getAttribute('data-main')).toBe('true')
    expect(currentPage(div)?.textContent).toContain(
      translateMobile('ko', 'homeRunPermMore', {
        settings: translateMobile('ko', 'homeTabSettings'),
        help: translateMobile('ko', 'homeHelpSection'),
        access: translateMobile('ko', 'homeHelpAccessTitle'),
      }),
    )
    expect(prefWrites(calls, 'firstRunDone')).toEqual([])
    await click(q(div, 'home-run-first-start'))
    expect(prefWrites(calls, 'firstRunDone')).toEqual([true])
    expect(calls.some((c) => c.command === 'mobile_home_link_folder')).toBe(false)
    expect(calls.some((c) => c.command === 'mobile_home_request_device_docs_access')).toBe(false)
    expect(q(div, 'home-run-first')).toBeNull()
  })

  it.each(['success', 'cancelled'] as const)(
    'keeps the access step after folder selection is %s',
    async (result) => {
      const { div, calls } = await renderApp({
        prefs: { firstRunDone: false },
        appInfo: { version: '0.1.0', platform: 'android' },
        linkFolder: result === 'success' ? () => ({ id: 'folder-1', name: 'Class' }) : undefined,
      })
      await toAccessPage(div)
      expect(q(div, 'home-run-first-folder')?.textContent).toContain(
        translateMobile('ko', 'homeRunPermFolderBody'),
      )
      await click(q(div, 'home-run-first-pick'))
      expect(calls.filter((call) => call.command === 'mobile_home_link_folder')).toHaveLength(1)
      expect(q(div, 'home-run-first')?.getAttribute('data-step')).toBe('access')
      expect((q(div, 'home-run-first-pick') as HTMLButtonElement).disabled).toBe(false)
      expect(prefWrites(calls, 'firstRunDone')).toEqual([])
      expect(div.textContent).not.toContain(translateMobile('ko', 'homeSetFailed'))
      await click(q(div, 'home-run-first-start'))
      expect(q(div, 'home-run-first')).toBeNull()
    },
  )

  it('offers whole-device access on the last page where Android supports it', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: false },
      appInfo: { version: '0.1.0', platform: 'android' },
      deviceDocs: { supported: true, granted: false },
      deviceDocsAfterRequest: { supported: true, granted: true },
    })
    await toAccessPage(div)
    const card = q(div, 'home-run-first-device')
    const section = { section: translateMobile('ko', 'homeDeviceDocsTitle') }
    expect(card?.textContent).toContain(translateMobile('ko', 'homeRunPermDeviceBody', section))
    expect(card?.textContent).toContain('이 기기의 문서')
    expect(card?.textContent).toContain(translateMobile('ko', 'homeRunPermOptional'))
    // the device card leads; the folder card is the smaller second one
    expect(q(div, 'home-run-first-folder')?.getAttribute('data-compact')).toBe('true')
    // optional: starting works without it
    expect((q(div, 'home-run-first-start') as HTMLButtonElement).disabled).toBe(false)
    await click(q(div, 'home-run-first-device-allow'))
    expect(
      calls.filter((c) => c.command === 'mobile_home_request_device_docs_access'),
    ).toHaveLength(1)
    expect(q(div, 'home-run-first-device-allow')).toBeNull()
    expect(q(div, 'home-run-first-device-granted')?.textContent).toContain(
      translateMobile('ko', 'homeAccessDeviceGranted'),
    )
    expect(q(div, 'home-run-first')?.getAttribute('data-step')).toBe('access')
    await click(q(div, 'home-run-first-start'))
    expect(prefWrites(calls, 'firstRunDone')).toEqual([true])
  })

  it('shows whole-device access as done when it was already allowed', async () => {
    const { div } = await renderApp({
      prefs: { firstRunDone: false },
      appInfo: { version: '0.1.0', platform: 'android' },
      deviceDocs: { supported: true, granted: true },
    })
    await toAccessPage(div)
    expect(q(div, 'home-run-first-device-granted')).not.toBeNull()
    expect(q(div, 'home-run-first-device-allow')).toBeNull()
  })

  it('skips the guide and saves completion from the welcome step', async () => {
    const { div, calls } = await renderApp({ prefs: { firstRunDone: false } })
    await click(q(div, 'home-run-first-skip'))
    expect(prefWrites(calls, 'firstRunDone')).toEqual([true])
    expect(q(div, 'home-run-first')).toBeNull()
  })

  async function systemBack() {
    await act(async () => {
      window.history.back()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await wait()
  }

  it('goes back a page with Back and finishes from the first page', async () => {
    const { div, calls } = await renderApp({ prefs: { firstRunDone: false } })
    await click(q(div, 'home-run-first-next'))
    await click(q(div, 'home-run-first-next'))
    expect(q(div, 'home-run-first')?.getAttribute('data-step')).toBe('editing')
    await systemBack()
    expect(q(div, 'home-run-first')?.getAttribute('data-step')).toBe('documents')
    expect(document.activeElement).toBe(currentPage(div)?.querySelector('h2'))
    await systemBack()
    expect(q(div, 'home-run-first')?.getAttribute('data-step')).toBe('welcome')
    expect(prefWrites(calls, 'firstRunDone')).toEqual([])
    await systemBack()
    expect(prefWrites(calls, 'firstRunDone')).toEqual([true])
    expect(q(div, 'home-run-first')).toBeNull()
  })

  it('turns the page with a sideways swipe and keeps it for a short one', async () => {
    const { div } = await renderApp({ prefs: { firstRunDone: false } })
    const viewport = div.querySelector<HTMLElement>('.home-run-first-viewport')!
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 400 })
    const swipe = async (dx: number, dy = 0) => {
      await act(async () => {
        const at = (x: number, y: number) => ({
          pointerId: 7,
          clientX: x,
          clientY: y,
          bubbles: true,
        })
        viewport.dispatchEvent(new PointerEvent('pointerdown', at(300, 300)))
        viewport.dispatchEvent(new PointerEvent('pointermove', at(300 + dx / 2, 300 + dy / 2)))
        viewport.dispatchEvent(new PointerEvent('pointermove', at(300 + dx, 300 + dy)))
        viewport.dispatchEvent(new PointerEvent('pointerup', at(300 + dx, 300 + dy)))
      })
      await wait()
    }
    const step = () => q(div, 'home-run-first')?.getAttribute('data-step')
    await swipe(-200)
    expect(step()).toBe('documents')
    await swipe(-40)
    expect(step()).toBe('documents')
    await swipe(-30, -200)
    expect(step()).toBe('documents')
    await swipe(200)
    expect(step()).toBe('welcome')
    await swipe(200)
    expect(step()).toBe('welcome')
    expect(q(div, 'home-run-first')).not.toBeNull()
  })

  it('shows access information in Help for users who already completed the guide', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true },
      appInfo: { version: '0.1.0', platform: 'ios', osVersion: '18' },
    })
    expect(q(div, 'home-run-first')).toBeNull()
    await click(q(div, 'home-tab-settings'))
    expect(q(div, 'home-help-access')?.getAttribute('aria-haspopup')).toBe('dialog')
    await click(q(div, 'home-help-access'))

    const sheet = q(div, 'home-help-access-sheet')
    expect(sheet?.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translateMobile('ko', 'homeHelpAccessTitle'),
    )
    expect(sheet?.querySelectorAll('dt')).toHaveLength(4)
    expect(sheet?.textContent).toContain(translateMobile('ko', 'homeAccessCameraIos'))
    expect(sheet?.textContent).not.toContain(translateMobile('ko', 'homeAccessInternetAndroid'))
    await click(sheet?.querySelector('.mobile-sheet-header button') ?? null)
    expect(q(div, 'home-help-access-sheet')).toBeNull()
    expect(q(div, 'home-run-first')).toBeNull()
    expect(prefWrites(calls, 'firstRunDone')).toEqual([])
  })

  it('lets Help allow whole-device access on Android', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true },
      appInfo: { version: '0.1.0', platform: 'android', osVersion: '14' },
      deviceDocs: { supported: true, granted: false },
      deviceDocsAfterRequest: { supported: true, granted: true },
    })
    await click(q(div, 'home-tab-settings'))
    expect(calls.some((c) => c.command === 'mobile_home_device_docs_access')).toBe(false)
    await click(q(div, 'home-help-access'))
    const sheet = q(div, 'home-help-access-sheet')
    expect(sheet?.querySelectorAll('dt')).toHaveLength(5)
    await click(q(div, 'home-access-device-allow'))
    expect(
      calls.filter((c) => c.command === 'mobile_home_request_device_docs_access'),
    ).toHaveLength(1)
    expect(q(div, 'home-access-device-granted')).not.toBeNull()
  })
})

describe("what's new", () => {
  const appInfo = { version: '0.1.0', platform: 'android', osVersion: '14' }

  it('writes the version silently on a fresh install', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true, lastSeenVersion: '' },
      appInfo,
    })
    expect(prefWrites(calls, 'lastSeenVersion')).toEqual(['0.1.0'])
    expect(q(div, 'home-help-whats-new-sheet')).toBeNull()
  })

  it('shows the sheet once after an update', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true, lastSeenVersion: '0.0.9' },
      appInfo,
    })
    expect(q(div, 'home-help-whats-new-sheet')).not.toBeNull()
    expect(prefWrites(calls, 'lastSeenVersion')).toEqual(['0.1.0'])
    await click(
      q(div, 'home-help-whats-new-sheet')?.querySelector('.mobile-sheet-header button') ?? null,
    )
    expect(q(div, 'home-help-whats-new-sheet')).toBeNull()
    await wait()
    expect(q(div, 'home-help-whats-new-sheet')).toBeNull()
    expect(prefWrites(calls, 'lastSeenVersion')).toEqual(['0.1.0'])
  })

  it('stays quiet when the field is missing', async () => {
    const { div, calls } = await renderApp({ prefs: { firstRunDone: true }, appInfo })
    expect(q(div, 'home-help-whats-new-sheet')).toBeNull()
    expect(prefWrites(calls, 'lastSeenVersion')).toEqual([])
  })
})

describe('first-use tips', () => {
  async function pointerDown() {
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    await wait()
  }

  it('shows the [Edit] tip once, records it, then the first-edit tip by the save state', async () => {
    const { div, calls } = await renderApp({ prefs: { tipsSeen: [] }, pendingIntent: MD_DOC })
    const tip = q(document.body, 'home-run-tip')
    expect(tip?.getAttribute('data-tip')).toBe('editButton')
    expect(q(div, 'home-run-tip-live')?.textContent).toBe('고치려면 [편집]을 누르세요')

    await pointerDown()
    expect(q(document.body, 'home-run-tip')).toBeNull()
    expect(prefWrites(calls, 'tipsSeen')).toEqual([['editButton']])
    await wait()
    expect(q(document.body, 'home-run-tip')).toBeNull()

    await click(q(div, 'editor-mode-toggle'))
    expect(q(document.body, 'home-run-tip')?.getAttribute('data-tip')).toBe('firstEdit')
  })

  it('waits while a sheet is open, also when it was already showing, and is not lost', async () => {
    const { calls } = await renderApp({ prefs: { tipsSeen: [] }, pendingIntent: MD_DOC })
    expect(q(document.body, 'home-run-tip')).not.toBeNull()
    const sheet = document.createElement('div')
    sheet.setAttribute('role', 'dialog')
    await act(async () => {
      document.body.appendChild(sheet)
    })
    await wait()
    expect(q(document.body, 'home-run-tip')).toBeNull()
    await act(async () => {
      sheet.remove()
    })
    await wait()
    expect(q(document.body, 'home-run-tip')?.getAttribute('data-tip')).toBe('editButton')
    expect(prefWrites(calls, 'tipsSeen')).toEqual([])
  })

  it('names the reading-view button by its own text in every language', () => {
    for (const lang of LANGS) {
      const view = translateMobile(lang, 'flowViewShort')
      expect(translateMobile(lang, 'homeRunTipFlowView', { view }), lang).toContain(`[${view}]`)
    }
  })

  it('shows nothing when the settings have no tips field', async () => {
    await renderApp({ pendingIntent: MD_DOC })
    expect(q(document.body, 'home-run-tip')).toBeNull()
  })

  it('points the reading-view tip at the "reading view" view tool in view mode', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    containers.push(root)
    const context = { mode: 'view' as const, flowViewLabel: translateMobile('ko', 'flowView') }
    expect(tipAnchor('flowView', context, root)).toBeNull()
    const button = document.createElement('button')
    button.setAttribute('data-testid', 'view-tool-flowView')
    button.setAttribute('aria-label', translateMobile('ko', 'flowView'))
    root.appendChild(button)
    expect(tipAnchor('flowView', context, root)).toBe(button)
    expect(tipAnchor('flowView', { ...context, mode: 'edit' }, root)).toBeNull()
  })

  it('waits while the editor shows its notice: one notice at a time', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    containers.push(root)
    const toggle = document.createElement('button')
    toggle.setAttribute('data-testid', 'editor-mode-toggle')
    root.appendChild(toggle)
    const context = { mode: 'view' as const, flowViewLabel: translateMobile('ko', 'flowView') }
    expect(tipAnchor('editButton', context, root)).toBe(toggle)
    const notice = document.createElement('div')
    notice.setAttribute('data-testid', 'editor-notice-banner')
    root.appendChild(notice)
    expect(tipAnchor('editButton', context, root)).toBeNull()
    notice.remove()
    expect(tipAnchor('editButton', context, root)).toBe(toggle)
  })

  it('places header-anchored tips below the tablet formatting toolbar', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const { div } = await renderApp({
      prefs: { tipsSeen: ['editButton', 'firstKeyboard'] },
      pendingIntent: MD_DOC,
    })
    await click(q(div, 'editor-mode-toggle'))
    const saveBtn = q(div, 'editor-save-btn')!
    const toolbar = q(div, 'tablet-toolbar')!
    expect(toolbar).not.toBeNull()
    vi.spyOn(saveBtn, 'getBoundingClientRect').mockReturnValue({
      top: 10,
      bottom: 46,
      left: 80,
      right: 160,
      width: 80,
      height: 36,
      x: 80,
      y: 10,
      toJSON: () => ({}),
    })
    vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue({
      top: 56,
      bottom: 112,
      left: 0,
      right: 1024,
      width: 1024,
      height: 56,
      x: 0,
      y: 56,
      toJSON: () => ({}),
    })
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    await wait()
    const tip = q(document.body, 'home-run-tip')!
    expect(Number.parseFloat(tip.style.top)).toBeGreaterThanOrEqual(120)
  })

  it('reserves --m-tip-inset-top while firstEdit tip overlaps the editor stage and clears it on dismiss', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true })
    const { div } = await renderApp({
      prefs: { tipsSeen: ['editButton', 'firstKeyboard'] },
      pendingIntent: MD_DOC,
    })
    await click(q(div, 'editor-mode-toggle'))
    const tip = q(document.body, 'home-run-tip')!
    const stage = div.querySelector('.mobile-editor-stage') as HTMLElement
    expect(tip.getAttribute('data-tip')).toBe('firstEdit')
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      top: 56,
      bottom: 800,
      left: 0,
      right: 390,
      width: 390,
      height: 744,
      x: 0,
      y: 56,
      toJSON: () => ({}),
    })
    vi.spyOn(tip, 'getBoundingClientRect').mockReturnValue({
      top: 64,
      bottom: 108,
      left: 16,
      right: 374,
      width: 358,
      height: 44,
      x: 16,
      y: 64,
      toJSON: () => ({}),
    })
    // Trigger placement update via save button rect + resize so tip effect re-syncs inset.
    const saveBtn = q(div, 'editor-save-btn')!
    vi.spyOn(saveBtn, 'getBoundingClientRect').mockReturnValue({
      top: 20,
      bottom: 56,
      left: 48,
      right: 120,
      width: 72,
      height: 36,
      x: 48,
      y: 20,
      toJSON: () => ({}),
    })
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    await wait()
    expect(document.documentElement.style.getPropertyValue('--m-tip-inset-top')).toBe('60px')

    await pointerDown()
    expect(q(document.body, 'home-run-tip')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--m-tip-inset-top')).toBe('')
  })
})

describe('new version in the store', () => {
  const available = { state: 'available', version: '1.0.1' }

  function toast(div: HTMLElement): HTMLElement | null {
    return document.querySelector('[data-testid="mobile-toast"]') ?? q(div, 'mobile-toast')
  }

  it('tells once on the home with [Update], and remembers the version', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true, updateNotice: true, updateNoticeShown: '' },
      updateCheck: available,
    })
    expect(calls.filter((c) => c.command === 'mobile_app_update_check')).toHaveLength(1)
    expect(toast(div)?.textContent).toContain('새 버전(1.0.1)이 나왔습니다.')
    expect(prefWrites(calls, 'updateNoticeShown')).toEqual(['1.0.1'])
    await click(toast(div)?.querySelector('.mobile-toast-action') ?? null)
    expect(calls.filter((c) => c.command === 'mobile_app_update_start')).toHaveLength(1)
  })

  it('stays quiet for a version it already told about', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true, updateNoticeShown: '1.0.1' },
      updateCheck: available,
    })
    expect(toast(div)).toBeNull()
    expect(prefWrites(calls, 'updateNoticeShown')).toEqual([])
  })

  it('does not ask the store when the notice is off', async () => {
    const { div, calls } = await renderApp({
      prefs: { firstRunDone: true, updateNotice: false },
      updateCheck: available,
    })
    expect(calls.filter((c) => c.command === 'mobile_app_update_check')).toHaveLength(0)
    expect(toast(div)).toBeNull()
  })

  it('waits for the welcome guide', async () => {
    const { calls } = await renderApp({ prefs: { firstRunDone: false }, updateCheck: available })
    expect(calls.filter((c) => c.command === 'mobile_app_update_check')).toHaveLength(0)
  })

  it("holds the toast until what's new closes", async () => {
    const { div } = await renderApp({
      prefs: { firstRunDone: true, lastSeenVersion: '0.0.9' },
      appInfo: { version: '0.1.0', platform: 'android', osVersion: '14' },
      updateCheck: { state: 'available', build: 1234 },
    })
    expect(q(div, 'home-help-whats-new-sheet')).not.toBeNull()
    expect(toast(div)).toBeNull()
    await click(
      q(div, 'home-help-whats-new-sheet')?.querySelector('.mobile-sheet-header button') ?? null,
    )
    expect(toast(div)?.textContent).toContain('새 버전이 나왔습니다.')
  })
})
