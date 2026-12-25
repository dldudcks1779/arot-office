import { describe, expect, it } from 'vitest'
import {
  composeSkills,
  type AgentSkill,
  type AgentToolCall,
  type AgentToolDef,
} from '@genoffice/agent-core'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import { createHwpSkill, type RunRequest } from '../src/renderer/ai/hwp-skill'
import { lookupHwpGuide } from '../src/renderer/ai/hwp-guide-index'
import {
  DRAWERS,
  DRAWER_IDS,
  OPEN_TOOLS,
  SELECTION_TOOLS,
  TAIL_SECTIONS,
  planRun,
  type DocumentFacts,
  type RunNeeds,
} from '../src/renderer/ai/run-plan'
import { SYSTEM_PROMPT } from '../src/renderer/ai/system-sections'
import { plannedTools, toolDrawerMode, withToolDrawers } from '../src/renderer/ai/tool-drawers'

interface Doc {
  text?: string
  plain?: boolean
  fields?: number
  tables?: number
  notes?: number
  memos?: number
  pictures?: number
  unreadable?: boolean
}

const FORMATTED = '1. 추진 배경\n최근 학교 현장에서는 여러 변화가 있다. '.repeat(20)

function bridgeFor(doc: Doc, calls: string[] = []): AgentBridge {
  const fail = async () => {
    throw new Error('gone')
  }
  return {
    readText: doc.unreadable ? fail : async () => doc.text ?? FORMATTED,
    listFields: async () =>
      Array.from({ length: doc.fields ?? 0 }, (_, i) => ({
        field: i + 1,
        name: `칸${i + 1}`,
        guide: '',
        value: '',
        inCell: true,
      })),
    listTables: async () => ({ count: doc.tables ?? 0, partial: false, tables: [] }),
    listNotes: async () => ({ count: doc.notes ?? 0, elsewhere: 0, notes: [] }),
    listStyles: async () => ({ paragraph: ['바탕글'], character: [] }),
    listMemos: async () => ({ count: doc.memos ?? 0, memos: [] }),
    listPictures: async () => ({ count: doc.pictures ?? 0, limited: false, pictures: [] }),
    documentFonts: async () => ({ known: false, onPc: [], missing: [] }),
    documentShape: async () => ({
      pages: 1,
      paper: 'A4',
      width: 210,
      height: 297,
      orientation: 'portrait' as const,
      columns: 1,
      plain: { body: doc.plain ?? false, tables: null },
    }),
    pageCount: async () => 1,
    cutCells: async () => [],
    readTable: async () => {
      calls.push('readTable')
      return { ok: true as const, table: 1, rows: 1, cols: 1, cells: [] }
    },
    insertTable: async () => {
      calls.push('insertTable')
      return { ok: true as const, rows: 2, cols: 2, inTable: false }
    },
    foreignChanges: async () => 0,
  } as unknown as AgentBridge
}

/** The rest of the panel: a tool of the person's skills (in a drawer) and one of the files. */
const REST: AgentSkill = {
  id: 'rest',
  systemPrompt: '## Skills\n- the skills of the person',
  tools: [
    {
      name: 'read_attachment',
      description: 'read',
      inputSchema: { type: 'object', properties: {} },
    },
    { name: 'propose_skill', description: 'save', inputSchema: { type: 'object', properties: {} } },
  ],
  executeTool: (call) => ({ output: `ran ${call.name}`, isError: false, summary: call.name }),
}

async function setup(doc: Doc = {}, extra: Partial<Parameters<typeof createHwpSkill>[0]> = {}) {
  const calls: string[] = []
  const hwp = createHwpSkill({
    bridge: bridgeFor(doc, calls),
    label: (key) => key,
    onChange: () => {},
    confirmMemoRemoval: async () => false,
    importAttachment: async () => ({ ok: false, error: 'no' }),
    loadGeneratedHwpx: async () => ({ ok: false, error: 'no' }),
    ...extra,
  })
  await hwp.refreshContext()
  const panel = withToolDrawers(composeSkills('hwp+files', '', [hwp.skill, REST]), hwp)
  const prepare = (run: Partial<RunRequest> = {}) =>
    hwp.prepareRun({ request: '', attachments: [], toolDrawers: 'off', ...run })
  const names = () => panel.tools.map((tool) => tool.name)
  const call = (name: string, input: Record<string, unknown> = {}) =>
    panel.executeTool({ id: '1', name, input } satisfies AgentToolCall)
  return { hwp, panel, prepare, names, call, calls }
}

const NEEDS: RunNeeds = {
  request: '',
  document: null,
  selection: false,
  attachments: [],
  light: false,
  webOn: true,
  importOn: true,
  generatedOn: false,
}
const FACTS: DocumentFacts = {
  length: 2000,
  plain: false,
  fields: 0,
  tables: 0,
  notes: 0,
  memos: 0,
  pictures: 0,
}

describe('which sections a run needs', () => {
  it('sends every section where the document could not be read', () => {
    const { sections } = planRun(NEEDS)
    for (const id of [
      'look',
      'forms',
      'toc',
      'citations',
      'notes',
      'page',
      'copyFormat',
      'pictures',
      'memos',
      'webPages',
    ])
      expect(sections, id).toContain(id)
  })

  it('leaves the look of a new document out of an edit of a formatted one', () => {
    const { sections } = planRun({
      ...NEEDS,
      document: FACTS,
      request: '각 문단 앞에 소제목을 달고 문장을 다듬어 줘',
    })
    expect(sections).toEqual([])
  })

  it('sends the look for a plain or short document and for words that ask to write', () => {
    expect(planRun({ ...NEEDS, document: { ...FACTS, plain: true } }).sections).toContain('look')
    expect(planRun({ ...NEEDS, document: { ...FACTS, length: 10 } }).sections).toContain('look')
    expect(
      planRun({ ...NEEDS, document: FACTS, request: '가정통신문을 써 줘' }).sections,
    ).toContain('look')
    // putting a formatted document into another look is the same job
    expect(
      planRun({ ...NEEDS, document: FACTS, request: '이 문서를 우리 구청 양식으로 바꿔 줘' })
        .sections,
    ).toContain('look')
    // so is asking for a better look, in whatever words
    for (const request of [
      '발표용으로 예쁘게 정리해 줘',
      '문서를 깔끔하게 다듬어 줘',
      'Make it look professional',
    ])
      expect(planRun({ ...NEEDS, document: FACTS, request }).sections).toContain('look')
    // turning one part into another shape is an ordinary edit
    for (const request of ['둘째 표를 목록 형식으로 바꿔 줘', '날짜를 2026. 1. 1. 꼴로 고쳐 줘'])
      expect(planRun({ ...NEEDS, document: FACTS, request }).sections).not.toContain('look')
  })

  it('reads the document: form fields, tables, notes, memos', () => {
    expect(planRun({ ...NEEDS, document: { ...FACTS, fields: 2 } }).sections).toContain('forms')
    expect(planRun({ ...NEEDS, document: { ...FACTS, tables: 1 } }).sections).toContain('forms')
    expect(planRun({ ...NEEDS, document: { ...FACTS, notes: 1 } }).sections).toContain('notes')
    expect(planRun({ ...NEEDS, document: { ...FACTS, memos: 1 } }).sections).toContain('memos')
  })

  it('reads the request: contents, citations, notes, pages, pictures, the web', () => {
    const asked = (request: string) => planRun({ ...NEEDS, document: FACTS, request }).sections
    expect(asked('차례를 넣어 줘')).toContain('toc')
    expect(asked('참고문헌을 APA로')).toContain('citations')
    expect(asked('출처 각주를 달아 줘')).toContain('notes')
    expect(asked('여백을 20mm로')).toContain('page')
    expect(asked('사진을 넣어 줘')).toContain('pictures')
    expect(asked('https://example.com 을 읽고')).toContain('webPages')
    expect(
      planRun({ ...NEEDS, webOn: false, document: FACTS, request: '검색해 줘' }).sections,
    ).not.toContain('webPages')
  })

  it('sends the selection rules with a selection, and the copy rules with a Hangul attachment', () => {
    expect(planRun({ ...NEEDS, document: FACTS, selection: true }).sections).toContain('selection')
    expect(planRun({ ...NEEDS, document: FACTS, attachments: ['양식.hwpx'] }).sections).toContain(
      'copyFormat',
    )
  })

  it('offers import_attachment with a Markdown attachment only, and open_generated_hwp with an MCP server', () => {
    const md = planRun({ ...NEEDS, document: FACTS, attachments: ['notes.md'] })
    expect(md.sections).toContain('importNote')
    expect(md.late).toEqual(['import_attachment'])
    expect(planRun({ ...NEEDS, document: FACTS, attachments: ['a.pdf'] }).late).toEqual([])
    expect(planRun({ ...NEEDS, document: FACTS, generatedOn: true }).late).toEqual([
      'open_generated_hwp',
    ])
  })

  it('opens drawers in the light mode only', () => {
    const asked = { ...NEEDS, document: { ...FACTS, fields: 1 }, request: '표를 채워 줘' }
    expect(planRun(asked).drawers).toEqual([])
    expect(planRun({ ...asked, light: true }).drawers).toEqual(['forms', 'tables'])
    expect(planRun({ ...NEEDS, light: true, document: { ...FACTS, plain: true } }).drawers).toEqual(
      ['tables', 'styles', 'page'],
    )
  })
})

describe('a prepared run of the whole set (subscriptions)', () => {
  it('sends the whole text and every tool until a run is prepared', async () => {
    const { hwp, names } = await setup()
    expect(hwp.skill.systemPrompt.startsWith(SYSTEM_PROMPT)).toBe(true)
    expect(names()).toContain('import_attachment')
    expect(names()).toContain('open_generated_hwp')
    expect(hwp.tailPrompt()).toBe('')
  })

  it('keeps every tool in its order, the late ones left out until wanted', async () => {
    const { prepare, names } = await setup()
    const before = names()
    prepare({ request: '각 문단 앞에 소제목을 달아 줘' })
    expect(names()).toEqual(
      before.filter((name) => name !== 'import_attachment' && name !== 'open_generated_hwp'),
    )
    prepare({ request: '이 파일을 한글로', attachments: ['notes.md'] })
    expect(names()).toEqual([
      ...before.filter((name) => name !== 'import_attachment' && name !== 'open_generated_hwp'),
      'import_attachment',
    ])
  })

  it('sends a short tool map, the always lines and the needed sections at the very end', async () => {
    const { prepare, panel } = await setup({ notes: 2 })
    prepare({ request: '문장을 다듬어 줘' })
    const text = panel.systemPrompt
    expect(text).toContain('## What the tools can do\nEach tool says what it does')
    expect(text).toContain('- NEVER fabricate')
    expect(text).toContain('read the skill hwp-exam-paper with use_skill')
    expect(text).toContain('## Styles')
    expect(text).not.toContain('## The look of a document you write')
    expect(text).not.toContain('## Filling in forms')
    // the notes the document has: after the other abilities' sections
    expect(text.indexOf('## Footnotes and endnotes')).toBeGreaterThan(text.indexOf('## Skills'))
    expect(text.trimEnd().endsWith(TAIL_SECTIONS.notes)).toBe(true)
  })

  it('adds the sections of a later request behind those of earlier ones, and never takes them back', async () => {
    const { prepare, panel } = await setup()
    prepare({ request: '각주를 달아 줘' })
    const first = panel.systemPrompt
    prepare({ request: '차례를 넣어 줘' })
    const second = panel.systemPrompt
    expect(second.startsWith(first)).toBe(true)
    expect(second.slice(first.length)).toContain('## Table of contents and index')
    prepare({ request: '고마워' })
    expect(panel.systemPrompt).toBe(second)
  })

  it('starts again with a new conversation', async () => {
    const { hwp, prepare, panel } = await setup()
    prepare({ request: '각주를 달아 줘' })
    hwp.resetConversation()
    expect(hwp.tailPrompt()).toBe('')
    expect(panel.systemPrompt.startsWith(SYSTEM_PROMPT)).toBe(true)
  })

  it('sends every section where the document could not be read', async () => {
    const { prepare, panel } = await setup({ unreadable: true })
    prepare({ request: '다듬어 줘' })
    for (const heading of [
      '## The look of a document you write',
      '## Filling in forms',
      '## Memos',
    ])
      expect(panel.systemPrompt).toContain(heading)
  })

  it('names only tools and arguments there are', async () => {
    const { prepare, panel } = await setup({ unreadable: true })
    prepare({ request: '다듬어 줘', attachments: ['a.md'] })
    expectOnlyKnownNames(panel)
  })
})

function expectOnlyKnownNames(panel: AgentSkill, extra: readonly AgentToolDef[] = []) {
  const known = new Set<string>()
  const walk = (schema: unknown): void => {
    if (!schema || typeof schema !== 'object') return
    const { properties, items } = schema as {
      properties?: Record<string, unknown>
      items?: unknown
    }
    for (const [name, inner] of Object.entries(properties ?? {})) {
      known.add(name)
      walk(inner)
    }
    walk(items)
  }
  for (const tool of [...panel.tools, ...extra]) {
    known.add(tool.name)
    walk(tool.inputSchema)
  }
  const texts = [panel.systemPrompt, ...panel.tools.map((tool) => tool.description)]
  const words = new Set(
    texts.flatMap((text) => [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0])),
  )
  const loopTools = new Set(['use_skill'])
  const answerKeys = new Set(['changes_within', 'page_label'])
  expect(
    [...words].filter((word) => !known.has(word) && !loopTools.has(word) && !answerKeys.has(word)),
  ).toEqual([])
}

describe('the drawers of the light mode (key and local providers)', () => {
  it('offers the core tools and open_tools, then what the request opened', async () => {
    const { prepare, names } = await setup()
    prepare({ request: '각 문단 앞에 소제목을 달고 문장을 다듬어 줘', toolDrawers: 'on' })
    const offered = names()
    expect(offered).toContain(OPEN_TOOLS)
    expect(offered).toContain('read_document')
    expect(offered).toContain('format_paragraph')
    expect(offered).toContain('read_attachment')
    for (const id of DRAWER_IDS) for (const name of DRAWERS[id]) expect(offered).not.toContain(name)
    for (const name of SELECTION_TOOLS) expect(offered).not.toContain(name)
    expect(offered).not.toContain('import_attachment')
  })

  it('lists every drawer by name in the system text, open or not', async () => {
    const { prepare, panel } = await setup()
    prepare({ toolDrawers: 'on' })
    expect(panel.systemPrompt).toContain('## Tools and drawers')
    expect(panel.systemPrompt).toContain(`- tables: ${DRAWERS.tables.join(', ')}`)
    expect(panel.systemPrompt).toContain('- skills: propose_skill')
    expect(panel.systemPrompt).not.toContain('## What the tools can do')
  })

  it('opens the drawers the request and the document call for when the run starts', async () => {
    const { prepare, names, panel } = await setup({ fields: 2, tables: 1 })
    prepare({ request: '신청서를 채워 줘', toolDrawers: 'on' })
    const offered = names()
    expect(offered.slice(-DRAWERS.forms.length - DRAWERS.tables.length)).toEqual([
      ...DRAWERS.forms,
      ...DRAWERS.tables,
    ])
    expect(panel.systemPrompt).toContain('## Filling in forms')
  })

  it('appends the tools of an opened drawer and its sections, keeping the front as it was', async () => {
    const { prepare, names, panel, call } = await setup()
    prepare({ toolDrawers: 'on' })
    const tools = names()
    const text = panel.systemPrompt
    const opened = await call(OPEN_TOOLS, { drawers: ['notes', 'tables'] })
    expect(opened.isError).toBeFalsy()
    expect(opened.hiddenFromSteps).toBe(true)
    expect(opened.output).toContain('Opened notes, tables.')
    expect(names()).toEqual([...tools, ...DRAWERS.notes, ...DRAWERS.tables])
    expect(panel.systemPrompt.startsWith(text)).toBe(true)
    expect(panel.systemPrompt.slice(text.length)).toContain('## Footnotes and endnotes')
    const again = await call(OPEN_TOOLS, { drawers: ['notes'] })
    expect(again.output).toBe('Already open: notes.')
    expect(names()).toEqual([...tools, ...DRAWERS.notes, ...DRAWERS.tables])
  })

  it('keeps open drawers for the next run of the conversation, and closes them with a new one', async () => {
    const { hwp, prepare, names, call } = await setup()
    prepare({ toolDrawers: 'on' })
    await call(OPEN_TOOLS, { drawers: ['page'] })
    const first = names()
    prepare({ request: '참고문헌을 넣어 줘', toolDrawers: 'on' })
    expect(names().slice(0, first.length)).toEqual(first)
    expect(names().slice(first.length)).toEqual([...DRAWERS.references])
    hwp.resetConversation()
    prepare({ toolDrawers: 'on' })
    expect(names()).not.toContain('set_page_setup')
  })

  it('offers the selection tools last, to a run with a selection only', async () => {
    const { hwp, prepare, names } = await setup()
    hwp.setSelection({
      segments: [{ section: 0, paragraph: 0, start: 0, end: 2, text: '본문' }] as never,
      inTable: false,
      contiguous: true,
    })
    prepare({ toolDrawers: 'on' })
    expect(names().slice(-SELECTION_TOOLS.length)).toEqual([...SELECTION_TOOLS])
    hwp.setSelection(null)
    prepare({ toolDrawers: 'on' })
    for (const name of SELECTION_TOOLS) expect(names()).not.toContain(name)
  })

  it('opens the drawer of a closed tool called directly, and runs it when its input fits', async () => {
    const { prepare, names, call, calls } = await setup()
    prepare({ toolDrawers: 'on' })
    const done = await call('insert_table', { where: 'end', rows: [['a', 'b']] })
    expect(done.isError).toBeFalsy()
    expect(done.output).toMatch(/^\(drawer tables opened for this call\)/)
    expect(calls).toContain('insertTable')
    expect(names()).toContain('insert_table')
  })

  it('opens the drawer but does not run a closed tool without its required input', async () => {
    const { prepare, names, call, calls } = await setup()
    prepare({ toolDrawers: 'on' })
    const done = await call('insert_table', { where: 'end' })
    expect(done.isError).toBe(true)
    expect(done.output).toContain('insert_table was in the drawer tables, which is open now')
    expect(done.output).toContain('"rows"')
    expect(calls).not.toContain('insertTable')
    expect(names()).toContain('insert_table')
  })

  it('opens the drawer of the person skills tool', async () => {
    const { prepare, names, call } = await setup()
    prepare({ toolDrawers: 'on' })
    expect(names()).not.toContain('propose_skill')
    expect((await call('propose_skill')).output).toBe(
      '(drawer skills opened for this call) ran propose_skill',
    )
    expect(names()).toContain('propose_skill')
  })

  it('leaves a name no drawer holds to the skill that owns it', async () => {
    const { prepare, call } = await setup()
    prepare({ toolDrawers: 'on' })
    expect((await call('no_such_tool')).output).toBe('Unknown tool: no_such_tool')
  })

  it('refuses open_tools outside the light mode', async () => {
    const { hwp, prepare } = await setup()
    prepare({ toolDrawers: 'off' })
    const done = await hwp.skill.executeTool({
      id: '1',
      name: OPEN_TOOLS,
      input: { drawers: ['notes'] },
    })
    expect(done.isError).toBe(true)
  })

  it('names only tools there are, those in the drawers included', async () => {
    const { prepare, panel, hwp } = await setup()
    prepare({ toolDrawers: 'on' })
    const unprepared = createHwpSkill({
      bridge: bridgeFor({}),
      label: (key) => key,
      onChange: () => {},
      confirmMemoRemoval: async () => false,
    }).skill.tools
    expectOnlyKnownNames(panel, [...unprepared, ...REST.tools])
    expect(hwp.toolPlan()?.light).toBe(true)
  })

  it('gives open_tools the three keys every tool has', async () => {
    const { prepare, panel } = await setup()
    prepare({ toolDrawers: 'on' })
    const tool = panel.tools.find((offered) => offered.name === OPEN_TOOLS)!
    expect(Object.keys(tool).sort()).toEqual(['description', 'inputSchema', 'name'])
  })
})

describe('the one place that turns the drawers on', () => {
  it('is on for key and local providers and off for subscriptions', () => {
    expect(toolDrawerMode(null)).toBe('off')
    expect(toolDrawerMode({ provider: 'auto' } as never)).toBe('off')
    for (const provider of ['claude-code', 'codex', 'chatgpt', 'antigravity'])
      expect(toolDrawerMode({ provider } as never), provider).toBe('off')
    for (const provider of ['upstage', 'gemini', 'anthropic', 'openrouter', 'custom'])
      expect(toolDrawerMode({ provider } as never), provider).toBe('on')
    // a removed provider reads as auto
    expect(toolDrawerMode({ provider: 'gone' } as never)).toBe('off')
  })
})

describe('what a request weighs', () => {
  const bytes = (tools: readonly AgentToolDef[]) => Buffer.byteLength(JSON.stringify(tools))

  it('keeps the tools of the whole set under the budget', async () => {
    const { hwp } = await setup()
    expect(bytes(hwp.skill.tools)).toBeLessThanOrEqual(88_000)
  })

  it('keeps an edit of a formatted document under the budget in both modes', async () => {
    const full = await setup()
    full.prepare({ request: '문장을 다듬어 줘' })
    expect(full.hwp.skill.systemPrompt.length + full.hwp.tailPrompt().length).toBeLessThanOrEqual(
      12_500,
    )
    const light = await setup()
    light.prepare({ request: '문장을 다듬어 줘', toolDrawers: 'on' })
    expect(light.hwp.skill.systemPrompt.length + light.hwp.tailPrompt().length).toBeLessThanOrEqual(
      10_800,
    )
    expect(bytes(plannedTools(light.hwp.skill.tools, light.hwp))).toBeLessThanOrEqual(13_500)
  })
})

describe('what a prepared run leaves out comes back from the guide', () => {
  it('finds the look of a new document and the form rules', () => {
    expect(lookupHwpGuide('', 'layout').matches.map((entry) => entry.id)).toContain(
      'document-looks',
    )
    expect(lookupHwpGuide('', 'forms').matches.map((entry) => entry.id)).toContain('form-filling')
    const look = lookupHwpGuide('', 'layout').matches.find(
      (entry) => entry.id === 'document-looks',
    )!
    expect(look.body).not.toContain('## The look')
    expect(look.body).toContain('Build it in this order')
  })
})
