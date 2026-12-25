import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSkill, AgentToolCall, ToolExecution } from '@genoffice/agent-core'
import type * as ToolsModule from '../src/renderer/ai/tools'
import type { MobileAiToolAvailability, MobileAiTools } from '../src/renderer/ai/tools'
import {
  READ_ONLY_DOC_CONTEXT_CHARS,
  READ_ONLY_DOC_PAGE_CHARS,
  createReadOnlyDocSkill,
  type ReadOnlyDocReader,
} from '../src/renderer/ai/readOnlyDocSkill'
import { createMobileHwpAgent } from '../src/renderer/ai/hwpAgent'

// The shared read-only document AI (Word, PowerPoint, EPUB, mind map on mobile):
// it reads and answers, never edits. The shared mobile tools are faked; no network.

const stub = vi.hoisted(() => ({ tools: null as MobileAiTools | null }))

vi.mock('../src/renderer/ai/tools', async (importOriginal) => {
  const real = await importOriginal<typeof ToolsModule>()
  return {
    ...real,
    getMobileAiTools: () => stub.tools ?? real.getMobileAiTools(),
  }
})

const WEB_ON: MobileAiToolAvailability = { web: true, imageGeneration: true, pictureAnalysis: true }
const WEB_OFF: MobileAiToolAvailability = {
  web: false,
  imageGeneration: true,
  pictureAnalysis: true,
}

function fakeTools(availability: MobileAiToolAvailability) {
  const off = async () => ({ error: 'off in this test', errorCode: 'unavailable' as const })
  const tools = {
    availability: vi.fn(() => availability),
    webSearch: vi.fn<MobileAiTools['webSearch']>(off),
    imageSearch: vi.fn<MobileAiTools['imageSearch']>(off),
    readUrl: vi.fn<MobileAiTools['readUrl']>(off),
    fetchImage: vi.fn<MobileAiTools['fetchImage']>(off),
    generateImage: vi.fn<MobileAiTools['generateImage']>(off),
    analyzeMedia: vi.fn<MobileAiTools['analyzeMedia']>(off),
    attachments: vi.fn(() => []),
    setAvailability(next: MobileAiToolAvailability) {
      availability = next
    },
  }
  return tools
}

let tools: ReturnType<typeof fakeTools>

beforeEach(() => {
  tools = fakeTools(WEB_ON)
  stub.tools = tools
})

function reader(overrides: Partial<ReadOnlyDocReader> = {}): ReadOnlyDocReader {
  const texts = ['First slide text', 'Second slide text']
  return {
    kindLabel: 'presentation',
    unitNoun: 'slide',
    context: () => 'Slide 1: First slide text\nSlide 2: Second slide text',
    units: () => [
      { index: 1, title: 'Intro' },
      { index: 2, title: 'Plan' },
    ],
    readUnit: (index) => texts[index - 1] ?? '',
    ...overrides,
  }
}

let callId = 0
async function run(
  skill: AgentSkill,
  name: string,
  input: Record<string, unknown> = {},
): Promise<ToolExecution> {
  const call: AgentToolCall = { id: `c${++callId}`, name, input }
  return await skill.executeTool(call)
}

const names = (skill: AgentSkill) => skill.tools.map((tool) => tool.name)

describe('tool list', () => {
  it('offers only reading tools: no edit tool, no picture making', () => {
    const skill = createReadOnlyDocSkill(reader())
    const offered = names(skill)
    expect(offered).toEqual(expect.arrayContaining(['list_units', 'read_unit']))
    expect(offered).not.toContain('generate_image')
    expect(offered).not.toContain('image_search')
    expect(offered).not.toContain('insert_image')
    for (const name of offered) {
      expect(name).toMatch(/^(list_units|read_unit|web_search|read_url)$/)
    }
  })

  it('offers web_search and read_url only while the web tools can run', () => {
    const skill = createReadOnlyDocSkill(reader())
    expect(names(skill)).toEqual(expect.arrayContaining(['web_search', 'read_url']))
    tools.setAvailability(WEB_OFF)
    expect(names(skill)).not.toContain('web_search')
    expect(names(skill)).not.toContain('read_url')
    expect(skill.systemPrompt).toContain('cannot reach the web')
  })

  it('names and shapes the web tools like the Hangul AI', () => {
    const hwp = createMobileHwpAgent(
      async () => null,
      () => 'en',
    ).skill
    const skill = createReadOnlyDocSkill(reader())
    for (const name of ['web_search', 'read_url']) {
      const theirs = hwp.tools.find((tool) => tool.name === name)
      const ours = skill.tools.find((tool) => tool.name === name)
      expect(theirs).toBeDefined()
      expect(ours?.inputSchema).toEqual(theirs?.inputSchema)
    }
  })
})

describe('reading', () => {
  it('lists the units with index and title', async () => {
    const skill = createReadOnlyDocSkill(reader())
    const result = await run(skill, 'list_units')
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBeFalsy()
    expect(result.output).toContain('1. Intro')
    expect(result.output).toContain('2. Plan')
  })

  it('reads one unit by index', async () => {
    const skill = createReadOnlyDocSkill(reader())
    const result = await run(skill, 'read_unit', { index: 2 })
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBeFalsy()
    expect(result.output).toContain('Second slide text')
    expect(result.output).toContain('Plan')
  })

  it('refuses an index outside the list', async () => {
    const skill = createReadOnlyDocSkill(reader())
    for (const index of [0, 3, -1, 1.5, 'x']) {
      const result = await run(skill, 'read_unit', { index })
      expect(result.isError).toBe(true)
      expect(result.mutated).toBeFalsy()
    }
  })

  it('turns a failing read into a tool error', async () => {
    const skill = createReadOnlyDocSkill(
      reader({
        readUnit: async () => {
          throw new Error('chapter broken')
        },
      }),
    )
    const result = await run(skill, 'read_unit', { index: 1 })
    expect(result.isError).toBe(true)
    expect(result.output).toContain('chapter broken')
  })

  it('hands a long unit back in pages', async () => {
    const long = 'a'.repeat(READ_ONLY_DOC_PAGE_CHARS) + 'b'.repeat(500)
    const skill = createReadOnlyDocSkill(reader({ readUnit: () => long }))
    const first = await run(skill, 'read_unit', { index: 1 })
    expect(first.output).toContain('a'.repeat(100))
    expect(first.output).not.toContain('b')
    expect(first.output).toContain(`offset ${READ_ONLY_DOC_PAGE_CHARS}`)
    const second = await run(skill, 'read_unit', { index: 1, offset: READ_ONLY_DOC_PAGE_CHARS })
    expect(second.isError).toBeFalsy()
    expect(second.output).toContain('b'.repeat(500))
    expect(second.output).not.toContain('a'.repeat(10))
    const past = await run(skill, 'read_unit', { index: 1, offset: long.length + 10 })
    expect(past.isError).toBe(true)
  })

  it('says plainly when the document has no readable text', async () => {
    const skill = createReadOnlyDocSkill(reader({ context: () => '  ', units: () => [] }))
    expect(skill.systemPrompt).toContain('no readable text')
    expect(skill.buildContext?.()).toContain('no readable text')
    const listed = await run(skill, 'list_units')
    expect(listed.output).toContain('no readable text')
    const read = await run(skill, 'read_unit', { index: 1 })
    expect(read.output).toContain('no readable text')

    const flagged = createReadOnlyDocSkill(reader({ hasText: () => false }))
    expect(flagged.systemPrompt).toContain('no readable text')
    expect((await run(flagged, 'list_units')).output).toContain('no readable text')
  })
})

describe('prompt and context', () => {
  it('says the AI can only read this kind, without the protected-document wording', () => {
    const skill = createReadOnlyDocSkill(reader({ kindLabel: 'e-book' }))
    expect(skill.systemPrompt).toContain('can only read this e-book')
    expect(skill.systemPrompt).toContain('cannot edit')
    expect(skill.systemPrompt).not.toContain('read-only or protected')
    expect(skill.systemPrompt).not.toContain('no readable text')
  })

  it('adds the reply language when given', () => {
    const skill = createReadOnlyDocSkill(reader(), { lang: () => 'ko' })
    expect(skill.systemPrompt).toContain('사용자 메시지와 같은 언어로 답변하세요')
  })

  it('cuts a long context with a marker', () => {
    const text = 'x'.repeat(READ_ONLY_DOC_CONTEXT_CHARS + 50)
    const skill = createReadOnlyDocSkill(reader({ context: () => text }))
    const context = skill.buildContext?.() ?? ''
    expect(context).toContain('[truncated')
    expect(context).not.toContain('x'.repeat(READ_ONLY_DOC_CONTEXT_CHARS + 1))
    const short = createReadOnlyDocSkill(reader()).buildContext?.() ?? ''
    expect(short).toContain('Second slide text')
    expect(short).not.toContain('[truncated')
  })
})

describe('web tools', () => {
  it('searches through the shared mobile tools', async () => {
    tools.webSearch.mockResolvedValue({
      results: [{ title: 'Result', url: 'https://example.com', snippet: 'snippet' }],
      method: 'duckduckgo',
    })
    const skill = createReadOnlyDocSkill(reader())
    const result = await run(skill, 'web_search', { query: 'topic', maxResults: 3 })
    expect(tools.webSearch).toHaveBeenCalledWith('topic', 3)
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBeFalsy()
    expect(result.output).toContain('https://example.com')
  })

  it('reads an address through the shared mobile tools', async () => {
    tools.readUrl.mockResolvedValue({
      url: 'https://example.com/a',
      title: 'Page',
      text: 'page body',
      offset: 0,
      totalChars: 9,
      truncated: false,
    })
    const skill = createReadOnlyDocSkill(reader())
    const result = await run(skill, 'read_url', { url: 'https://example.com/a' })
    expect(tools.readUrl).toHaveBeenCalledWith('https://example.com/a', 0)
    expect(result.output).toContain('page body')
    expect(result.mutated).toBeFalsy()
  })

  it('reports a failure as an error and refuses while the web is off', async () => {
    tools.webSearch.mockResolvedValue({ error: 'down', errorCode: 'network' })
    const skill = createReadOnlyDocSkill(reader())
    expect((await run(skill, 'web_search', { query: 'q' })).isError).toBe(true)
    tools.setAvailability(WEB_OFF)
    tools.webSearch.mockClear()
    const off = await run(skill, 'web_search', { query: 'q' })
    expect(off.isError).toBe(true)
    expect(tools.webSearch).not.toHaveBeenCalled()
  })

  it('refuses an unknown tool, such as an edit', async () => {
    const skill = createReadOnlyDocSkill(reader())
    const result = await run(skill, 'replace_text', { find: 'a', replace: 'b' })
    expect(result.isError).toBe(true)
    expect(result.mutated).toBeFalsy()
  })
})
