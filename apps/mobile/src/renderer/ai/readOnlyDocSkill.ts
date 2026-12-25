/**
 * The AI of the document kinds it can only read on mobile (Word, PowerPoint,
 * EPUB, mind map): it reads the document and answers, summarizes, translates
 * and explains, and has no tool that changes the document. No tool result
 * reports `mutated`.
 *
 * Each kind implements a `ReadOnlyDocReader` over text it has already
 * redacted (hidden content is `{{label}}` before it reaches the reader); this
 * skill never reads files. The web tools (web_search, read_url) have the
 * Hangul AI's names and input shapes and run on the shared mobile AI tools;
 * they are offered only while those can reach the web. Picture making is not
 * offered. The question card and the outbound address check are added by
 * useMobileAi for every skill, so they are not here. No view/edit gate is
 * wrapped around this skill: with no edit tool there is nothing to gate.
 */
import type { Lang } from '@genoffice/i18n'
import type { AgentSkill, AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import { aiLangDirective } from '../../../../hwp/src/renderer/i18n/locale'
import { getMobileAiTools, isMobileAiToolError, mobileReadUrlModelText } from './tools'

/** Characters of the document's context attached to every turn. */
export const READ_ONLY_DOC_CONTEXT_CHARS = 6000
/** Characters of one unit handed back per read_unit call. */
export const READ_ONLY_DOC_PAGE_CHARS = 20000

/** One readable part of the document: a slide, a chapter, a sheet, a stretch of a Word file. */
export interface ReadOnlyDocUnit {
  readonly index: number
  readonly title: string
}

/** What a document kind gives the read-only AI; all text already redacted. */
export interface ReadOnlyDocReader {
  /** the kind in the prompt, e.g. 'Word document', 'presentation', 'e-book', 'mind map' */
  readonly kindLabel: string
  /** one unit in the prompt, e.g. 'slide', 'chapter', 'part' */
  readonly unitNoun: string
  /** the text attached to every turn (cut to READ_ONLY_DOC_CONTEXT_CHARS here) */
  context(): string
  units(): readonly ReadOnlyDocUnit[]
  /** the text of one unit; may throw (the error becomes the tool's error) */
  readUnit(index: number): string | Promise<string>
  /** false: the document has no readable text. Absent: empty context and no units mean none. */
  hasText?(): boolean
}

export interface ReadOnlyDocSkillOptions {
  /** skill id; default 'read-only-doc' */
  readonly id?: string
  /** the UI language, for the reply-language line of the prompt */
  readonly lang?: () => Lang
}

// The names and input shapes of the Hangul AI's web tools (apps/hwp/src/renderer/ai/hwp-skill.ts).
const WEB_SEARCH_TOOL: AgentToolDef = {
  name: 'web_search',
  description:
    'Search the web for textual information (references/data/facts). Use when you need up-to-date information or are unsure about a fact. Returns titles/links/snippets.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search keywords' },
      maxResults: { type: 'integer', description: 'Maximum number of results, default 6' },
    },
    required: ['query'],
  },
}

const READ_URL_TOOL: AgentToolDef = {
  name: 'read_url',
  description:
    'Read the text of a web page (http/https), such as an article or a document. HTML is converted to readable text and links are kept. Long pages are cut; continue with offset. Downloads (PDF, images, Office files) are not supported: ask the user to attach those.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'http(s) address of the page to read' },
      offset: { type: 'integer', description: 'character to start from (default 0)' },
    },
    required: ['url'],
  },
}

const WEB_TOOL_NAMES: ReadonlySet<string> = new Set([WEB_SEARCH_TOOL.name, READ_URL_TOOL.name])

const WEB_OFF_NOTE =
  '\n\nNote: web_search and read_url are not available here: this app cannot reach the web right now. Do not call or promise them, and do not offer to look something up; work with the document and what the user tells you.'

function plural(noun: string): string {
  return /(s|x|ch|sh)$/.test(noun) ? `${noun}es` : `${noun}s`
}

function readingTools(reader: ReadOnlyDocReader): AgentToolDef[] {
  const nouns = plural(reader.unitNoun)
  return [
    {
      name: 'list_units',
      description: `List the ${nouns} of the ${reader.kindLabel} with their number and title. read_unit takes the number.`,
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'read_unit',
      description: `Read the text of one ${reader.unitNoun} of the ${reader.kindLabel} by its number from list_units. A long ${reader.unitNoun} comes back in pages of ${READ_ONLY_DOC_PAGE_CHARS} characters; continue with offset.`,
      inputSchema: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: `${reader.unitNoun} number from list_units` },
          offset: { type: 'integer', description: 'character to start from (default 0)' },
        },
        required: ['index'],
      },
    },
  ]
}

function systemPrompt(reader: ReadOnlyDocReader, noText: boolean, webOn: boolean): string {
  const kind = reader.kindLabel
  const nouns = plural(reader.unitNoun)
  const lines = [
    `You help the user with the ${kind} open on their phone.`,
    `In this app you can only read this ${kind}: you have no tool that changes it. You can answer questions about it, summarize it, translate it, and explain it in plain words.`,
    `If the user asks you to edit, add, delete, move or reformat anything in it, say that this app cannot edit a ${kind} with AI yet. You may give the changed text in your reply so the user can use it themselves; never say or imply that you changed the ${kind}.`,
    `The current turn carries the start of the ${kind}. For the rest, call list_units to see its ${nouns} and read_unit to read one; do not guess at text you have not read.`,
    'Text shown as {{label}} is hidden by the user: do not guess what it says.',
  ]
  let prompt = lines.join('\n')
  if (noText) {
    prompt += `\n\nThis ${kind} has no readable text: there is nothing to read in it. Say so if the user asks about its content.`
  }
  if (!webOn) prompt += WEB_OFF_NOTE
  return prompt
}

function failureText(err: unknown): string {
  const detail = err instanceof Error ? err.message : String(err)
  return detail.slice(0, 300)
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}

function hostLabel(raw: string): string {
  try {
    return new URL(raw).host
  } catch {
    return raw
  }
}

export function createReadOnlyDocSkill(
  reader: ReadOnlyDocReader,
  options: ReadOnlyDocSkillOptions = {},
): AgentSkill {
  const kind = reader.kindLabel
  const noun = reader.unitNoun
  const noTextOutput = `This ${kind} has no readable text.`
  const webOn = (): boolean => getMobileAiTools().availability().web
  const noText = (): boolean => {
    if (reader.hasText) return !reader.hasText()
    return reader.context().trim() === '' && reader.units().length === 0
  }
  const error = (output: string, summary: string): ToolExecution => ({
    output,
    isError: true,
    summary,
  })

  const listUnits = (): ToolExecution => {
    if (noText()) return { output: noTextOutput, summary: 'Listed parts' }
    const units = reader.units()
    if (units.length === 0) {
      return {
        output: `This ${kind} is not divided into ${plural(noun)}; its text is in the context.`,
        summary: 'Listed parts',
      }
    }
    const lines = units.map((unit) => `${unit.index}. ${unit.title}`)
    return {
      output: `${plural(noun)} of the ${kind} (${units.length}):\n${lines.join('\n')}`,
      summary: 'Listed parts',
    }
  }

  const readUnit = async (call: AgentToolCall): Promise<ToolExecution> => {
    const summary = 'Read a part'
    if (noText()) return { output: noTextOutput, summary }
    const index = wholeNumber(call.input.index)
    const units = reader.units()
    const unit = index === null ? undefined : units.find((one) => one.index === index)
    if (!unit) {
      const range =
        units.length > 0
          ? ` Numbers go from ${units[0]!.index} to ${units[units.length - 1]!.index}.`
          : ''
      return error(
        `There is no ${noun} ${String(call.input.index)} in this ${kind}.${range} Call list_units to see them.`,
        summary,
      )
    }
    const rawOffset = call.input.offset ?? 0
    const offset = wholeNumber(rawOffset)
    if (offset === null || offset < 0) {
      return error('offset must be a whole number of 0 or more.', summary)
    }
    let text: string
    try {
      text = await reader.readUnit(unit.index)
    } catch (err) {
      return error(`Could not read ${noun} ${unit.index}: ${failureText(err)}`, summary)
    }
    if (offset > 0 && offset >= text.length) {
      return error(
        `offset ${offset} is past the end of ${noun} ${unit.index} (${text.length} characters).`,
        summary,
      )
    }
    const end = Math.min(text.length, offset + READ_ONLY_DOC_PAGE_CHARS)
    const more = end < text.length
    const head =
      `${noun} ${unit.index} "${unit.title}" — characters ${offset}..${end} of ${text.length}` +
      (more ? ` (continue with offset ${end})` : ' (end)')
    return { output: `${head}\n\n${text.slice(offset, end)}`, summary }
  }

  const webSearch = async (call: AgentToolCall): Promise<ToolExecution> => {
    const summary = 'Searched the web'
    if (!webOn()) return error('web_search is not available: the web is off.', summary)
    const query = typeof call.input.query === 'string' ? call.input.query.trim() : ''
    if (!query) return error('query must not be empty', summary)
    const max = wholeNumber(call.input.maxResults)
    try {
      const answer = await getMobileAiTools().webSearch(query, max !== null && max > 0 ? max : 6)
      // a failure must not read as "no results": the model would make up conclusions
      if (isMobileAiToolError(answer)) {
        return error(
          `web search failed (service error, not an empty result — you may retry): ${answer.error}`,
          summary,
        )
      }
      const lines = answer.results.map(
        (it, i) => `${i + 1}. ${it.title}\n   ${it.url}\n   ${it.snippet}`,
      )
      return { output: lines.join('\n') || '(no results)', summary }
    } catch (err) {
      return error(`web search failed: ${failureText(err)}`, summary)
    }
  }

  const readUrl = async (call: AgentToolCall): Promise<ToolExecution> => {
    const url = typeof call.input.url === 'string' ? call.input.url.trim() : ''
    const summary = `Read ${hostLabel(url)}`
    if (!webOn()) return error('read_url is not available: the web is off.', summary)
    if (!url) return error('url must not be empty', summary)
    const offset = wholeNumber(call.input.offset ?? 0)
    if (offset === null || offset < 0) {
      return error('offset must be a whole number of 0 or more.', summary)
    }
    try {
      const answer = await getMobileAiTools().readUrl(url, offset)
      if (isMobileAiToolError(answer)) return error(answer.error, summary)
      return { output: mobileReadUrlModelText(answer), summary }
    } catch (err) {
      return error(`The tool failed: ${failureText(err)}`, summary)
    }
  }

  return {
    id: options.id ?? 'read-only-doc',
    get systemPrompt() {
      const base = systemPrompt(reader, noText(), webOn())
      return options.lang ? base + aiLangDirective(options.lang()) : base
    },
    get tools() {
      const offered = readingTools(reader)
      if (webOn()) offered.push(WEB_SEARCH_TOOL, READ_URL_TOOL)
      return offered
    },
    buildContext() {
      if (noText()) return noTextOutput
      const text = reader.context()
      const preview =
        text.length > READ_ONLY_DOC_CONTEXT_CHARS
          ? `${text.slice(0, READ_ONLY_DOC_CONTEXT_CHARS)}\n...[truncated; read the rest with list_units and read_unit]`
          : text
      return `Current ${kind} (${text.length} chars):\n\n${preview}`
    },
    async executeTool(call) {
      switch (call.name) {
        case 'list_units':
          return listUnits()
        case 'read_unit':
          return await readUnit(call)
        case 'web_search':
          return await webSearch(call)
        case 'read_url':
          return await readUrl(call)
        default:
          return error(
            WEB_TOOL_NAMES.has(call.name)
              ? `${call.name} is not available here.`
              : `There is no tool named ${call.name}. This ${kind} can only be read.`,
            call.name,
          )
      }
    },
  }
}
