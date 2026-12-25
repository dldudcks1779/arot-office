// The PowerPoint read-only AI on mobile: what of a deck is handed to the model
// (slide text and speaker notes per slide, hidden runs as {{label}}), the fail-closed
// rule for marks that cannot be read, and parity of the redaction judgment with the
// PC reader (packages/file-parse). The shared mobile AI tools are faked; no network.
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSkill } from '@genoffice/agent-core'
import { REDACT_EL, REDACT_NS } from '@genoffice/agent-core/redact-range'
import { createMobileClient, type MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type * as ToolsModule from '../src/renderer/ai/tools'
import type { MobileAiToolAvailability, MobileAiTools } from '../src/renderer/ai/tools'
// the PC judgment and the engine's own mark writer, by path: parity is checked against them
import { redactPptxPartXml as pcRedactPptxPartXml } from '../../../packages/file-parse/src/pptx-redaction'
import { REDACT_EXT_URI, setRedactExt } from '../../../packages/pptx-engine/src/redaction-xml'
import type { EditorAiContext, EditorHost } from '../src/renderer/editors/editorKind'
import {
  PPTX_REDACT_EXT_URI,
  RedactionMarkError,
  redactPptxPartXml,
} from '../src/renderer/editors/readers/pptx/pptxRedaction'
import {
  createPptxAiReader,
  readPptxForAi,
  type PptxAiSource,
} from '../src/renderer/editors/readers/pptx/pptxAiText'
import { createPptxEditorKind, pptxEditorKind } from '../src/renderer/editors/readers/pptx/pptxKind'

const stub = vi.hoisted(() => ({ tools: null as MobileAiTools | null }))

vi.mock('../src/renderer/ai/tools', async (importOriginal) => {
  const real = await importOriginal<typeof ToolsModule>()
  return {
    ...real,
    getMobileAiTools: () => stub.tools ?? real.getMobileAiTools(),
  }
})

const WEB_ON: MobileAiToolAvailability = { web: true, imageGeneration: true, pictureAnalysis: true }

beforeEach(() => {
  const off = async () => ({ error: 'off in this test', errorCode: 'unavailable' as const })
  stub.tools = {
    availability: () => WEB_ON,
    webSearch: vi.fn(off),
    imageSearch: vi.fn(off),
    readUrl: vi.fn(off),
    fetchImage: vi.fn(off),
    generateImage: vi.fn(off),
    analyzeMedia: vi.fn(off),
    attachments: () => [],
  } as unknown as MobileAiTools
})

const LABEL = 'client phone'
const SECRET = '13800138000'
const MARKER = `{{${LABEL}}}`

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const SLIDE_NS =
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const RPR = '<a:rPr lang="en-US" sz="1800"><a:latin typeface="Calibri"/></a:rPr>'
const RPR_SELF = '<a:rPr lang="en-US"/>'

const run = (text: string, rPr = '') => `<a:r>${rPr}<a:t>${text}</a:t></a:r>`
const withheldRun = (text: string, label = LABEL, rPr = RPR) => run(text, setRedactExt(rPr, label))
const ext = (inner: string, uri = REDACT_EXT_URI) =>
  `<a:extLst><a:ext uri="${uri}" xmlns:go="${REDACT_NS}">${inner}</a:ext></a:extLst>`
/** a run whose mark has no label: its extent is known but not what to call it */
const unlabelledRun = (text: string) => run(text, `<a:rPr>${ext('')}</a:rPr>`)

function slideXml(paragraphs: string[], extra = ''): string {
  return (
    `${XML_DECL}<p:sld ${SLIDE_NS}><p:cSld><p:spTree><p:sp><p:txBody>` +
    paragraphs.map((p) => `<a:p>${p}</a:p>`).join('') +
    `</p:txBody></p:sp>${extra}</p:spTree></p:cSld></p:sld>`
  )
}

function notesXml(paragraphs: string[]): string {
  return (
    `${XML_DECL}<p:notes ${SLIDE_NS}><p:cSld><p:spTree>` +
    '<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p>' +
    run('7') +
    '</a:p></p:txBody></p:sp>' +
    '<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody>' +
    paragraphs.map((p) => `<a:p>${p}</a:p>`).join('') +
    '</p:txBody></p:sp></p:spTree></p:cSld></p:notes>'
  )
}

// ── parity with the PC judgment ─────────────────────────────────────

describe('pptx redaction port: same output or failure as the PC reader', () => {
  it('uses the extension id the deck engine writes', () => {
    expect(PPTX_REDACT_EXT_URI).toBe(REDACT_EXT_URI)
  })

  const field =
    `<a:fld id="{F}" type="datetime1">${setRedactExt(RPR, 'signing date')}` +
    '<a:t>2026-03-04</a:t></a:fld>'
  const marked = setRedactExt(RPR, LABEL)
  const pic =
    '<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3" descr="passport scan"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
    '<p:blipFill><a:blip r:embed="rId2"/></p:blipFill>' +
    setRedactExt('<p:spPr><a:xfrm/></p:spPr>', 'passport') +
    '</p:pic>'
  const readable: Array<[string, string]> = [
    ['no marks', slideXml([run('Product') + run('Intro')])],
    [
      'a run on a slide',
      slideXml([run('please call ') + withheldRun(SECRET) + run(' to confirm')]),
    ],
    ['a run in the notes', notesXml([run('remember ') + withheldRun(SECRET)])],
    ['a self-closing rPr', slideXml([withheldRun(SECRET, LABEL, RPR_SELF)])],
    ['a field', slideXml([run('Signed on ') + field])],
    ['a label to clean', slideXml([withheldRun(SECRET, 'R&D <budget> "2026"')])],
    [
      'a run with two text elements',
      slideXml([`<a:r>${marked}<a:t>${SECRET}</a:t><a:t>${SECRET}</a:t></a:r>`]),
    ],
    [
      'several spans',
      slideXml([
        withheldRun('Jane Roe', 'client name') + run(' / ') + withheldRun(SECRET),
        withheldRun('ACME-7781', 'contract no'),
      ]),
    ],
    [
      'a withheld picture',
      `${XML_DECL}<p:sld ${SLIDE_NS}><p:cSld><p:spTree>${pic}</p:spTree></p:cSld></p:sld>`,
    ],
    [
      'an end-of-paragraph mark',
      slideXml([run('Agenda'), setRedactExt('<a:endParaRPr lang="en-US"/>', LABEL)]),
    ],
  ]
  for (const [name, xml] of readable) {
    it(`reads ${name} the same way`, () => {
      const mine = redactPptxPartXml(xml)
      expect(mine).toBe(pcRedactPptxPartXml(xml))
      expect(mine).not.toContain(SECRET)
    })
  }

  const broken: Array<[string, string]> = [
    ['an extension with no label element', run(SECRET, `<a:rPr>${ext('')}</a:rPr>`)],
    ['an empty label', run(SECRET, `<a:rPr>${ext(`<${REDACT_EL} label=""/>`)}</a:rPr>`)],
    ['a label element with no label', run(SECRET, `<a:rPr>${ext(`<${REDACT_EL}/>`)}</a:rPr>`)],
    [
      'the label under an extension that is not ours',
      run(SECRET, `<a:rPr>${ext(`<${REDACT_EL} label="x"/>`, '{SOMEONE-ELSE}')}</a:rPr>`),
    ],
    [
      'the mark outside the run properties',
      `<a:pPr>${ext(`<${REDACT_EL} label="x"/>`)}</a:pPr>${run(SECRET)}`,
    ],
    [
      'the namespace bound to another prefix',
      run(
        SECRET,
        `<a:rPr><a:extLst><a:ext uri="{OTHER}" xmlns:x="${REDACT_NS}"><x:redact label="x"/></a:ext></a:extLst></a:rPr>`,
      ),
    ],
    [
      'markup that does not close',
      `<a:r>${setRedactExt(RPR, LABEL).replace('</a:extLst>', '')}<a:t>${SECRET}</a:t></a:r>`,
    ],
    [
      'a marked run inside another marked run',
      `<a:r>${marked}<a:t>outer</a:t><a:r>${marked}<a:t>${SECRET}</a:t></a:r></a:r>`,
    ],
  ]
  for (const [name, paragraph] of broken) {
    for (const [where, xml] of [
      ['a slide', slideXml([run('before ') + paragraph])],
      ['the notes', notesXml([paragraph])],
    ] as const) {
      it(`fails on ${name} in ${where}, as the PC reader does`, () => {
        expect(() => pcRedactPptxPartXml(xml)).toThrow(/redaction/i)
        expect(() => redactPptxPartXml(xml)).toThrow(RedactionMarkError)
      })
    }
  }

  it('fails on a mark on a shape that is not a picture, as the PC reader does', () => {
    const shape =
      '<p:sp>' +
      setRedactExt('<p:spPr><a:xfrm/></p:spPr>', LABEL) +
      `<p:txBody><a:p>${run(SECRET)}</a:p></p:txBody></p:sp>`
    const xml = slideXml([run('Title')], shape)
    expect(() => pcRedactPptxPartXml(xml)).toThrow(/redaction/i)
    expect(() => redactPptxPartXml(xml)).toThrow(RedactionMarkError)
  })
})

// ── what is handed over, from raw parts ─────────────────────────────

interface FakeSlide {
  readonly slide: string
  readonly notes?: string
  readonly hidden?: boolean
  readonly draft?: { text: string; earlierParts?: string[] }
  readonly marksAtOpen?: { notesMarked: boolean; markedPartChanged: boolean }
}

function source(slides: FakeSlide[], current = 0): PptxAiSource {
  return {
    slideCount: slides.length,
    current,
    isHidden: (i) => slides[i]!.hidden === true,
    partXml: (i) => ({ slide: slides[i]!.slide, notes: slides[i]!.notes ?? null }),
    notesDraft: (i) => {
      const draft = slides[i]!.draft
      return draft ? { text: draft.text, earlierParts: draft.earlierParts ?? [] } : null
    },
    marksAtOpen: (i) => slides[i]!.marksAtOpen ?? { notesMarked: false, markedPartChanged: false },
  }
}

describe('pptx AI text', () => {
  it('sends a labelled hidden run on a slide as its marker', () => {
    const read = readPptxForAi(
      source([
        { slide: slideXml([run('please call ') + withheldRun(SECRET) + run(' to confirm')]) },
      ]),
    )
    expect(read.slides[0]!.text).toBe(`please call ${MARKER} to confirm`)
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })

  it('sends a labelled hidden run in the speaker notes as its marker', () => {
    const read = readPptxForAi(
      source([
        {
          slide: slideXml([run('Visible title')]),
          notes: notesXml([run('remember ') + withheldRun(SECRET) + run(' first'), run('second')]),
        },
      ]),
    )
    // only the body placeholder of the notes page: not the slide number
    expect(read.slides[0]!.notes).toBe(`remember ${MARKER} first\nsecond`)
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })

  it('fails the whole deck on an unlabelled mark in any slide', () => {
    expect(() =>
      readPptxForAi(
        source([
          { slide: slideXml([run('Fine')]) },
          { slide: slideXml([run('call ') + unlabelledRun(SECRET)]) },
        ]),
      ),
    ).toThrow(RedactionMarkError)
  })

  it('fails the whole deck on an unlabelled mark in any notes', () => {
    expect(() =>
      readPptxForAi(
        source([
          { slide: slideXml([run('Fine')]) },
          { slide: slideXml([run('Also fine')]), notes: notesXml([unlabelledRun(SECRET)]) },
        ]),
      ),
    ).toThrow(RedactionMarkError)
  })

  it('reads the notes being edited from the screen when they carry no mark', () => {
    const read = readPptxForAi(
      source([
        {
          slide: slideXml([run('A')]),
          notes: notesXml([run('old')]),
          draft: { text: 'typed now' },
        },
      ]),
    )
    expect(read.slides[0]!.notes).toBe('typed now')
  })

  it('fails when notes being edited came from notes that carry a mark', () => {
    // the notes box shows the hidden words as plain text: the draft cannot be sent
    const marked = notesXml([run('remember ') + withheldRun(SECRET)])
    expect(() =>
      readPptxForAi(
        source([
          { slide: slideXml([run('A')]), notes: marked, draft: { text: `remember ${SECRET}` } },
        ]),
      ),
    ).toThrow(RedactionMarkError)
    // the draft was already synced into the deck: the earlier part still counts
    expect(() =>
      readPptxForAi(
        source([
          {
            slide: slideXml([run('A')]),
            notes: notesXml([run(`remember ${SECRET}`)]),
            draft: { text: `remember ${SECRET}`, earlierParts: [marked] },
          },
        ]),
      ),
    ).toThrow(RedactionMarkError)
  })

  it('fails when a part that carried a mark when opened was changed since', () => {
    // the engine's notes writer drops marks: the part may look clean now
    expect(() =>
      readPptxForAi(
        source([
          {
            slide: slideXml([run('A')]),
            notes: notesXml([run(`remember ${SECRET}`)]),
            marksAtOpen: { notesMarked: true, markedPartChanged: true },
          },
        ]),
      ),
    ).toThrow(RedactionMarkError)
  })

  it('fails when notes that carried a mark when opened are being edited', () => {
    expect(() =>
      readPptxForAi(
        source([
          {
            slide: slideXml([run('A')]),
            notes: notesXml([run('clean now')]),
            draft: { text: `remember ${SECRET}` },
            marksAtOpen: { notesMarked: true, markedPartChanged: false },
          },
        ]),
      ),
    ).toThrow(RedactionMarkError)
  })

  it('gives one unit per slide with its text, notes and a title; hidden slides stay readable', async () => {
    const read = readPptxForAi(
      source(
        [
          { slide: slideXml([run('Opening line'), run('more')]) },
          { slide: slideXml([run('Secret plan ') + withheldRun(SECRET)]), hidden: true },
          { slide: slideXml([]), notes: notesXml([run('only notes')]) },
        ],
        1,
      ),
    )
    const reader = createPptxAiReader(read)
    expect(reader.units()).toEqual([
      { index: 1, title: 'Slide 1: Opening line' },
      { index: 2, title: `Slide 2 (hidden): Secret plan ${MARKER}` },
      { index: 3, title: 'Slide 3: (no slide text)' },
    ])
    expect(await reader.readUnit(1)).toBe('Opening line\nmore')
    expect(await reader.readUnit(3)).toBe('Speaker notes:\nonly notes')
    const two = await reader.readUnit(2)
    expect(two).toContain('hidden')
    expect(two).toContain(MARKER)
    expect(two).not.toContain(SECRET)
    const context = reader.context()
    expect(context).toMatch(/slide 2 of 3/i)
    expect(context).toContain('Opening line')
    expect(context).toContain('only notes')
    expect(context).not.toContain(SECRET)
    expect(reader.hasText?.()).toBe(true)
  })

  it('reads the fallback branch of alternate content once', () => {
    const alt =
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
      `<mc:Choice Requires="x"><p:sp><p:txBody><a:p>${run('choice')}</a:p></p:txBody></p:sp></mc:Choice>` +
      `<mc:Fallback><p:sp><p:txBody><a:p>${run('fallback')}</a:p></p:txBody></p:sp></mc:Fallback>` +
      '</mc:AlternateContent>'
    const read = readPptxForAi(source([{ slide: slideXml([run('Title')], alt) }]))
    expect(read.slides[0]!.text).toBe('Title\nfallback')
  })
})

// ── through the kind ────────────────────────────────────────────────

describe('pptx kind AI', () => {
  it('declares read-only AI', () => {
    expect(pptxEditorKind.hasAi).toBe(true)
    expect(pptxEditorKind.aiEditing).toBe('readOnly')
  })

  const SESSION: MobileDocSession = {
    sessionId: 's-1',
    docKey: 'doc-key-1',
    name: 'Deck.pptx',
    ext: 'pptx',
    format: 'pptx',
    writable: true,
    ephemeral: false,
  }

  async function deckBytes(
    slideRun: (secret: string) => string,
    notesRun?: (secret: string) => string,
  ): Promise<Uint8Array> {
    const p = new PptxGenJS()
    const s1 = p.addSlide()
    s1.addText('First slide', { x: 1, y: 1, w: 6, h: 1 })
    const s2 = p.addSlide()
    s2.addText(SECRET, { x: 1, y: 1, w: 6, h: 1 })
    s2.addNotes(`note ${SECRET}`)
    const zip = await JSZip.loadAsync((await p.write({ outputType: 'uint8array' })) as Uint8Array)
    const swap = async (path: string, make: (secret: string) => string) => {
      const xml = await zip.file(path)!.async('string')
      const runRe = new RegExp(`<a:r>(?:(?!</a:r>)[\\s\\S])*?<a:t>[^<]*${SECRET}</a:t></a:r>`)
      expect(xml).toMatch(runRe)
      zip.file(path, xml.replace(runRe, make(SECRET)))
    }
    await swap('ppt/slides/slide2.xml', slideRun)
    if (notesRun) {
      let found = false
      for (const name of Object.keys(zip.files)) {
        if (!/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)) continue
        const xml = await zip.file(name)!.async('string')
        if (xml.includes(SECRET)) {
          await swap(name, notesRun)
          found = true
        }
      }
      expect(found).toBe(true)
    }
    return zip.generateAsync({ type: 'uint8array' })
  }

  const ctx: EditorAiContext = {
    getMode: () => 'view',
    getCapabilities: () => ({
      writable: true,
      encrypted: false,
      distribution: false,
      isUntitled: false,
    }),
    switchToEdit: () => {},
    setUndo: () => {},
    getLang: () => 'en',
  }

  async function openDoc(bytes: Uint8Array) {
    const client = createMobileClient({
      async invoke<T>(command: string): Promise<T> {
        if (command === 'mobile_read_file_bytes') {
          return { bytesBase64: Buffer.from(bytes).toString('base64') } as T
        }
        if (command === 'mobile_readers_get_state') return { position: null, settings: null } as T
        return { ok: true } as T
      },
      async listen() {
        return () => {}
      },
    })
    const kind = createPptxEditorKind()
    const opened = await kind.open({ session: SESSION, client, isUntitled: false })
    const host = {
      client,
      markDirty: () => {},
      updateSession: () => {},
      setNotice: () => {},
      showToast: () => {},
      contentChanged: () => {},
      refreshHome: async () => {},
      openSession: async () => {},
      translate: (key: string) => key,
      windowClass: () => 'compact' as const,
    } as unknown as EditorHost
    return opened.start(host)
  }

  async function allModelText(skill: AgentSkill): Promise<string> {
    const parts = [skill.systemPrompt, skill.buildContext?.() ?? '']
    const list = await skill.executeTool({ id: 'l', name: 'list_units', input: {} })
    parts.push(list.output)
    for (const index of [1, 2]) {
      const one = await skill.executeTool({ id: `r${index}`, name: 'read_unit', input: { index } })
      expect(one.isError).not.toBe(true)
      parts.push(one.output)
    }
    return parts.join('\n')
  }

  it('hands the model slide text and notes with hidden runs as markers, and no editing tool', async () => {
    const doc = await openDoc(
      await deckBytes(
        (secret) => withheldRun(secret),
        (secret) => run('note ') + withheldRun(secret, 'note phone'),
      ),
    )
    expect(doc.aiAvailable).not.toBe(false)
    const run1 = await doc.createAiRun!(ctx)
    const text = await allModelText(run1.skill)
    expect(text).toContain(MARKER)
    expect(text).toContain('{{note phone}}')
    expect(text).toContain('First slide')
    expect(text).toMatch(/slide 1 of 2/i)
    expect(text).not.toContain(SECRET)
    const names = run1.skill.tools.map((tool) => tool.name)
    expect(names).toEqual(expect.arrayContaining(['list_units', 'read_unit']))
    for (const name of names) {
      expect(['list_units', 'read_unit', 'web_search', 'read_url']).toContain(name)
    }
    for (const result of run1.skill.tools) expect(result.name).not.toMatch(/image|edit|write|set/)
    doc.dispose?.()
  }, 60_000)

  it('throws from createAiRun, before anything is sent, on an unlabelled mark in a slide', async () => {
    const doc = await openDoc(await deckBytes((secret) => unlabelledRun(secret)))
    await expect(doc.createAiRun!(ctx)).rejects.toThrow(RedactionMarkError)
    doc.dispose?.()
  }, 60_000)

  it('throws from createAiRun on an unlabelled mark in the notes', async () => {
    const doc = await openDoc(
      await deckBytes(
        (secret) => withheldRun(secret),
        (secret) => unlabelledRun(secret),
      ),
    )
    await expect(doc.createAiRun!(ctx)).rejects.toThrow(RedactionMarkError)
    doc.dispose?.()
  }, 60_000)

  it('keeps the AI off a deck that could not be read', async () => {
    const doc = await openDoc(new TextEncoder().encode('not a deck'))
    await expect(doc.createAiRun!(ctx)).rejects.toThrow()
    expect(doc.aiAvailable).toBe(false)
    doc.dispose?.()
  })
})
