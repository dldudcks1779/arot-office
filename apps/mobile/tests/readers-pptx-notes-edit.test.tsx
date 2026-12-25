// V8 PPTX speaker-notes editing tests: edit mode entry, multi-slide editing, Hangul IME
// composition safety on [Done] and slide turn, undo/redo across slides, save-while-typing
// dirty tracking (Decision 0193 #9), read-only Save As fallback, error handling without a
// fixed size cap, recovery roundtrip, edited/original share, settings overlay, and live search.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MobileCommandError,
  createMobileClient,
  type MobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { ReaderPosition, ReaderSettings } from '@genoffice/mobile-bridge/readers'
import type {
  EditorDocument,
  EditorFrameProps,
  EditorHost,
} from '../src/renderer/editors/editorKind'
import { setRedactExt } from '../../../packages/pptx-engine/src/redaction-xml'
import type { EditorAiContext } from '../src/renderer/editors/editorKind'
import { openDeck } from '../src/renderer/editors/readers/pptx/deck'
import { createPptxController } from '../src/renderer/editors/readers/pptx/pptxDocument'
import { createPptxEditorKind } from '../src/renderer/editors/readers/pptx/pptxKind'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { EditorLayer } from '../src/renderer/shell/EditorLayer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SLOW = 60_000
const NOTE_FIXTURES = resolve(__dirname, '../../../packages/pptx-engine/tests/fixtures/notes')

vi.mock('../../slides/src/renderer/SlideThumb', () => ({
  SlideThumb: () => <div data-testid="slide-thumb" />,
}))

// the engine's notes writer, watched: notes that hid words must never reach it on mobile
const engineSetSlideNotes = vi.hoisted(() => ({ calls: [] as number[] }))
vi.mock('@genoffice/pptx-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@genoffice/pptx-engine')>()
  return {
    ...actual,
    setSlideNotes: (...args: Parameters<typeof actual.setSlideNotes>) => {
      engineSetSlideNotes.calls.push(args[1])
      return actual.setSlideNotes(...args)
    },
  }
})

vi.mock('../src/renderer/editors/readers/shared/keepScreenOn', () => ({
  useReaderKeepScreenOn: () => {},
}))

vi.mock('../src/renderer/editors/readers/pptx/images', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../src/renderer/editors/readers/pptx/images')>()
  return {
    ...actual,
    loadSlideImages(urls: readonly string[], onLoaded: (m: Map<string, HTMLImageElement>) => void) {
      let cancelled = false
      queueMicrotask(() => {
        if (!cancelled) onLoaded(new Map(urls.map((u) => [u, document.createElement('img')])))
      })
      return {
        cancel() {
          cancelled = true
        },
      }
    },
  }
})

const fixtureBytes = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(NOTE_FIXTURES, name)))

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string): Uint8Array => new Uint8Array(Buffer.from(b64, 'base64'))

async function buildEmptyDeck(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(fixtureBytes('03-no-notes-deck.pptx'))
  const xml = await zip.file('ppt/presentation.xml')!.async('string')
  zip.file(
    'ppt/presentation.xml',
    xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, '<p:sldIdLst/>'),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

interface Call {
  readonly command: string
  readonly args?: Record<string, unknown>
}

interface Bridge {
  readonly client: MobileClient
  readonly calls: Call[]
  state: { position: ReaderPosition | null; settings: ReaderSettings | null }
  onSave?: (args: Record<string, unknown>) => Promise<unknown> | unknown
  onSaveAs?: (args: Record<string, unknown>) => Promise<unknown> | unknown
}

function makeBridge(bytesBase64: string): Bridge {
  const bridge: Bridge = {
    client: null as unknown as MobileClient,
    calls: [],
    state: { position: null, settings: null },
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      bridge.calls.push({ command, args })
      switch (command) {
        case 'mobile_read_file_bytes':
          return { bytesBase64 } as T
        case 'mobile_readers_get_state':
          return { ...bridge.state } as T
        case 'mobile_readers_set_position':
          bridge.state.position = args!.position as ReaderPosition
          return { ok: true } as T
        case 'mobile_readers_set_settings':
          bridge.state.settings = args!.settings as ReaderSettings
          return { ok: true } as T
        case 'mobile_save_file_bytes':
          if (bridge.onSave) return (await bridge.onSave(args!)) as T
          return { ok: true } as T
        case 'mobile_save_as_file_bytes':
          if (bridge.onSaveAs) return (await bridge.onSaveAs(args!)) as T
          return {
            sessionId: 's-saved-as',
            docKey: 'doc-saved-as',
            name: String(args!.suggestedName ?? 'Deck.pptx'),
            ext: 'pptx',
            format: 'pptx',
            writable: true,
            ephemeral: false,
          } as T
        case 'mobile_recovery_write':
          return {
            docKey: String(args!.docKey),
            format: 'pptx',
            title: String(args!.title),
            updatedAt: Date.now(),
            sizeBytes: String(args!.bytesBase64 ?? '').length,
          } as T
        case 'mobile_share_file':
          return { ok: true } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  ;(bridge as { client: MobileClient }).client = createMobileClient(transport)
  return bridge
}

const callsOf = (bridge: Bridge, command: string) =>
  bridge.calls.filter((call) => call.command === command)

const SESSION: MobileDocSession = {
  sessionId: 's-1',
  docKey: 'doc-key-1',
  name: 'Talk.pptx',
  ext: 'pptx',
  format: 'pptx',
  writable: true,
  ephemeral: false,
}

const activeState = (session: MobileDocSession, dirty: boolean): ActiveDocState => ({
  session,
  dirty,
  isUntitled: false,
  encrypted: false,
  distribution: false,
  trackingDropped: false,
})

const t = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

interface Harness {
  readonly doc: EditorDocument
  readonly host: EditorHost & {
    markDirty: ReturnType<typeof vi.fn>
    updateSession: ReturnType<typeof vi.fn>
    setNotice: ReturnType<typeof vi.fn>
    showToast: ReturnType<typeof vi.fn>
    contentChanged: ReturnType<typeof vi.fn>
  }
  setMode(mode: DocumentMode): void
  setCovered(covered: boolean): void
  setDirty(dirty: boolean): void
  unmount(): void
}

const mounted: { root: Root; container: HTMLElement }[] = []

async function tick(ms = 10): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })
}

async function waitFor(check: () => boolean, timeoutMs = 20_000): Promise<void> {
  const until = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out waiting')
    await tick()
  }
}

async function openEditor(
  bridge: Bridge,
  options: {
    session?: MobileDocSession
    recoveryBytesBase64?: string
    undoDelayMs?: number
    initialMode?: DocumentMode
  } = {},
): Promise<Harness> {
  const session = options.session ?? SESSION
  const kind = createPptxEditorKind({
    positionDelayMs: 20,
    undoDelayMs: options.undoDelayMs ?? 60_000,
  })
  const opened = await kind.open({
    session,
    client: bridge.client,
    isUntitled: false,
    recoveryBytesBase64: options.recoveryBytesBase64,
  })

  let dirty = false
  let mode: DocumentMode = options.initialMode ?? 'view'
  let covered = false
  let renderFn: () => void = () => {}

  const host = {
    client: bridge.client,
    markDirty: vi.fn((next: boolean) => {
      dirty = next
      renderFn()
    }),
    updateSession: vi.fn((meta: { dirty: boolean }) => {
      dirty = meta.dirty
      renderFn()
    }),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (
      key: Parameters<typeof translateMobile>[1],
      params?: Record<string, string | number>,
    ) => translateMobile('ko', key, params),
    windowClass: () => 'compact' as const,
  }

  const doc = opened.start(host)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ root, container })

  const render = () => {
    const frame: EditorFrameProps = {
      docTitle: session.name,
      docFormat: session.format,
      saveState: dirty ? 'dirty' : 'saved',
      mode,
      canEdit: true,
      aiEnabled: false,
      noticeBanner: null,
      aiPanelContent: null,
      onBack: vi.fn(),
      onEnterEdit: () => {
        mode = 'edit'
        render()
      },
      onDone: () => {
        void doc.save?.(activeState(session, dirty), false).then((ok) => {
          if (ok) {
            mode = 'view'
            render()
          }
        })
      },
      onExitEdit: () => {
        mode = 'view'
        render()
      },
      onSave: () => {
        void doc.save?.(activeState(session, dirty), false)
      },
      onSaveAs: () => {
        void doc.save?.(activeState(session, dirty), true)
      },
      onShare: () => {
        void doc.share(activeState(session, dirty))
      },
      onOpenBackups: vi.fn(),
    }
    const Workspace = doc.Workspace
    act(() =>
      root.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>
            <EditorLayer covered={covered}>
              <Workspace frame={frame} mode={mode} canEdit={true} lang="ko" theme="light" />
            </EditorLayer>
          </BackStackProvider>
        </MobileLocaleProvider>,
      ),
    )
  }
  renderFn = render
  render()

  return {
    doc,
    host,
    setMode(next) {
      mode = next
      render()
    },
    setCovered(next) {
      covered = next
      render()
    },
    setDirty(next) {
      dirty = next
      render()
    },
    unmount() {
      act(() => root.unmount())
    },
  }
}

const byTestId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
const byAria = (label: string): HTMLElement | null =>
  document.querySelector(`[aria-label="${label}"]`)
const ready = () => byTestId('pptx-position') !== null || byTestId('pptx-no-slides') !== null

async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

function setInputValue(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  setter.call(el, value)
}

async function typeTextarea(el: HTMLTextAreaElement, value: string): Promise<void> {
  await act(async () => {
    setInputValue(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const originalRect = HTMLElement.prototype.getBoundingClientRect
let urlSeq = 0

beforeEach(() => {
  URL.createObjectURL = () => `blob:test/${++urlSeq}`
  URL.revokeObjectURL = () => {}
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  HTMLElement.prototype.getBoundingClientRect = function () {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 400,
      height: 300,
      right: 400,
      bottom: 300,
      toJSON: () => ({}),
    } as DOMRect
  }
})

afterEach(() => {
  while (mounted.length > 0) {
    const item = mounted.pop()!
    act(() => item.root.unmount())
    item.container.remove()
  }
  HTMLElement.prototype.getBoundingClientRect = originalRect
  vi.restoreAllMocks()
})

describe('V8 PPTX speaker-notes editing', () => {
  it(
    'enters edit mode via notes [Edit] into [Notes] or top-bar [Edit] into [Pen] with the single edit bar',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('01-formatted-notes.pptx')))
      await openEditor(bridge)
      await waitFor(ready)

      // Notes start collapsed in view mode
      expect(byTestId('pptx-notes-body')).toBeNull()
      // Open notes in view mode -> [Edit] button inside notes header enters edit mode in [Notes]
      await click(byTestId('pptx-notes-toggle'))
      expect(byTestId('pptx-notes-edit-btn')).not.toBeNull()
      await click(byTestId('pptx-notes-edit-btn'))
      expect(byTestId('pptx-notes-input')).not.toBeNull()
      expect((byTestId('pptx-notes-input') as HTMLTextAreaElement).value).toBe(
        '인사말\n핵심 수치: 42%\n질의응답 5분',
      )
      // Single-row edit bar shows [Pen][Highlighter][Eraser][Notes] with [Notes] pressed
      expect(document.querySelector('.ds-edit-bar')).not.toBeNull()
      expect(byTestId('pptx-tool-notes')!.getAttribute('aria-pressed')).toBe('true')
      expect(byTestId('pptx-tool-pen')!.getAttribute('aria-pressed')).toBe('false')
      // Undo / Redo live in the app bar
      expect(byAria(t('undo'))).not.toBeNull()
      expect(byAria(t('redo'))).not.toBeNull()

      // Return to view, collapse notes, then tap shared top-bar [Edit] -> starts in [Pen] with notes hidden
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => byTestId('pptx-notes-toggle') !== null)
      await click(byTestId('pptx-notes-toggle'))
      expect(byTestId('pptx-notes-body')).toBeNull()
      await click(byTestId('editor-mode-toggle'))
      expect(byTestId('pptx-tool-pen')!.getAttribute('aria-pressed')).toBe('true')
      expect(byTestId('pptx-notes-input')).toBeNull()
      // Tapping [Notes] switches into speaker-notes editing
      await click(byTestId('pptx-tool-notes'))
      expect(byTestId('pptx-notes-input')).not.toBeNull()
    },
    SLOW,
  )

  it(
    'edits notes across multiple slides and saves back preserving untouched formatting',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('01-formatted-notes.pptx')))
      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      const input = () => byTestId('pptx-notes-input') as HTMLTextAreaElement
      await typeTextarea(input(), '인사말\n핵심 수치: 45%\n질의응답 5분')
      expect(h.host.markDirty).toHaveBeenCalledWith(true)

      // Move to slide 2 and edit its note independently
      await click(byTestId('pptx-next'))
      expect(input().value).toBe('두 번째 슬라이드 원문')
      await typeTextarea(input(), '두 번째 슬라이드 수정본')

      // Tap [Done] -> saves and returns to view mode
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => callsOf(bridge, 'mobile_save_file_bytes').length === 1)

      const savedBase64 = callsOf(bridge, 'mobile_save_file_bytes')[0]!.args!.bytesBase64 as string
      const reopened = await openDeck(fromBase64(savedBase64))
      try {
        expect(reopened.slideNotes(0)).toBe('인사말\n핵심 수치: 45%\n질의응답 5분')
        expect(reopened.slideNotes(1)).toBe('두 번째 슬라이드 수정본')
      } finally {
        reopened.dispose()
      }
      // Verify untouched rich formatting on slide 1 survived in raw XML
      const zip = await JSZip.loadAsync(fromBase64(savedBase64))
      const notes1 = await zip.file('ppt/notesSlides/notesSlide1.xml')!.async('string')
      expect(notes1).toContain('<a:bodyPr wrap="square"/>')
      expect(notes1).toContain('<a:srgbClr val="C00000"/>')
      expect(notes1).toContain(
        '<a:p xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">',
      )
      expect(notes1).toContain('<a:rPr lang="ko-KR" sz="1200" b="1"/><a:t>45%</a:t>')
    },
    SLOW,
  )

  it(
    'commits the final Hangul syllable during IME composition on slide turn and on [Done]',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      const input = () => byTestId('pptx-notes-input') as HTMLTextAreaElement

      // 1) Slide turn while still composing Hangul (no compositionend before clicking Next)
      await act(async () => {
        input().focus()
        input().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        setInputValue(input(), '첫 번째 발')
        input().dispatchEvent(new Event('input', { bubbles: true }))
      })
      await click(byTestId('pptx-next'))
      expect(byTestId('pptx-position')!.textContent).toBe('2 / 2')

      // 2) [Done] save while still composing Hangul on slide 2 (no compositionend fired by jsdom blur)
      await act(async () => {
        input().focus()
        input().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        setInputValue(input(), '마지막 글자')
        input().dispatchEvent(new Event('input', { bubbles: true }))
      })
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => callsOf(bridge, 'mobile_save_file_bytes').length === 1)

      const saved = fromBase64(
        callsOf(bridge, 'mobile_save_file_bytes')[0]!.args!.bytesBase64 as string,
      )
      const reopened = await openDeck(saved)
      try {
        expect(reopened.slideNotes(0)).toBe('첫 번째 발')
        expect(reopened.slideNotes(1)).toBe('마지막 글자')
      } finally {
        reopened.dispose()
      }
    },
    SLOW,
  )

  it(
    'supports Undo and Redo across slides and jumps back to the affected slide',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      await openEditor(bridge, { initialMode: 'edit', undoDelayMs: 60_000 })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      const input = () => byTestId('pptx-notes-input') as HTMLTextAreaElement
      const undoBtn = () => byAria(t('undo')) as HTMLButtonElement
      const redoBtn = () => byAria(t('redo')) as HTMLButtonElement

      expect(undoBtn().disabled).toBe(true)
      expect(redoBtn().disabled).toBe(true)

      await typeTextarea(input(), '슬라이드 1 메모')
      expect(undoBtn().disabled).toBe(false)

      await click(byTestId('pptx-next'))
      await typeTextarea(input(), '슬라이드 2 메모')

      // First undo reverts slide 2
      await click(undoBtn())
      expect(byTestId('pptx-position')!.textContent).toBe('2 / 2')
      expect(input().value).toBe('')
      expect(redoBtn().disabled).toBe(false)

      // Second undo jumps back to slide 1 and reverts slide 1
      await click(undoBtn())
      expect(byTestId('pptx-position')!.textContent).toBe('1 / 2')
      expect(input().value).toBe('')

      // Redo re-applies slide 1, then jumps to slide 2 and re-applies slide 2
      await click(redoBtn())
      expect(input().value).toBe('슬라이드 1 메모')
      await click(redoBtn())
      expect(byTestId('pptx-position')!.textContent).toBe('2 / 2')
      expect(input().value).toBe('슬라이드 2 메모')
    },
    SLOW,
  )

  it(
    'restores exact original archive part bytes after edit + undo on both formatted and no-notes decks',
    async () => {
      const zipParts = async (bytes: Uint8Array): Promise<Map<string, Uint8Array>> => {
        const zip = await JSZip.loadAsync(bytes)
        const parts = new Map<string, Uint8Array>()
        for (const [name, entry] of Object.entries(zip.files)) {
          if (!entry.dir) parts.set(name, await entry.async('uint8array'))
        }
        return parts
      }

      // Case 1: Formatted notes with <a:br> and <a:fld> -> edit, then undo -> exact original part bytes
      const formattedOrig = fixtureBytes('02-empty-br-notes.pptx')
      const origZip1 = await JSZip.loadAsync(formattedOrig)
      const n1Xml = await origZip1.file('ppt/notesSlides/notesSlide1.xml')!.async('string')
      origZip1.file(
        'ppt/notesSlides/notesSlide1.xml',
        n1Xml.replace(
          '마지막 문단',
          '</a:t></a:r><a:fld id="{11111111-1111-1111-1111-111111111111}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>1</a:t></a:fld><a:r><a:rPr lang="ko-KR"/><a:t> 마지막 문단',
        ),
      )
      const richInput = await origZip1.generateAsync({ type: 'uint8array' })
      const richOrigParts = await zipParts(richInput)

      const bridge1 = makeBridge(toBase64(richInput))
      const h1 = await openEditor(bridge1, { initialMode: 'edit', undoDelayMs: 60_000 })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))
      await typeTextarea(byTestId('pptx-notes-input') as HTMLTextAreaElement, '완전히 다른 글')
      await click(byAria(t('undo')))
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => callsOf(bridge1, 'mobile_save_file_bytes').length === 1)

      const savedRich = fromBase64(
        callsOf(bridge1, 'mobile_save_file_bytes')[0]!.args!.bytesBase64 as string,
      )
      const savedRichParts = await zipParts(savedRich)
      expect([...savedRichParts.keys()].sort()).toEqual([...richOrigParts.keys()].sort())
      for (const [name, origBytes] of richOrigParts) {
        expect(
          Buffer.compare(Buffer.from(savedRichParts.get(name)!), Buffer.from(origBytes)),
          name,
        ).toBe(0)
      }
      h1.unmount()
      h1.doc.dispose?.()

      // Case 2: Deck without any notesSlide / notesMaster -> add note, then undo -> created parts/rels/Content_Types removed
      const noNotesInput = fixtureBytes('03-no-notes-deck.pptx')
      const noNotesOrigParts = await zipParts(noNotesInput)

      const bridge2 = makeBridge(toBase64(noNotesInput))
      const h2 = await openEditor(bridge2, { initialMode: 'edit', undoDelayMs: 60_000 })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))
      await typeTextarea(byTestId('pptx-notes-input') as HTMLTextAreaElement, '임시 새 노트')
      await click(byAria(t('undo')))
      await click(byTestId('editor-mode-toggle'))
      await waitFor(() => callsOf(bridge2, 'mobile_save_file_bytes').length === 1)

      const savedNoNotes = fromBase64(
        callsOf(bridge2, 'mobile_save_file_bytes')[0]!.args!.bytesBase64 as string,
      )
      const savedNoNotesParts = await zipParts(savedNoNotes)
      expect([...savedNoNotesParts.keys()].sort()).toEqual([...noNotesOrigParts.keys()].sort())
      for (const [name, origBytes] of noNotesOrigParts) {
        expect(
          Buffer.compare(Buffer.from(savedNoNotesParts.get(name)!), Buffer.from(origBytes)),
          name,
        ).toBe(0)
      }
      h2.unmount()
      h2.doc.dispose?.()
    },
    SLOW,
  )

  it(
    'keeps dirty=true when the user types while save is in flight (Decision 0193 #9)',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      let releaseSave!: () => void
      bridge.onSave = () =>
        new Promise((resolve) => {
          releaseSave = () => resolve({ ok: true })
        })

      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      const input = () => byTestId('pptx-notes-input') as HTMLTextAreaElement
      await typeTextarea(input(), '저장 전 초안')

      const savePromise = h.doc.save!(activeState(SESSION, true), false)
      await waitFor(() => callsOf(bridge, 'mobile_save_file_bytes').length === 1)

      // Type while saveFileBytes is still pending
      await typeTextarea(input(), '저장 도중 추가 입력')
      releaseSave()
      expect(await savePromise).toBe(true)
      // Must stay dirty because editRevision advanced after save began
      expect(h.host.markDirty.mock.calls.at(-1)?.[0]).toBe(true)
    },
    SLOW,
  )

  it(
    'falls back to Save As for read-only / READ_ONLY_URI sessions and reports save errors without dropping dirty',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      bridge.onSave = () => {
        throw new MobileCommandError({
          code: 'READ_ONLY_URI',
          messageKey: 'mobile.save.readOnly',
        })
      }

      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))
      await typeTextarea(byTestId('pptx-notes-input') as HTMLTextAreaElement, '읽기 전용 파일 노트')

      expect(await h.doc.save!(activeState(SESSION, true), false)).toBe(true)
      expect(callsOf(bridge, 'mobile_save_as_file_bytes')).toHaveLength(1)
      expect(h.host.updateSession).toHaveBeenCalled()

      // Save error (e.g. FILE_TOO_LARGE from bridge): no upfront cap, shows error toast and keeps dirty
      bridge.onSave = () => {
        throw new MobileCommandError({
          code: 'FILE_TOO_LARGE',
          messageKey: 'mobile.save.tooLarge',
        })
      }
      await typeTextarea(byTestId('pptx-notes-input') as HTMLTextAreaElement, '추가 수정')
      expect(await h.doc.save!(activeState(SESSION, true), false)).toBe(false)
      expect(h.host.showToast).toHaveBeenCalledWith({
        message: t('readersPptxSaveTooLarge'),
        tone: 'error',
      })
    },
    SLOW,
  )

  it(
    'round-trips unsaved notes through writeRecovery -> recoveryBytesBase64 and respects dropRecovery',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      await typeTextarea(byTestId('pptx-notes-input') as HTMLTextAreaElement, '복구 사본 노트')
      await h.doc.writeRecovery!(activeState(SESSION, true))
      expect(callsOf(bridge, 'mobile_recovery_write')).toHaveLength(1)
      const recBase64 = callsOf(bridge, 'mobile_recovery_write')[0]!.args!.bytesBase64 as string

      // dropRecovery prevents writing once called
      h.doc.dropRecovery?.()
      const recoveryPromise = h.doc.writeRecovery!(activeState(SESSION, true))
      h.doc.dropRecovery?.()
      await recoveryPromise
      expect(callsOf(bridge, 'mobile_recovery_write')).toHaveLength(1)

      h.unmount()
      h.doc.dispose?.()

      // Reopen from recoveryBytesBase64 without calling readFileBytes
      const bridge2 = makeBridge('')
      await openEditor(bridge2, { recoveryBytesBase64: recBase64, initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))
      expect(callsOf(bridge2, 'mobile_read_file_bytes')).toHaveLength(0)
      expect((byTestId('pptx-notes-input') as HTMLTextAreaElement).value).toBe('복구 사본 노트')
    },
    SLOW,
  )

  it(
    'shares original when unmodified and edited bytes when dirty, preserves draft across settings cover, and searches edited notes',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('03-no-notes-deck.pptx')))
      const h = await openEditor(bridge, { initialMode: 'view' })
      await waitFor(ready)

      // Unmodified share uses mode: 'original' without edited bytes
      await h.doc.share(activeState(SESSION, false))
      expect(callsOf(bridge, 'mobile_share_file')[0]!.args).toMatchObject({ mode: 'original' })
      expect(callsOf(bridge, 'mobile_share_file')[0]!.args!.bytesBase64).toBeNull()

      // Edit notes, cover with settings, uncover -> draft is still there
      h.setMode('edit')
      await click(byTestId('pptx-tool-notes'))
      await typeTextarea(
        byTestId('pptx-notes-input') as HTMLTextAreaElement,
        '유니크검색키워드 노트',
      )
      h.setCovered(true)
      h.setCovered(false)
      expect((byTestId('pptx-notes-input') as HTMLTextAreaElement).value).toBe(
        '유니크검색키워드 노트',
      )

      // Dirty share sends mode: 'edited' with updated .pptx bytes
      await h.doc.share(activeState(SESSION, true))
      const editedShareArgs = callsOf(bridge, 'mobile_share_file')[1]!.args!
      expect(editedShareArgs.mode).toBe('edited')
      const sharedDeck = await openDeck(fromBase64(editedShareArgs.bytesBase64 as string))
      try {
        expect(sharedDeck.slideNotes(0)).toBe('유니크검색키워드 노트')
      } finally {
        sharedDeck.dispose()
      }

      // Return to view mode and verify PptxSearchSheet immediately finds the newly edited note
      h.setMode('view')
      await click(byTestId('view-tool-pptxSearch'))
      const searchInput = byTestId('pptx-search-input') as HTMLInputElement
      await act(async () => {
        setInputValue(searchInput, '유니크검색키워드')
        searchInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await waitFor(() => document.querySelectorAll('[data-testid="pptx-search-hit"]').length > 0)
      expect(byTestId('pptx-search-hit')!.textContent).toContain('유니크검색키워드')
    },
    SLOW,
  )

  it(
    'hides [Edit] on a 0-slide deck',
    async () => {
      const bridge = makeBridge(toBase64(await buildEmptyDeck()))
      await openEditor(bridge, { initialMode: 'view' })
      await waitFor(ready)
      expect(byTestId('pptx-no-slides')).not.toBeNull()
      expect(byTestId('editor-mode-toggle')).toBeNull()
    },
    SLOW,
  )
})

describe('PPTX notes editing and the read-only AI', () => {
  const HIDDEN = 'S3CRET-42'
  const HIDDEN_RUN = '<a:rPr lang="ko-KR" sz="1200" b="1"/><a:t>42%</a:t>'

  /** fixture 01 with one notes run on slide 1 withheld from the AI */
  async function markedNotesDeck(): Promise<Uint8Array> {
    const zip = await JSZip.loadAsync(fixtureBytes('01-formatted-notes.pptx'))
    const path = 'ppt/notesSlides/notesSlide1.xml'
    const xml = await zip.file(path)!.async('string')
    expect(xml).toContain(HIDDEN_RUN)
    zip.file(
      path,
      xml.replace(
        HIDDEN_RUN,
        `${setRedactExt('<a:rPr lang="ko-KR" sz="1200" b="1"/>', 'figure')}<a:t>${HIDDEN}</a:t>`,
      ),
    )
    return zip.generateAsync({ type: 'uint8array' })
  }

  const ctx: EditorAiContext = {
    getMode: () => 'edit',
    getCapabilities: () => ({
      writable: true,
      encrypted: false,
      distribution: false,
      isUntitled: false,
    }),
    switchToEdit: () => {},
    setUndo: () => {},
    getLang: () => 'ko',
  }

  const input = () => byTestId('pptx-notes-input') as HTMLTextAreaElement

  const NOTES1 = 'ppt/notesSlides/notesSlide1.xml'

  it(
    'shows notes that hid a word without an editor, with the notice, and keeps the other slides editable',
    async () => {
      const bridge = makeBridge(toBase64(await markedNotesDeck()))
      await openEditor(bridge, { initialMode: 'view' })
      await waitFor(ready)

      // view mode: the notes open, but there is no way into editing them
      await click(byTestId('pptx-notes-toggle'))
      expect(byTestId('pptx-notes-body')!.textContent).toContain(HIDDEN)
      expect(byTestId('pptx-notes-edit-btn')).toBeNull()
      expect(byTestId('pptx-notes-locked')!.textContent).toBe(t('readersPptxNotesLocked'))

      // edit mode (shared top-bar [Edit] -> switch to [Notes]): still no editable box on this slide
      await click(byTestId('editor-mode-toggle'))
      await click(byTestId('pptx-tool-notes'))
      await waitFor(() => byTestId('pptx-notes-locked') !== null)
      const box = byTestId('pptx-notes-input') as HTMLTextAreaElement | null
      expect(box === null || box.readOnly).toBe(true)
      expect(byTestId('pptx-notes-body')!.textContent).toContain(HIDDEN)

      // slide 2 carries no mark: editable as before, no notice
      await click(byTestId('pptx-next'))
      expect(byTestId('pptx-notes-locked')).toBeNull()
      expect(input().readOnly).toBe(false)
      expect(input().value).toBe('두 번째 슬라이드 원문')
    },
    SLOW,
  )

  it(
    'refuses to write notes that hid a word even when asked through the controller',
    async () => {
      const original = await markedNotesDeck()
      const originalNotes = await (
        await JSZip.loadAsync(original)
      )
        .file(NOTES1)!
        .async('uint8array')
      const bridge = makeBridge(toBase64(original))
      const controller = createPptxController({
        client: bridge.client,
        docKey: 'doc-marked',
        base64: toBase64(original),
      })
      try {
        expect(await controller.waitReady()).toBe('ready')
        expect(controller.current()).toBe(0)
        expect(controller.marksAtOpen(0).notesMarked).toBe(true)
        engineSetSlideNotes.calls.length = 0

        controller.editNotes('덮어쓴 노트', { composing: false, commitUndo: true })
        controller.editNotes('또 덮어쓴 노트')
        controller.commitDraft(true)
        expect(controller.slideNotes(0)).toContain(HIDDEN)
        expect(controller.canUndo()).toBe(false)
        expect(controller.marksAtOpen(0).markedPartChanged).toBe(false)

        const saved = await controller.saveBytes()
        const savedNotes = await (await JSZip.loadAsync(saved)).file(NOTES1)!.async('uint8array')
        expect(Array.from(savedNotes)).toEqual(Array.from(originalNotes))
        expect(new TextDecoder().decode(savedNotes)).toContain(HIDDEN)
        expect(engineSetSlideNotes.calls).toEqual([])

        // the deck itself refuses too
        const deck = await openDeck(original)
        try {
          expect(deck.setSlideNotes(0, 'x')).toBe(false)
          expect(deck.editSlideNotes(0, 'x')).toBeNull()
          expect(engineSetSlideNotes.calls).toEqual([])
          // slide 2 has no mark: written through the engine as before
          expect(deck.editSlideNotes(1, '두 번째 수정')).not.toBeNull()
          expect(engineSetSlideNotes.calls).toEqual([1])
          expect(deck.slideNotes(1)).toBe('두 번째 수정')
        } finally {
          deck.dispose()
        }
      } finally {
        controller.dispose()
      }
    },
    SLOW,
  )

  it(
    'still sends the hidden word as its marker after an attempted edit of marked notes',
    async () => {
      const bridge = makeBridge(toBase64(await markedNotesDeck()))
      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)

      const before = await h.doc.createAiRun!(ctx)
      const context = before.skill.buildContext?.() ?? ''
      expect(context).toContain('{{figure}}')
      expect(context).not.toContain(HIDDEN)

      // turning the slides commits nothing on the marked slide
      await click(byTestId('pptx-next'))
      await click(byTestId('pptx-prev'))
      const after = await h.doc.createAiRun!(ctx)
      const again = after.skill.buildContext?.() ?? ''
      expect(again).toContain('{{figure}}')
      expect(again).not.toContain(HIDDEN)
    },
    SLOW,
  )

  it(
    'reads edited notes of a deck without marks',
    async () => {
      const bridge = makeBridge(toBase64(fixtureBytes('01-formatted-notes.pptx')))
      const h = await openEditor(bridge, { initialMode: 'edit' })
      await waitFor(ready)
      await click(byTestId('pptx-tool-notes'))

      await typeTextarea(input(), '인사말\n핵심 수치: 45%\n질의응답 5분')
      // while typing: the on-screen notes
      const typing = await h.doc.createAiRun!(ctx)
      expect(typing.skill.buildContext?.() ?? '').toContain('핵심 수치: 45%')

      await click(byTestId('pptx-next'))
      const committed = await h.doc.createAiRun!(ctx)
      const context = committed.skill.buildContext?.() ?? ''
      expect(context).toContain('핵심 수치: 45%')
      expect(context).not.toContain('42%')
    },
    SLOW,
  )
})
