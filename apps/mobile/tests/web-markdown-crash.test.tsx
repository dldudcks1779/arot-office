// The Markdown/TXT editor area falls back to an error screen (not a blank dark page) when it
// throws while rendering, keeps unsaved edits as a recovery copy, and leaves for home.
import { act, forwardRef, useImperativeHandle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { EditorSaveState } from '../src/renderer/shell/EditorShell'
import { markdownEditorKind } from '../src/renderer/editors/markdownKind'
import type {
  EditorDocument,
  EditorFrameProps,
  EditorHost,
} from '../src/renderer/editors/editorKind'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'

/** What the stand-in editor does on its next render. */
const editorState = {
  throwOnRender: false,
  onChange: null as ((next: string) => void) | null,
}

vi.mock('../src/renderer/editors/MarkdownMobileEditor', () => ({
  MarkdownMobileEditor: forwardRef(function FakeEditor(
    props: { value: string; onChange: (next: string) => void },
    ref,
  ) {
    // A broken editor: what it would report is not the document.
    useImperativeHandle(ref, () => ({
      getMarkdown: () => 'BROKEN EDITOR TEXT',
      setMarkdown: () => {},
      runAction: () => {},
      getSelection: () => ({ start: 0, end: 0 }),
      selectRange: () => {},
    }))
    editorState.onChange = props.onChange
    if (editorState.throwOnRender) throw new Error('editor render failed')
    return <div data-testid="fake-md-editor">{props.value}</div>
  }),
}))

const ko = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

const NOTE: MobileDocSession = {
  sessionId: 'md-crash',
  docKey: 'doc-md-crash',
  name: 'note.md',
  ext: 'md',
  format: 'md',
  writable: true,
  ephemeral: false,
  uriHint: 'content://notes/note.md',
}

const OPENED_TEXT = '# secret opened text'
const TYPED_TEXT = '# secret opened text\n\nprivate typed words'

interface Calls {
  readonly invokes: Array<{ command: string; args: Record<string, unknown> | undefined }>
  readonly order: string[]
}

function clientFor(calls: Calls, recovery: 'ok' | 'throws' | 'not-ok') {
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.invokes.push({ command, args })
      if (command === 'mobile_read_file_bytes') {
        return { bytesBase64: Buffer.from(OPENED_TEXT, 'utf8').toString('base64') } as T
      }
      if (command === 'mobile_recovery_write') {
        calls.order.push('recoveryWrite')
        if (recovery === 'throws') throw new Error('disk full')
        return { ok: recovery === 'ok' } as T
      }
      return { ok: true } as T
    },
    async listen() {
      return () => {}
    },
  }
  return createMobileClient(transport)
}

interface Harness {
  readonly el: HTMLElement
  readonly doc: EditorDocument
  readonly calls: Calls
  readonly markDirtyCalls: boolean[]
  q(testId: string): HTMLElement | null
  render(next?: { saveState?: EditorSaveState }): void
}

const cleanups: Array<() => void> = []
let errorSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  editorState.throwOnRender = false
  editorState.onChange = null
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  // jsdom reports errors React rethrows to window; keep them out of the run.
  window.addEventListener('error', swallow)
})
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  window.removeEventListener('error', swallow)
  errorSpy.mockRestore()
})
function swallow(event: Event) {
  event.preventDefault()
}

async function setup(recovery: 'ok' | 'throws' | 'not-ok' = 'ok'): Promise<Harness> {
  const calls: Calls = { invokes: [], order: [] }
  const client = clientFor(calls, recovery)
  const opened = await markdownEditorKind.open({ session: NOTE, client, isUntitled: false })
  const markDirtyCalls: boolean[] = []
  const host: EditorHost = {
    client,
    markDirty: (dirty) => {
      markDirtyCalls.push(dirty)
      calls.order.push(`markDirty(${dirty})`)
    },
    updateSession: () => {},
    setNotice: () => {},
    showToast: () => {},
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  const doc = opened.start(host)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root: Root = createRoot(el)
  let saveState: EditorSaveState = 'saved'
  const frame = (): EditorFrameProps => ({
    docTitle: NOTE.name,
    docFormat: 'md',
    saveState,
    mode: 'edit',
    canEdit: true,
    aiEnabled: false,
    aiPanelContent: null,
    onBack: () => {
      calls.order.push('onBack')
    },
    onEnterEdit: () => {},
    onDone: () => {},
    onExitEdit: () => {},
    onSave: () => {},
    onSaveAs: () => {},
    onShare: () => {},
    onOpenBackups: () => {},
  })
  const render = (next?: { saveState?: EditorSaveState }) => {
    if (next?.saveState) saveState = next.saveState
    act(() =>
      root.render(
        <MobileLocaleProvider lang="ko">
          <doc.Workspace frame={frame()} mode="edit" canEdit lang="ko" theme="dark" />
        </MobileLocaleProvider>,
      ),
    )
  }
  render()
  cleanups.push(() => {
    act(() => root.unmount())
    el.remove()
    doc.dispose?.()
  })
  return {
    el,
    doc,
    calls,
    markDirtyCalls,
    q: (testId) => el.querySelector<HTMLElement>(`[data-testid="${testId}"]`),
    render,
  }
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 20))
  })
}

/** The reader types, then the editor area breaks on the next render. */
async function typeThenCrash(h: Harness) {
  await act(async () => {
    editorState.onChange?.(TYPED_TEXT)
  })
  h.render({ saveState: 'dirty' })
  expect(h.q('fake-md-editor')?.textContent).toBe(TYPED_TEXT)
  editorState.throwOnRender = true
  h.render({ saveState: 'dirty' })
  await flush()
}

const recoveryWrites = (h: Harness) =>
  h.calls.invokes.filter((c) => c.command === 'mobile_recovery_write')
const recoveryDiscards = (h: Harness) =>
  h.calls.invokes.filter((c) => c.command === 'mobile_recovery_discard')

describe('markdown editor error screen', () => {
  it('shows the error screen instead of a blank page when the editor throws on open', async () => {
    editorState.throwOnRender = true
    const h = await setup()
    await flush()
    const screen = h.q('md-error-screen')
    expect(screen).not.toBeNull()
    expect(screen?.textContent).toContain(ko('webEditorCrashed'))
    expect(h.q('md-error-back')?.textContent).toContain(ko('webEditorCrashBack'))
    expect(h.el.textContent?.trim()).not.toBe('')
  })

  it('clean document: nothing is written and back leaves directly', async () => {
    editorState.throwOnRender = true
    const h = await setup()
    await flush()
    expect(recoveryWrites(h)).toHaveLength(0)
    expect(h.q('md-error-screen')?.textContent).not.toContain(ko('webEditorCrashRecoverySaved'))
    expect(h.q('md-error-screen')?.textContent).not.toContain(ko('webEditorCrashRecoveryFailed'))
    await click(h.q('md-error-back'))
    expect(h.calls.order).toEqual(['onBack'])
    expect(h.markDirtyCalls).toEqual([])
  })

  it('a crash while editing keeps the last text as a recovery copy and leaves without the prompt', async () => {
    const h = await setup('ok')
    await typeThenCrash(h)
    expect(h.q('md-error-screen')).not.toBeNull()
    const writes = recoveryWrites(h)
    expect(writes).toHaveLength(1)
    const args = writes[0]!.args as { docKey: string; format: string; bytesBase64: string }
    expect(args.docKey).toBe(NOTE.docKey)
    expect(args.format).toBe('md')
    // from the app's last text state, not from the broken editor
    expect(Buffer.from(args.bytesBase64, 'base64').toString('utf8')).toBe(TYPED_TEXT)
    expect(h.q('md-error-screen')?.textContent).toContain(ko('webEditorCrashRecoverySaved'))

    h.calls.order.length = 0
    await click(h.q('md-error-back'))
    expect(h.calls.order).toEqual(['markDirty(false)', 'onBack'])
    expect(recoveryDiscards(h)).toHaveLength(0)
  })

  it.each(['throws', 'not-ok'] as const)(
    'recovery copy that fails (%s) is told and back goes through the unsaved prompt',
    async (failure) => {
      const h = await setup(failure)
      await typeThenCrash(h)
      expect(recoveryWrites(h)).toHaveLength(1)
      expect(h.q('md-error-screen')?.textContent).toContain(ko('webEditorCrashRecoveryFailed'))
      expect(h.q('md-error-screen')?.textContent).not.toContain(ko('webEditorCrashRecoverySaved'))
      h.calls.order.length = 0
      await click(h.q('md-error-back'))
      expect(h.calls.order).toEqual(['onBack'])
      expect(h.markDirtyCalls).not.toContain(false)
    },
  )

  it('logs the error with console.error but never the document text', async () => {
    const h = await setup('ok')
    await typeThenCrash(h)
    expect(errorSpy).toHaveBeenCalled()
    const logged = errorSpy.mock.calls
      .flat()
      .map((arg: unknown) => (arg instanceof Error ? `${arg.message}\n${arg.stack}` : String(arg)))
      .join('\n')
    expect(logged).toContain('editor render failed')
    expect(logged).not.toContain('secret')
    expect(logged).not.toContain('private typed words')
  })
})
