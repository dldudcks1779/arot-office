// Read-only AI over an EPUB book (track D, T6c): the chapter on screen is the context, other
// chapters are read one at a time by unit, titled from the table of contents, a picture-only
// book has no readable text, and the skill has no tool that changes the book. Books are built
// with jszip; no provider is called.
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const sample = new TextEncoder().encode('')
  globalThis.Uint8Array = sample.constructor as Uint8ArrayConstructor
  globalThis.ArrayBuffer = sample.buffer.constructor as ArrayBufferConstructor
})

const searchSpy = vi.hoisted(() => ({ calls: 0 }))

// Counts the chapter reads behind the AI reader; the text itself comes from the real function.
vi.mock('../src/renderer/editors/readers/epub/search', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../src/renderer/editors/readers/epub/search')>()
  return {
    ...actual,
    chapterSearchText: (...args: Parameters<typeof actual.chapterSearchText>) => {
      searchSpy.calls += 1
      return actual.chapterSearchText(...args)
    },
  }
})

import JSZip from 'jszip'
import type { AgentSkill, AgentToolCall } from '@genoffice/agent-core'
import type { ReaderPosition } from '@genoffice/mobile-bridge/readers'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { EditorAiContext, EditorHost } from '../src/renderer/editors/editorKind'
import { epubEditorKind } from '../src/renderer/editors/readers/epub/epubKind'
import {
  createEpubAiReader,
  readEpubForAi,
  type EpubAiSource,
} from '../src/renderer/editors/readers/epub/epubAiText'
import { translateMobile } from '../src/renderer/i18n'
import type { MobileStringKey } from '../src/renderer/i18n/strings'
// Loaded up front so the lazy imports inside createAiRun do not pay the transform cost in a test.
import '../src/renderer/ai/readOnlyDocSkill'
import '../src/renderer/editors/readers/epub/EpubWorkspace'
import '../src/renderer/editors/readers/epub/search'

const CONTAINER_XML =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
  '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
  '</container>\n'

const xhtml = (title: string, body: string): string =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n' +
  '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n' +
  `<head><title>${title}</title></head>\n<body>\n${body}\n</body>\n</html>\n`

const PICTURE = '<p><img src="../images/pic.png" alt=""/></p>'

async function buildBook(imageOnly = false): Promise<Uint8Array> {
  const body = (text: string) => (imageOnly ? PICTURE : text)
  const nav = xhtml(
    'Contents',
    '<nav epub:type="toc"><ol>' +
      '<li><a href="one.xhtml">The Beginning</a></li>' +
      '<li><a href="three.xhtml">The End</a></li>' +
      '</ol></nav>',
  )
  const opf =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">\n' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    '<dc:identifier id="uid">urn:uuid:00000000-0000-0000-0000-000000000002</dc:identifier>\n' +
    '<dc:title>An AI Book</dc:title>\n<dc:language>en</dc:language>\n' +
    '<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>\n' +
    '</metadata>\n<manifest>\n' +
    '<item id="nav" href="text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n' +
    '<item id="one" href="text/one.xhtml" media-type="application/xhtml+xml"/>\n' +
    '<item id="two" href="text/two.xhtml" media-type="application/xhtml+xml"/>\n' +
    '<item id="three" href="text/three.xhtml" media-type="application/xhtml+xml"/>\n' +
    '<item id="pic" href="images/pic.png" media-type="image/png"/>\n' +
    '</manifest>\n<spine>\n' +
    '<itemref idref="one"/>\n<itemref idref="two"/>\n<itemref idref="three"/>\n' +
    '</spine>\n</package>\n'
  const zip = new JSZip()
  const date = new Date('2026-01-01T00:00:00Z')
  zip.file('mimetype', 'application/epub+zip', { date, compression: 'STORE' })
  const files: Record<string, string | Uint8Array> = {
    'META-INF/container.xml': CONTAINER_XML,
    'OEBPS/content.opf': opf,
    'OEBPS/text/nav.xhtml': nav,
    'OEBPS/text/one.xhtml': xhtml('One', body('<p>Once upon a time there was a fox.</p>')),
    'OEBPS/text/two.xhtml': xhtml('Two', body('<p>The fox met a crow in the woods.</p>')),
    'OEBPS/text/three.xhtml': xhtml('Three', body('<p>And they lived happily ever after.</p>')),
    'OEBPS/images/pic.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
  }
  for (const [name, data] of Object.entries(files)) zip.file(name, data, { date })
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

function makeEnv(bytes: Uint8Array, position: ReaderPosition | null = null) {
  const transport: MobileTransport = {
    async invoke<T>(command: string): Promise<T> {
      switch (command) {
        case 'mobile_read_file_bytes':
          return { bytesBase64: toBase64(bytes) } as T
        case 'mobile_readers_get_state':
          return { position, settings: null } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  const client = createMobileClient(transport)
  const session: MobileDocSession = {
    sessionId: 'session-1',
    docKey: 'book-key',
    name: 'book.epub',
    ext: 'epub',
    format: 'epub',
    writable: true,
    ephemeral: false,
  }
  const host = {
    client,
    markDirty: vi.fn(),
    updateSession: vi.fn(),
    setNotice: vi.fn(),
    showToast: vi.fn(),
    contentChanged: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSession: vi.fn(async () => {}),
    translate: (key: MobileStringKey, params?: Record<string, string | number>) =>
      translateMobile('en', key, params),
    windowClass: () => 'compact' as const,
  } as EditorHost
  return { client, session, host }
}

async function openDoc(bytes: Uint8Array, position: ReaderPosition | null = null) {
  const env = makeEnv(bytes, position)
  const opened = await epubEditorKind.open({
    session: env.session,
    client: env.client,
    isUntitled: false,
  })
  return opened.start(env.host)
}

const aiCtx: EditorAiContext = {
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

let callId = 0
async function run(skill: AgentSkill, name: string, input: Record<string, unknown> = {}) {
  const call: AgentToolCall = { id: `c${++callId}`, name, input }
  return await skill.executeTool(call)
}

async function contextText(skill: AgentSkill): Promise<string> {
  return JSON.stringify((await skill.buildContext?.()) ?? '')
}

describe('EPUB read-only AI on the open book', { timeout: 30_000 }, () => {
  it('declares read-only AI on the kind and an available AI on a normal book', async () => {
    expect(epubEditorKind.hasAi).toBe(true)
    expect(epubEditorKind.aiEditing).toBe('readOnly')
    const doc = await openDoc(await buildBook())
    expect(doc.aiAvailable).toBe(true)
    expect(typeof doc.createAiRun).toBe('function')
    await doc.createAiRun!(aiCtx)
    expect(doc.aiAvailable).toBe(true)
    doc.dispose?.()
  })

  it('offers no tool that changes the book or makes pictures', async () => {
    const doc = await openDoc(await buildBook())
    const { skill } = await doc.createAiRun!(aiCtx)
    const names = skill.tools.map((tool) => tool.name)
    expect(names).toContain('list_units')
    expect(names).toContain('read_unit')
    expect(
      names.every((n) => ['list_units', 'read_unit', 'web_search', 'read_url'].includes(n)),
    ).toBe(true)
    doc.dispose?.()
  })

  it('sends the chapter on screen as the context', async () => {
    const doc = await openDoc(await buildBook(), {
      kind: 'epub',
      spineIndex: 1,
      href: 'OEBPS/text/two.xhtml',
      blockId: null,
    })
    const { skill } = await doc.createAiRun!(aiCtx)
    const context = await contextText(skill)
    expect(context).toContain('The fox met a crow in the woods.')
    expect(context).not.toContain('Once upon a time')
    expect(context).not.toContain('happily ever after')
    doc.dispose?.()
  })

  it('lists chapters in reading order with their titles and reads another by unit', async () => {
    const doc = await openDoc(await buildBook())
    const { skill } = await doc.createAiRun!(aiCtx)
    expect(await contextText(skill)).toContain('Once upon a time there was a fox.')

    const listed = await run(skill, 'list_units')
    expect(listed.output).toContain('1. The Beginning')
    expect(listed.output).toContain('2. Chapter 2')
    expect(listed.output).toContain('3. The End')

    const third = await run(skill, 'read_unit', { index: 3 })
    expect(third.output).toContain('And they lived happily ever after.')
    expect(third.output).not.toContain('Once upon a time')
    doc.dispose?.()
  })

  it('says a picture-only book has no readable text', async () => {
    const doc = await openDoc(await buildBook(true))
    expect(doc.aiAvailable).toBe(true)
    const { skill } = await doc.createAiRun!(aiCtx)
    const listed = await run(skill, 'list_units')
    expect(listed.output).toContain('has no readable text')
    doc.dispose?.()
  })

  it('walks the chapters of a picture-only book once per opened book', async () => {
    const doc = await openDoc(await buildBook(true))
    searchSpy.calls = 0
    await doc.createAiRun!(aiCtx)
    // the chapter on screen, then the other two looking for any text
    expect(searchSpy.calls).toBe(3)
    searchSpy.calls = 0
    const { skill } = await doc.createAiRun!(aiCtx)
    // only the chapter on screen, for the context
    expect(searchSpy.calls).toBe(1)
    const listed = await run(skill, 'list_units')
    expect(listed.output).toContain('has no readable text')
    doc.dispose?.()
  })
})

describe('EPUB AI text reader', () => {
  const texts = ['', '   ', 'Third chapter words.']
  const source = (over: Partial<EpubAiSource> = {}): EpubAiSource => ({
    chapterCount: texts.length,
    current: 0,
    tocTitle: (i) => (i === 2 ? ' Finale ' : null),
    chapterText: async (i) => texts[i] ?? null,
    ...over,
  })

  it('finds text in a later chapter when the chapter on screen has none', async () => {
    const book = await readEpubForAi(source())
    expect(book.currentText).toBe('')
    expect(book.hasText).toBe(true)
    const reader = createEpubAiReader(book)
    expect(reader.hasText?.()).toBe(true)
    expect(reader.units()).toEqual([
      { index: 1, title: 'Chapter 1' },
      { index: 2, title: 'Chapter 2' },
      { index: 3, title: 'Finale' },
    ])
    expect(await reader.readUnit(3)).toBe('Third chapter words.')
  })

  it('reports no text when every chapter is empty, and refuses a missing chapter', async () => {
    const book = await readEpubForAi(source({ chapterText: async () => ' \n ' }))
    const reader = createEpubAiReader(book)
    expect(reader.hasText?.()).toBe(false)
    await expect(Promise.resolve().then(() => reader.readUnit(9))).rejects.toThrow(
      'there is no chapter 9',
    )
  })

  it('reads the chapter on screen only once', async () => {
    const chapterText = vi.fn(async (i: number) => `text ${i}`)
    const book = await readEpubForAi(source({ current: 1, chapterText }))
    expect(chapterText).toHaveBeenCalledTimes(1)
    const reader = createEpubAiReader(book)
    expect(reader.context()).toBe('text 1')
    expect(await reader.readUnit(2)).toBe('text 1')
    expect(chapterText).toHaveBeenCalledTimes(1)
  })
})
