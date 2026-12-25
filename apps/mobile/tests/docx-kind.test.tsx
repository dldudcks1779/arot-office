import { act, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { buildBlankDocx, paperSizeForLocale, parseDocx } from '@genoffice/docx-engine'
import {
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import { initialDocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { defaultEastAsiaFontFor } from '../../docs/src/renderer/font-list'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { createDocxEditorKind, type DocxParts } from '../src/renderer/editors/docx/docxKind'
import { mountDocxEditor } from '../src/renderer/editors/docx/editor'
import { documentOpenErrorKey } from '../src/renderer/editors/docx/read/errors'
import { parseDocxForRead } from '../src/renderer/editors/docx/read/parse'
import { DOCX_READ_MAX_BYTES } from '../src/renderer/editors/docx/read/limits'
import {
  buildDocxRecoveryBytes,
  docxSave,
  DOCX_EDIT_MAX_BYTES,
} from '../src/renderer/editors/docx/save'
import type { DocxEditorHandle } from '../src/renderer/editors/docx/contract'
import type { EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'
import { findEditorKind, openableExtensions } from '../src/renderer/editors/registry'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

vi.mock('../src/renderer/editors/docx/page/PageView', () => ({
  default: function FakePages({
    savedBytes,
    unsavedBytes,
    since,
  }: {
    savedBytes: Uint8Array | null
    unsavedBytes: () => Promise<Uint8Array | null>
    since?: number
  }) {
    const [unsaved, setUnsaved] = useState<Uint8Array | null>(null)
    // as the real pages do: asked once, when they come on screen
    useEffect(() => void unsavedBytes().then(setUnsaved), [unsavedBytes])
    return (
      <div data-testid="word-fake-pages" data-since={since} data-unsaved={unsaved?.join()}>
        {savedBytes ? 'Saved pages' : 'Page surface'}
      </div>
    )
  },
}))

const session: MobileDocSession = {
  sessionId: 'word',
  docKey: 'word-key',
  name: 'word.docx',
  ext: 'docx',
  format: 'docx',
  writable: true,
  ephemeral: false,
}

function parts() {
  const handle = {
    onChange: () => () => {},
    onSelectionChange: () => () => {},
    getSelectionState: () => ({ canUndo: false, canRedo: false }),
    isDirty: () => true,
    getSaveInput: () => ({ model: 'draft' }),
    destroy: vi.fn(),
    setEditable: vi.fn(),
    markSaved: vi.fn(),
  } as unknown as DocxEditorHandle
  return {
    handle,
    mount: vi.fn(async (options: { container: HTMLElement }) => {
      options.container.textContent = 'Editing surface'
      return handle
    }),
    save: {
      checkEditable: vi.fn(async () => ({ editable: true })),
      buildBytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
      verify: vi.fn(async () => {}),
    },
    buildRecovery: vi.fn(async () => new Uint8Array([4, 5, 6])),
    Toolbar: () => <div data-testid="word-fake-toolbar" />,
  }
}

const request = {
  session,
  isUntitled: false,
  client: {
    readFileBytes: async () => ({ bytesBase64: 'AQID' }),
    saveFileBytes: vi.fn(async () => ({ ok: true })),
    recoveryWrite: vi.fn(async () => ({ ok: true })),
  } as unknown as MobileClient,
}

const host: EditorHost = {
  client: request.client,
  markDirty: vi.fn(),
  updateSession: vi.fn(),
  setNotice: vi.fn(),
  showToast: vi.fn(),
  contentChanged: vi.fn(),
  refreshHome: vi.fn(async () => {}),
  openSession: vi.fn(async () => {}),
  translate: (key, params) => translateMobile('en', key, params),
  windowClass: () => 'compact',
}

it('registers DOCX for open and creation with read-only AI and maps legacy DOC errors', () => {
  const kind = findEditorKind('docx')!
  expect(openableExtensions()).toContain('docx')
  expect(openableExtensions()).not.toContain('doc')
  expect(kind.labelKey).toBe('docxReadKindLabel')
  expect(kind.createFormats).toEqual(['docx'])
  expect(kind.hasAi).toBe(true)
  expect(kind.aiEditing).toBe('readOnly')
  expect(DOCX_READ_MAX_BYTES).toBe(DOCX_EDIT_MAX_BYTES)
  expect(
    documentOpenErrorKey(
      new MobileCommandError({ code: 'INVALID_ARGUMENT', messageKey: 'mobile.format.legacyDoc' }),
    ),
  ).toBe('docxReadLegacy')
})

it('creates a desktop-compatible DOCX and reopens first-save and recovery bytes', async () => {
  const slots = parts()
  const readFileBytes = vi.fn(async () => ({ bytesBase64: '' }))
  const untitled = {
    ...session,
    name: 'Untitled.docx',
    docKey: 'untitled-word',
    writable: false,
  }
  const savedSession = { ...session, name: 'first-save.docx' }
  const saveAsFileBytes = vi.fn(async (_input: { bytesBase64: string }) => savedSession)
  const recoveryWrite = vi.fn(async (_input: { bytesBase64: string }) => ({ ok: true }))
  const client = { readFileBytes, saveAsFileBytes, recoveryWrite } as unknown as MobileClient
  const updateSession = vi.fn()
  const mount = vi.fn(mountDocxEditor)
  const kind = createDocxEditorKind({
    loadParts: async () => ({
      mount,
      save: docxSave,
      buildRecovery: buildDocxRecoveryBytes,
      Toolbar: slots.Toolbar,
    }),
    parse: (bytes) => ({
      result: parseDocxForRead(bytes).then((parsed) => ({ parsed })),
      dispose() {},
    }),
  })
  const openRequest = { session: untitled, client, isUntitled: true, lang: 'ko' as const }
  const state = {
    session: untitled,
    isUntitled: true,
    dirty: false,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
  }
  const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  if (!globalThis.CSS?.escape) {
    vi.stubGlobal('CSS', { escape: (value: string) => value })
  }
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const opened = await kind.open(openRequest)
  const doc = opened.start({ ...host, client, updateSession })
  try {
    expect(opened.noticeKey).toBeNull()
    const Workspace = doc.Workspace
    const mode = initialDocumentMode(state)
    const frame: EditorFrameProps = {
      docTitle: untitled.name,
      docFormat: 'docx',
      saveState: 'saved',
      mode,
      canEdit: doc.editable === true,
      aiEnabled: false,
      aiPanelContent: null,
      onBack: vi.fn(),
      onEnterEdit: vi.fn(),
      onDone: vi.fn(),
      onExitEdit: vi.fn(),
      onSave: vi.fn(),
      onShare: vi.fn(),
      onOpenBackups: vi.fn(),
    }
    await act(async () => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>
            <Workspace frame={frame} mode={mode} canEdit={frame.canEdit} lang="ko" theme="light" />
          </BackStackProvider>
        </MobileLocaleProvider>,
      )
    })
    await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(1), { timeout: 5000 })
    const editor = await mount.mock.results[0]!.value
    await vi.waitFor(
      async () => {
        await act(async () => {})
        expect(container.querySelector('.ProseMirror[contenteditable="true"]')).not.toBeNull()
      },
      { timeout: 5000 },
    )
    const { originalBytes } = mount.mock.calls[0]![0]
    const actual = await JSZip.loadAsync(originalBytes)
    const desktop = await JSZip.loadAsync(
      await buildBlankDocx({
        eastAsiaFont: defaultEastAsiaFontFor('ko'),
        paperSize: paperSizeForLocale('en-US'),
      }),
    )
    expect(Object.keys(actual.files).sort()).toEqual(Object.keys(desktop.files).sort())
    for (const part of Object.values(desktop.files)) {
      if (part.dir || part.name === 'docProps/core.xml') continue
      expect(await actual.file(part.name)?.async('string'), part.name).toBe(
        await part.async('string'),
      )
    }
    await act(async () => editor.commands.insertText('First mobile Word document'))
    expect(editor.isDirty()).toBe(true)
    const changed = { ...state, dirty: true }
    await doc.writeRecovery?.(changed)
    expect(recoveryWrite).toHaveBeenCalledWith({
      docKey: untitled.docKey,
      format: 'docx',
      title: untitled.name,
      bytesBase64: expect.any(String),
    })
    await act(async () => {
      expect(await doc.save?.(changed, false)).toBe(true)
    })
    expect(saveAsFileBytes).toHaveBeenCalledWith({
      sessionId: untitled.sessionId,
      format: 'docx',
      suggestedName: untitled.name,
      bytesBase64: expect.any(String),
    })
    expect(updateSession).toHaveBeenCalledWith({
      session: savedSession,
      isUntitled: false,
      dirty: false,
    })
    for (const call of [saveAsFileBytes.mock.calls[0]!, recoveryWrite.mock.calls[0]!]) {
      const [payload] = call
      const reopened = await parseDocx(new Uint8Array(Buffer.from(payload.bytesBase64, 'base64')))
      expect(reopened.blocks[0]?.runs?.map((run) => run.text).join('')).toBe(
        'First mobile Word document',
      )
    }
  } finally {
    await act(async () => root.unmount())
    doc.dispose?.()
    language.mockRestore()
    canvas.mockRestore()
    vi.unstubAllGlobals()
    container.remove()
  }
})

it.each(['mount', 'save', 'Toolbar'] as const)(
  'keeps view-only when the %s slot is missing',
  async (missing) => {
    const ready = parts()
    const slots = { ...ready, [missing]: null }
    const kind = createDocxEditorKind({
      loadParts: async () => slots,
      parse: () => ({ result: Promise.resolve(null), dispose: vi.fn() }),
    })
    const doc = (await kind.open(request)).start(host)
    try {
      expect(doc.editable).toBe(false)
      expect(ready.mount).not.toHaveBeenCalled()
    } finally {
      doc.dispose?.()
    }
  },
)

it('opens in view mode, mounts the editable surface and saves only verified bytes', async () => {
  const slots = parts()
  let allowEditing = () => {}
  const pendingDecision = new Promise<{ editable: boolean }>((resolve) => {
    allowEditing = () => resolve({ editable: true })
  })
  slots.save.checkEditable.mockReturnValueOnce(pendingDecision)
  const parsed = await parseDocxForRead(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Reading surface</w:t></w:r></w:p>' }),
  )
  const cancel = vi.fn()
  const kind = createDocxEditorKind({
    loadParts: async () => slots satisfies DocxParts,
    parse: () => ({ result: Promise.resolve({ parsed }), dispose: cancel }),
  })
  const opened = await kind.open(request)
  expect(opened.noticeKey).toBe('docxReadLayout')
  const doc = opened.start(host)
  const Workspace = doc.Workspace
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const render = async (mode: 'view' | 'edit') => {
    const frame: EditorFrameProps = {
      docTitle: session.name,
      docFormat: 'docx',
      saveState: 'saved',
      mode,
      canEdit: doc.editable === true,
      aiEnabled: false,
      aiPanelContent: null,
      onBack: vi.fn(),
      onEnterEdit: vi.fn(),
      onDone: vi.fn(),
      onExitEdit: vi.fn(),
      onSave: vi.fn(),
      onShare: vi.fn(),
      onOpenBackups: vi.fn(),
    }
    await act(async () => {
      root.render(
        <MobileLocaleProvider lang="en">
          <BackStackProvider>
            <Workspace frame={frame} mode={mode} canEdit={frame.canEdit} lang="en" theme="light" />
          </BackStackProvider>
        </MobileLocaleProvider>,
      )
    })
  }
  const wait = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => {})
      check()
    })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  try {
    await render('view')
    await wait(() => expect(container.textContent).toContain('Page surface'))
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid="view-tool-flowView"]')!.click(),
    )
    await wait(() => expect(container.textContent).toContain('Reading surface'))
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid="view-tool-fontBigger"]')!.click(),
    )
    const sizeOwner = container.querySelector<HTMLElement>('.m-docx-workspace')!
    expect(parseFloat(sizeOwner.style.getPropertyValue('--docx-text-size'))).toBeCloseTo(1.35)
    expect(sizeOwner.contains(container.querySelector('.m-docx-flow'))).toBe(true)
    expect(container.querySelector('[data-testid="editor-mode-toggle"]')).toBeNull()
    expect(slots.mount).not.toHaveBeenCalled()
    expect(slots.save.checkEditable).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), parsed)
    await act(async () => allowEditing())
    await wait(() =>
      expect(container.querySelector('[data-testid="editor-mode-toggle"]')).not.toBeNull(),
    )
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid="view-tool-pageView"]')!.click(),
    )
    await wait(() => expect(container.textContent).toContain('Page surface'))
    await render('edit')
    await wait(() =>
      expect(container.querySelector('[data-testid="word-fake-toolbar"]')).not.toBeNull(),
    )
    expect(container.querySelector('[data-testid="phone-quick-toolbar"]')).toBeNull()
    expect(sizeOwner.contains(container.querySelector('.m-docx-editor'))).toBe(true)
    expect(slots.handle.setEditable).toHaveBeenCalledWith(true)
    const state = {
      session,
      isUntitled: false,
      dirty: true,
      encrypted: false,
      distribution: false,
      trackingDropped: false,
    }
    await doc.writeRecovery?.(state)
    expect(slots.buildRecovery).toHaveBeenCalledWith({ model: 'draft' }, new Uint8Array([1, 2, 3]))
    expect(slots.save.buildBytes).not.toHaveBeenCalled()
    expect(request.client.recoveryWrite).toHaveBeenCalledWith({
      docKey: 'word-key',
      format: 'docx',
      title: 'word.docx',
      bytesBase64: 'BAUG',
    })
    // Back leaves editing without saving: the pages show the edits, and nothing counts as saved
    const pages = () => container.querySelector<HTMLElement>('[data-testid="word-fake-pages"]')
    await render('view')
    await wait(() => expect(pages()?.dataset.unsaved).toBe('1,2,3'))
    expect(slots.save.buildBytes).toHaveBeenLastCalledWith(
      { model: 'draft' },
      new Uint8Array([1, 2, 3]),
    )
    expect(slots.handle.markSaved).not.toHaveBeenCalled()
    expect(request.client.saveFileBytes).not.toHaveBeenCalled()
    await render('edit')
    slots.save.verify.mockRejectedValueOnce(new Error('invalid output'))
    await expect(doc.save?.(state, false)).rejects.toThrow('invalid output')
    expect(request.client.saveFileBytes).not.toHaveBeenCalled()
    await expect(doc.save?.(state, false)).resolves.toBe(true)
    expect(request.client.saveFileBytes).toHaveBeenCalledWith('word', 'AQID')
    await render('view')
    await wait(() => expect(container.textContent).toContain('Saved pages'))
    expect(container.querySelector('.m-docx-editor')?.hasAttribute('hidden')).toBe(true)
    expect(slots.handle.setEditable).toHaveBeenLastCalledWith(false)
  } finally {
    await act(async () => root.unmount())
    doc.dispose?.()
    container.remove()
    localStorage.removeItem('ieum.mobile.hwpLayout')
    vi.unstubAllGlobals()
  }
  expect(cancel).toHaveBeenCalledOnce()
  expect(slots.handle.destroy).toHaveBeenCalledOnce()
}, 120_000)

it('waits once from the moment the file is opened, through every stage', async () => {
  const parsed = await parseDocxForRead(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Text</w:t></w:r></w:p>' }),
  )
  let finish!: (value: { parsed: typeof parsed }) => void
  const result = new Promise<{ parsed: typeof parsed }>((resolve) => {
    finish = resolve
  })
  let clock = 5000
  const now = vi.spyOn(Date, 'now').mockImplementation(() => clock)
  const kind = createDocxEditorKind({
    loadParts: async () => {
      // the code and the file took longer than the delay of the placeholder
      clock += 400
      return parts() satisfies DocxParts
    },
    parse: () => ({ result, dispose: vi.fn() }),
  })
  const doc = (await kind.open(request)).start(host)
  const Workspace = doc.Workspace
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const frame: EditorFrameProps = {
    docTitle: session.name,
    docFormat: 'docx',
    saveState: 'saved',
    mode: 'view',
    canEdit: false,
    aiEnabled: false,
    aiPanelContent: null,
    onBack: vi.fn(),
    onEnterEdit: vi.fn(),
    onDone: vi.fn(),
    onExitEdit: vi.fn(),
    onSave: vi.fn(),
    onShare: vi.fn(),
    onOpenBackups: vi.fn(),
  }
  const skeleton = () => container.querySelector('[data-testid="ds-doc-skeleton"]')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  try {
    // stage 1, the code of the screen: shown without another wait
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <BackStackProvider>
            <Workspace frame={frame} mode="view" canEdit={false} lang="en" theme="light" />
          </BackStackProvider>
        </MobileLocaleProvider>,
      ),
    )
    expect(skeleton()).not.toBeNull()
    // stage 2, reading the document
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(container.querySelector('[data-testid="docx-workspace"]')).not.toBeNull()
    })
    expect(skeleton()).not.toBeNull()
    // stage 3, laying out the pages
    finish({ parsed })
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(
        container.querySelector('[data-testid="word-fake-pages"]')?.getAttribute('data-since'),
      ).toBe('5000')
    })
  } finally {
    await act(async () => root.unmount())
    doc.dispose?.()
    container.remove()
    now.mockRestore()
    vi.unstubAllGlobals()
  }
}, 120_000)
