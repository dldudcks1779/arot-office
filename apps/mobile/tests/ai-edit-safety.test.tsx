// What an AI run may not do to the person at the screen: take the focus from what they are
// typing when it turns a viewed document to edit mode, or delete their words on "undo".
import { act, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { ToastRequest } from '../src/renderer/components/Toast'
import { markdownEditorKind } from '../src/renderer/editors/markdownKind'
import type { EditorAiRun, EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'

const SESSION: MobileDocSession = {
  sessionId: 'ai-safety',
  docKey: 'doc-ai-safety',
  name: 'note.md',
  ext: 'md',
  format: 'md',
  writable: true,
  ephemeral: false,
  uriHint: 'content://notes/note.md',
}
const TEXT = 'first line\n'

const cleanups: Array<() => void> = []
beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

async function setup(startMode: DocumentMode) {
  const transport: MobileTransport = {
    async invoke<T>(command: string): Promise<T> {
      if (command === 'mobile_read_file_bytes') {
        return { bytesBase64: Buffer.from(TEXT, 'utf8').toString('base64') } as T
      }
      return { ok: true } as T
    },
    async listen() {
      return () => {}
    },
  }
  const client = createMobileClient(transport)
  const toasts: Array<ToastRequest | string> = []
  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (toast) => void toasts.push(toast),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  const opened = await markdownEditorKind.open({ session: SESSION, client, isUntitled: false })
  const doc = opened.start(host)
  let mode: DocumentMode = startMode
  let enterEdit: () => void = () => {}
  function Screen(): ReactElement {
    const [shown, setShown] = useState<DocumentMode>(startMode)
    enterEdit = () => {
      mode = 'edit'
      setShown('edit')
    }
    const frame: EditorFrameProps = {
      docTitle: SESSION.name,
      docFormat: 'md',
      saveState: 'saved',
      mode: shown,
      canEdit: true,
      aiEnabled: true,
      aiPanelContent: null,
      onBack: () => {},
      onEnterEdit: enterEdit,
      onDone: () => {},
      onExitEdit: () => {},
      onSave: () => {},
      onSaveAs: () => {},
      onShare: () => {},
      onOpenBackups: () => {},
    }
    return (
      <MobileLocaleProvider lang="ko">
        <input data-testid="ai-input" />
        <doc.Workspace frame={frame} mode={shown} canEdit lang="ko" theme="light" />
      </MobileLocaleProvider>
    )
  }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root: Root = createRoot(el)
  act(() => root.render(<Screen />))
  cleanups.push(() => {
    act(() => root.unmount())
    el.remove()
    doc.dispose?.()
  })
  const undo: Array<{ summary: string; undo: () => boolean | void } | null> = []
  const run = await doc.createAiRun!({
    getMode: () => mode,
    getCapabilities: () => ({
      writable: true,
      encrypted: false,
      distribution: false,
      isUntitled: false,
    }),
    switchToEdit: () => enterEdit(),
    setUndo: (entry) => undo.push(entry),
    getLang: () => 'ko',
  })
  const textarea = () => el.querySelector<HTMLTextAreaElement>('[data-editor="markdown"] textarea')!
  return {
    run,
    undo,
    toasts,
    textarea,
    aiInput: el.querySelector<HTMLInputElement>('[data-testid="ai-input"]')!,
    enterEdit: () => act(() => enterEdit()),
    async type(text: string) {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      await act(async () => {
        set.call(textarea(), text)
        textarea().dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
  }
}

const append = (run: EditorAiRun, markdown: string) =>
  act(async () =>
    run.skill.executeTool({ id: markdown, name: 'append_markdown', input: { markdown } }),
  )

describe('an AI run that edits a viewed Markdown document', () => {
  it('leaves the focus in the AI input', async () => {
    const h = await setup('view')
    h.aiInput.focus()
    expect((await append(h.run, 'added')).isError).toBeFalsy()
    expect(h.textarea().value).toContain('added')
    expect(document.activeElement).toBe(h.aiInput)
  })

  it('[Edit] still puts the focus in the document', async () => {
    const h = await setup('view')
    h.aiInput.focus()
    h.enterEdit()
    expect(document.activeElement).toBe(h.textarea())
  })
})

describe('the number of places on the change card', () => {
  it('is never smaller than the changes it goes through', async () => {
    const h = await setup('edit')
    await h.type('- [ ] one\n- [ ] two\n')
    const input = { find: '- [ ] one\n- [ ] two', replace: '- [x] one\n- [x] two' }
    await act(async () => h.run.skill.executeTool({ id: 'r', name: 'replace_text', input }))
    expect(h.undo.at(-1)!.summary).toBe('AI가 2곳을 고쳤습니다.')
  })
})

describe("the undo of an AI run's change card", () => {
  it('takes back every edit of the run', async () => {
    const h = await setup('edit')
    await append(h.run, 'one')
    await append(h.run, 'two')
    await act(async () => void h.undo.at(-1)!.undo())
    expect(h.textarea().value).toBe(TEXT)
    expect(h.undo.at(-1)).toBeNull()
  })

  it('leaves what the person wrote in the document since', async () => {
    const h = await setup('edit')
    await append(h.run, 'one')
    await h.type(`${h.textarea().value}\n\nmy own words`)
    await act(async () => void h.undo.at(-1)!.undo())
    expect(h.textarea().value).not.toContain('one')
    expect(h.textarea().value).toContain('my own words')
    expect(h.textarea().value.startsWith(TEXT)).toBe(true)
    expect(h.toasts).toEqual([])
  })

  it('is refused, and deletes nothing, once the person has written inside its words', async () => {
    const h = await setup('edit')
    await append(h.run, 'one line of the AI')
    const mine = h.textarea().value.replace('line of the AI', 'line of mine, then the AI')
    await h.type(mine)
    const entry = h.undo.at(-1)!
    let answer: boolean | void = undefined
    await act(async () => {
      answer = entry.undo()
    })
    expect(answer).toBe(false)
    expect(h.textarea().value).toBe(mine)
    expect(h.undo.at(-1)).toBe(entry)
    expect(h.toasts).toEqual([{ message: translateMobile('ko', 'aiUndoRefused'), tone: 'error' }])
  })
})
