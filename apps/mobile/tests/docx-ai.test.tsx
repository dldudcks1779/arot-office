import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import type * as ToolsModule from '../src/renderer/ai/tools'
import type { MobileAiToolAvailability, MobileAiTools } from '../src/renderer/ai/tools'
import { createDocxEditorKind, type DocxParts } from '../src/renderer/editors/docx/docxKind'
import {
  DOCX_AI_UNIT_CHARS,
  docxEditorText,
  docxParsedText,
  splitDocxText,
} from '../src/renderer/editors/docx/docxAiText'
import type { DocxEditorHandle } from '../src/renderer/editors/docx/contract'
import { parseDocxForRead } from '../src/renderer/editors/docx/read/parse'
import { docxSave } from '../src/renderer/editors/docx/save'
import type {
  EditorAiContext,
  EditorDocument,
  EditorFrameProps,
  EditorHost,
} from '../src/renderer/editors/editorKind'
import { findEditorKind } from '../src/renderer/editors/registry'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

// Read-only AI for Word documents: the AI reads the body and table text as shown on screen
// (no tracked deletions, no comments, no pictures) and has no tool that edits.

vi.mock('../src/renderer/editors/docx/page/PageView', () => ({
  default: () => <div data-testid="word-fake-pages">Page surface</div>,
}))

const stub = vi.hoisted(() => ({ tools: null as MobileAiTools | null }))

vi.mock('../src/renderer/ai/tools', async (importOriginal) => {
  const real = await importOriginal<typeof ToolsModule>()
  return { ...real, getMobileAiTools: () => stub.tools ?? real.getMobileAiTools() }
})

function fakeTools(availability: MobileAiToolAvailability): MobileAiTools {
  const off = async () => ({ error: 'off in this test', errorCode: 'unavailable' as const })
  return {
    availability: () => availability,
    webSearch: off,
    imageSearch: off,
    readUrl: off,
    fetchImage: off,
    generateImage: off,
    analyzeMedia: off,
    attachments: () => [],
  } as unknown as MobileAiTools
}

beforeEach(() => {
  stub.tools = fakeTools({ web: true, imageGeneration: true, pictureAnalysis: true })
})

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const cell = (text: string) => `<w:tc>${p(text)}</w:tc>`
const table = (rows: string[][]) =>
  `<w:tbl><w:tblGrid>${rows[0]!.map(() => '<w:gridCol w:w="2000"/>').join('')}</w:tblGrid>${rows
    .map((row) => `<w:tr>${row.map(cell).join('')}</w:tr>`)
    .join('')}</w:tbl>`
const settingsPart = (content: string) => ({
  path: 'word/settings.xml',
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  xml: `<w:settings xmlns:w="${W}">${content}</w:settings>`,
})
const SETTINGS_REL =
  '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'

const TRACKED_BODY =
  '<w:p><w:r><w:t xml:space="preserve">Keep </w:t></w:r>' +
  '<w:ins w:id="1" w:author="A"><w:r><w:t xml:space="preserve">inserted </w:t></w:r></w:ins>' +
  '<w:del w:id="2" w:author="A"><w:r><w:delText xml:space="preserve">REMOVEDWORD </w:delText></w:r></w:del>' +
  '<w:r><w:t>end</w:t></w:r></w:p>'

const COMMENTED_BODY =
  '<w:p><w:r><w:t xml:space="preserve">Before </w:t></w:r><w:commentRangeStart w:id="1"/>' +
  '<w:r><w:t>noted</w:t></w:r><w:commentRangeEnd w:id="1"/>' +
  '<w:r><w:commentReference w:id="1"/></w:r><w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>'
const COMMENTS_PART = {
  path: 'word/comments.xml',
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
  xml: `<w:comments xmlns:w="${W}"><w:comment w:id="1" w:author="Bob"><w:p><w:r><w:t>SECRETCOMMENT</w:t></w:r></w:p></w:comment></w:comments>`,
}

describe('Word text for the AI', () => {
  it('reads paragraphs and tables in document order', async () => {
    const parsed = await parseDocxForRead(
      await buildDocx({
        bodyXml:
          p('Intro paragraph') +
          table([
            ['Name', 'Score'],
            ['Kim', '90'],
          ]) +
          p('Closing paragraph'),
      }),
    )
    const text = docxParsedText(parsed)
    const at = (needle: string) => text.indexOf(needle)
    expect(at('Intro paragraph')).toBeGreaterThanOrEqual(0)
    expect(text).toContain('Name | Score')
    expect(text).toContain('Kim | 90')
    expect(at('Intro paragraph')).toBeLessThan(at('Name | Score'))
    expect(at('Kim | 90')).toBeLessThan(at('Closing paragraph'))
  })

  it('gives tracked-change text as shown, without the deleted text', async () => {
    const parsed = await parseDocxForRead(await buildDocx({ bodyXml: TRACKED_BODY }))
    const text = docxParsedText(parsed)
    expect(text).toContain('Keep inserted end')
    expect(text).not.toContain('REMOVEDWORD')
  })

  it('leaves out comments and pictures', async () => {
    const parsed = await parseDocxForRead(
      await buildDocx({ bodyXml: COMMENTED_BODY, extraParts: [COMMENTS_PART], withImage: true }),
    )
    expect(parsed.comments.length).toBe(1)
    const text = docxParsedText(parsed)
    expect(text).toContain('Before noted after')
    expect(text).not.toContain('SECRETCOMMENT')
    expect(text).not.toContain('data:image')
    expect(text).not.toContain(TINY_PNG_BASE64.slice(0, 16))
  })

  it('reads the flow editor document without deleted or hidden text', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'docHeading',
          content: [{ type: 'text', text: 'Title' }],
        },
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'Shown ' },
            { type: 'text', text: 'GONE', marks: [{ type: 'del', attrs: { author: 'A' } }] },
            {
              type: 'text',
              text: 'HIDDEN',
              marks: [{ type: 'docTextStyle', attrs: { vanish: true } }],
            },
            { type: 'text', text: 'text', marks: [{ type: 'comment', attrs: { id: '1' } }] },
            { type: 'docInlineImage', attrs: { src: 'data:image/png;base64,AAAA' } },
          ],
        },
        {
          type: 'docTable',
          content: [
            {
              type: 'docTableRow',
              content: [
                {
                  type: 'docTableCell',
                  content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'A1' }] }],
                },
                {
                  type: 'docTableCell',
                  content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'B1' }] }],
                },
              ],
            },
          ],
        },
        { type: 'docProtected', attrs: { blockType: 'image', label: 'Image', previewText: '' } },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Last' }] },
      ],
    }
    const text = docxEditorText(doc)
    expect(text).toBe('Title\nShown text\nA1 | B1\nLast')
  })

  it('splits long text into parts the model can read one by one', () => {
    const line = 'x'.repeat(999)
    const text = Array.from({ length: 50 }, () => line).join('\n')
    const parts = splitDocxText(text)
    expect(DOCX_AI_UNIT_CHARS).toBe(20000)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((part) => part.length <= DOCX_AI_UNIT_CHARS)).toBe(true)
    expect(parts.join('\n')).toBe(text)
    expect(splitDocxText('')).toEqual([])
  })
})

const session: MobileDocSession = {
  sessionId: 'word',
  docKey: 'word-key',
  name: 'word.docx',
  ext: 'docx',
  format: 'docx',
  writable: true,
  ephemeral: false,
}

const client = {
  readFileBytes: async () => ({ bytesBase64: 'AQID' }),
} as unknown as MobileClient

const host: EditorHost = {
  client,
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

const aiContext: EditorAiContext = {
  getMode: () => 'view',
  getCapabilities: () => ({
    writable: true,
    encrypted: false,
    distribution: false,
    isUntitled: false,
  }),
  switchToEdit: vi.fn(),
  setUndo: vi.fn(),
  getLang: () => 'en',
}

const READ_ONLY_TOOLS = ['list_units', 'read_unit', 'web_search', 'read_url']

async function openWith(
  bytes: Uint8Array,
  parts: Partial<DocxParts> = {},
  clientExtra: Record<string, unknown> = {},
) {
  const kind = createDocxEditorKind({
    loadParts: async () => ({
      mount: null,
      save: docxSave,
      buildRecovery: null,
      Toolbar: null,
      ...parts,
    }),
    parse: (input) => ({
      result: parseDocxForRead(input).then(
        (parsed) => ({ parsed }),
        () => ({ error: 'docxReadDamaged' as const }),
      ),
      dispose() {},
    }),
  })
  const opened = await kind.open({
    session,
    client: {
      readFileBytes: async () => ({ bytesBase64: toBase64(bytes) }),
      ...clientExtra,
    } as never,
    isUntitled: false,
  })
  return opened.start(host)
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

async function settle(doc: EditorDocument) {
  // the AI run waits for the parse, so creating one settles the open
  await doc.createAiRun?.(aiContext).catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('Word read-only AI', () => {
  it('shows the AI for Word documents and lets it only read', () => {
    const kind = findEditorKind('docx')!
    expect(kind.hasAi).toBe(true)
    expect(kind.aiEditing).toBe('readOnly')
  })

  it('reads the document and offers no editing or picture tool', async () => {
    const doc = await openWith(
      await buildDocx({ bodyXml: p('Quarterly report body') + table([['Q1', '12']]) }),
    )
    try {
      const run = await doc.createAiRun!(aiContext)
      const names = run.skill.tools.map((tool) => tool.name)
      expect(names).toEqual(expect.arrayContaining(['list_units', 'read_unit']))
      for (const name of names) expect(READ_ONLY_TOOLS).toContain(name)
      expect(names.some((name) => /image|picture|edit|replace|insert|delete/i.test(name))).toBe(
        false,
      )
      const context = run.skill.buildContext!()
      expect(context).toContain('Quarterly report body')
      expect(context).toContain('Q1 | 12')
      const listed = await run.skill.executeTool({ id: '1', name: 'list_units', input: {} })
      expect(listed.isError).toBeFalsy()
      const read = await run.skill.executeTool({ id: '2', name: 'read_unit', input: { index: 1 } })
      expect(read.output).toContain('Quarterly report body')
      expect('mutated' in read && read.mutated).toBeFalsy()
    } finally {
      doc.dispose?.()
    }
  })

  it('has no readable text for an empty document', async () => {
    const doc = await openWith(await buildDocx({ bodyXml: '<w:p/>' }))
    try {
      const run = await doc.createAiRun!(aiContext)
      expect(run.skill.buildContext!()).toContain('no readable text')
    } finally {
      doc.dispose?.()
    }
  })

  it.each([
    ['edit protection', '<w:documentProtection w:edit="readOnly" w:enforcement="1"/>'],
    ['tracked changes', '<w:trackRevisions/>'],
  ])('keeps the AI for a document opened read-only for %s', async (_name, settings) => {
    const doc = await openWith(
      await buildDocx({
        bodyXml: TRACKED_BODY,
        extraParts: [settingsPart(settings)],
        extraRels: SETTINGS_REL,
      }),
    )
    try {
      await settle(doc)
      expect(doc.editable).toBe(false)
      expect(doc.aiAvailable).not.toBe(false)
      const run = await doc.createAiRun!(aiContext)
      expect(run.skill.buildContext!()).toContain('Keep inserted end')
      expect(run.skill.buildContext!()).not.toContain('REMOVEDWORD')
    } finally {
      doc.dispose?.()
    }
  })

  it('hides the AI for a document that cannot be read', async () => {
    const doc = await openWith(Uint8Array.of(0x50, 0x4b, 3, 4, 0, 0))
    try {
      await settle(doc)
      expect(doc.aiAvailable).toBe(false)
      await expect(doc.createAiRun!(aiContext)).rejects.toThrow()
    } finally {
      doc.dispose?.()
    }
  })

  it('reads unsaved edits from the flow editor, not the file', async () => {
    let editedDoc: unknown = null
    let changed = () => {}
    const handle = {
      onChange: (listener: () => void) => {
        changed = listener
        return () => {}
      },
      onSelectionChange: () => () => {},
      getSelectionState: () => ({ canUndo: false, canRedo: false }),
      isDirty: () => editedDoc !== null,
      getSaveInput: () => ({ doc: editedDoc }),
      destroy: vi.fn(),
      setEditable: vi.fn(),
      markSaved: vi.fn(),
    } as unknown as DocxEditorHandle
    const mount = vi.fn(async (options: { container: HTMLElement }) => {
      options.container.textContent = 'Editing surface'
      return handle
    })
    const doc = await openWith(await buildDocx({ bodyXml: p('Text on disk') }), {
      mount,
      Toolbar: () => <div data-testid="word-fake-toolbar" />,
    })
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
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
      const Workspace = doc.Workspace
      await act(async () => {
        root.render(
          <MobileLocaleProvider lang="en">
            <BackStackProvider>
              <Workspace
                frame={frame}
                mode={mode}
                canEdit={frame.canEdit}
                lang="en"
                theme="light"
              />
            </BackStackProvider>
          </MobileLocaleProvider>,
        )
      })
    }
    try {
      await settle(doc)
      expect(doc.editable).toBe(true)
      await render('view')
      await render('edit')
      await vi.waitFor(async () => {
        await act(async () => {})
        expect(mount).toHaveBeenCalled()
      })
      const run = await doc.createAiRun!(aiContext)
      expect(run.skill.buildContext!()).toContain('Text on disk')
      editedDoc = {
        type: 'doc',
        content: [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Typed on the phone' }] },
        ],
      }
      changed()
      expect(run.skill.buildContext!()).toContain('Typed on the phone')
      expect(run.skill.buildContext!()).not.toContain('Text on disk')
    } finally {
      await act(async () => root.unmount())
      doc.dispose?.()
      container.remove()
      localStorage.removeItem('ieum.mobile.hwpLayout')
      vi.unstubAllGlobals()
    }
  }, 60_000)

  it('does not ask the editor for its save input while a save is under way', async () => {
    let editedDoc: unknown = null
    let changed = () => {}
    const getSaveInput = vi.fn(() => ({ doc: editedDoc }))
    const handle = {
      onChange: (listener: () => void) => {
        changed = listener
        return () => {}
      },
      onSelectionChange: () => () => {},
      getSelectionState: () => ({ canUndo: false, canRedo: false }),
      isDirty: () => editedDoc !== null,
      getSaveInput,
      destroy: vi.fn(),
      setEditable: vi.fn(),
      markSaved: vi.fn(),
    } as unknown as DocxEditorHandle
    const mount = vi.fn(async (options: { container: HTMLElement }) => {
      options.container.textContent = 'Editing surface'
      return handle
    })
    let finishBuild: (bytes: Uint8Array) => void = () => {}
    const save = {
      checkEditable: async () => ({ editable: true as const }),
      buildBytes: () =>
        new Promise<Uint8Array>((resolve) => {
          finishBuild = resolve
        }),
      verify: async () => {},
    }
    const saveFileBytes = vi.fn(async () => ({}))
    const doc = await openWith(
      await buildDocx({ bodyXml: p('Text on disk') }),
      {
        mount,
        save: save as never,
        Toolbar: () => <div data-testid="word-fake-toolbar" />,
      },
      { saveFileBytes },
    )
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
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
      const Workspace = doc.Workspace
      await act(async () => {
        root.render(
          <MobileLocaleProvider lang="en">
            <BackStackProvider>
              <Workspace
                frame={frame}
                mode={mode}
                canEdit={frame.canEdit}
                lang="en"
                theme="light"
              />
            </BackStackProvider>
          </MobileLocaleProvider>,
        )
      })
    }
    try {
      await settle(doc)
      await render('view')
      await render('edit')
      await vi.waitFor(async () => {
        await act(async () => {})
        expect(mount).toHaveBeenCalled()
      })
      editedDoc = {
        type: 'doc',
        content: [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Typed before saving' }] },
        ],
      }
      changed()
      const run = await doc.createAiRun!(aiContext)
      const saving = doc.save!({ session, dirty: true, isUntitled: false } as never, false)
      await vi.waitFor(() => expect(getSaveInput).toHaveBeenCalled())
      const callsBySave = getSaveInput.mock.calls.length
      // typing goes on while the save is written (a composition does not bump the revision)
      editedDoc = {
        type: 'doc',
        content: [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Typed during the save' }] },
        ],
      }
      const context = run.skill.buildContext!()
      expect(getSaveInput.mock.calls.length).toBe(callsBySave)
      expect(context).not.toContain('Typed during the save')
      finishBuild(Uint8Array.of(1, 2, 3))
      await saving
    } finally {
      await act(async () => root.unmount())
      doc.dispose?.()
      container.remove()
      localStorage.removeItem('ieum.mobile.hwpLayout')
      vi.unstubAllGlobals()
    }
  }, 60_000)
})
