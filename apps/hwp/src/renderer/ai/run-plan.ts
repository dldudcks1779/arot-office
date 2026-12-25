/**
 * What one run of the Hangul assistant sends (decision 0237).
 *
 * A run is prepared once, when it starts: from the person's words, the document
 * as the context read it, the selection and the attachments. The sections of the
 * system text that the run needs then ride behind the ones every run gets; in the
 * light mode (key and local providers) only the core tools go out, and the others
 * wait in drawers that `open_tools` opens.
 *
 * The prompt cache of a provider keeps the front of a request (tools, then system
 * text, then the conversation). So nothing here is taken back within a
 * conversation, and what is added goes at the end, in the order it was added:
 * the sections behind the fixed text, the tools of a drawer behind the tools
 * already offered. Within one run the system text changes only by a drawer's
 * sections joining its end.
 */
import { INTRO, OLD_ROUTE_LINES, SECTIONS } from './system-sections'
import { BUILD_ROUTE_LINES } from './gosu-build-tool'

/** The drawers of the light mode, each with its tools in the order they are offered. */
export const DRAWERS = {
  tables: [
    'insert_table',
    'add_to_table',
    'remove_from_table',
    'delete_table',
    'merge_cells',
    'split_cell',
    'format_cells',
    'check_boxes',
    'check_layout',
    'insert_title_box',
  ],
  forms: ['list_fields', 'fill_field', 'check_form_guard'],
  styles: [
    'style_paragraphs',
    'read_style',
    'create_style',
    'edit_style',
    'replace_font',
    'list_paragraph_looks',
    'format_look',
  ],
  page: [
    'read_page_setup',
    'set_page_setup',
    'read_page_layout',
    'inspect_page_fit',
    'fit_pages',
    'set_columns',
    'insert_break',
    'set_page_border',
    'set_page_number',
    'set_header_footer',
  ],
  notes: [
    'list_notes',
    'insert_note',
    'edit_note',
    'delete_note',
    'read_note_settings',
    'set_note_settings',
  ],
  equations: ['insert_equations', 'list_equations', 'edit_equation'],
  pictures: [
    'list_pictures',
    'analyze_picture',
    'resize_picture',
    'delete_picture',
    'replace_picture',
    'move_picture',
    'image_search',
    'insert_image',
    'generate_image',
  ],
  references: [
    'insert_toc',
    'refresh_toc',
    'mark_index',
    'list_index_marks',
    'remove_index_mark',
    'insert_index',
    'refresh_index',
    'list_references',
    'audit_citations',
    'insert_citation',
    'switch_citation_style',
    'insert_bibliography',
    'refresh_bibliography',
    'search_references',
    'parse_reference_lines',
  ],
  outline: ['change_outline_level', 'move_outline_section', 'find_in_document'],
  memos: ['read_memos', 'reply_memo'],
  web: ['web_search', 'read_url'],
  skills: ['propose_skill'],
} as const satisfies Record<string, readonly string[]>

export type DrawerId = keyof typeof DRAWERS

export const DRAWER_IDS = Object.keys(DRAWERS) as DrawerId[]

const DRAWER_OF = new Map<string, DrawerId>(
  DRAWER_IDS.flatMap((id) => DRAWERS[id].map((name) => [name, id] as const)),
)

/** The drawer a tool waits in; undefined for a core tool. */
export function drawerOf(name: string): DrawerId | undefined {
  return DRAWER_OF.get(name)
}

/** The tools that act on the selection: in the light mode offered only to a run that has one. */
export const SELECTION_TOOLS: readonly string[] = [
  'read_selection',
  'replace_selection',
  'format_selection',
]

/**
 * Tools offered only from the run that needs them on (both modes), behind the
 * others: a Markdown attachment to bring in, an MCP server that writes Hangul files.
 */
export const LATE_TOOLS: readonly string[] = ['import_attachment', 'open_generated_hwp']

/** The name of the tool that opens drawers. */
export const OPEN_TOOLS = 'open_tools'

// ---------------------------------------------------------------------------
// The parts of the system text a prepared run is made of
// ---------------------------------------------------------------------------

const lines = (text: string) => text.split('\n')
const without = (text: string, drop: (line: string) => boolean) =>
  lines(text)
    .filter((line) => !drop(line))
    .join('\n')

const NONE_SELECTED = (line: string) => line.startsWith('- Without that block nothing is selected')
const NEVER = (line: string) => line.startsWith('- NEVER ')

/** The look section without the lines that send a test paper or a school document to its skill. */
const LOOK_BODY = SECTIONS.look.replace(`\n${OLD_ROUTE_LINES}`, '')

/** The text of a section that may join the end of a prepared run's system text. */
export const TAIL_SECTIONS = {
  look: LOOK_BODY,
  forms: SECTIONS.forms,
  toc: SECTIONS.toc,
  citations: without(SECTIONS.citations, NEVER),
  notes: SECTIONS.notes,
  page: SECTIONS.page,
  copyFormat: SECTIONS.copyFormat,
  pictures: SECTIONS.pictures,
  selection: without(SECTIONS.selection, NONE_SELECTED),
  memos: SECTIONS.memos,
  webPages: SECTIONS.webPages,
  // the light mode only: in the whole set they are always there
  styles: SECTIONS.styles,
  webSearch: SECTIONS.webSearch,
  // given by the host: see `notes` of `preparedSystem`
  importNote: '',
  generatedNote: '',
} satisfies Record<string, string>

export type TailSectionId = keyof typeof TAIL_SECTIONS

/** The sections a drawer brings along when it opens (the light mode). */
export const DRAWER_SECTIONS: Record<DrawerId, readonly TailSectionId[]> = {
  tables: [],
  forms: ['forms'],
  styles: ['styles', 'copyFormat'],
  page: ['page'],
  notes: ['notes'],
  equations: [],
  pictures: ['pictures'],
  references: ['toc', 'citations'],
  outline: [],
  memos: ['memos'],
  web: ['webSearch', 'webPages'],
  skills: [],
}

/** Always sent in a prepared run: where a test paper or a school document goes, and the guides. */
function routesSection(building: boolean): string {
  return [
    '## Test papers, school documents and guides',
    building ? BUILD_ROUTE_LINES : OLD_ROUTE_LINES,
    '- Rules this text leaves out until a request needs them (the look of a new document, filling in forms, page fit, official notation, equations) come back from lookup_hwp_guide.',
  ].join('\n')
}

/** Always sent in a prepared run: the lines of the conditional sections that must never be missing. */
const ALWAYS_LINES = [
  '## Always',
  ...lines(SECTIONS.selection).filter(NONE_SELECTED),
  ...lines(SECTIONS.citations).filter(NEVER),
].join('\n')

/** The areas of the tool map, each with its tools in the order they are named. */
const TOOL_AREAS: readonly (readonly [string, readonly string[]])[] = [
  [
    'Text',
    [
      'read_document',
      'find_text',
      'find_in_document',
      'replace_text',
      'replace_all',
      'insert_paragraphs',
      'delete_paragraph',
    ],
  ],
  ['The selected text', SELECTION_TOOLS],
  [
    'Formatting and styles',
    [
      'format_text',
      'format_paragraph',
      'style_paragraphs',
      'read_style',
      'create_style',
      'edit_style',
      'replace_font',
      'read_formatting',
      'list_paragraph_looks',
      'format_look',
    ],
  ],
  ['Tables', ['list_tables', 'read_table', 'fill_cells', ...DRAWERS.tables]],
  ['Form fields (누름틀)', DRAWERS.forms],
  ['Pages, columns, headers and footers', DRAWERS.page],
  ['Footnotes and endnotes', DRAWERS.notes],
  ['Equations', DRAWERS.equations],
  ['Pictures', DRAWERS.pictures],
  ['Outline', ['read_outline', 'change_outline_level', 'move_outline_section']],
  ['Contents, index and citations', DRAWERS.references],
  ['Memos', DRAWERS.memos],
  ['The web', DRAWERS.web],
  ['Guides', ['lookup_hwp_guide']],
]

/**
 * The tool map of the whole set: one line an area, the tool names only. Each tool
 * says itself what it does; this tells what there is. Only offered tools are named.
 */
export function toolMap(offered: ReadonlySet<string>): string {
  const rows = TOOL_AREAS.map(([area, names]) => {
    const here = names.filter((name) => offered.has(name))
    return here.length > 0 ? `- ${area}: ${here.join(', ')}.` : ''
  }).filter(Boolean)
  return [
    '## What the tools can do',
    'Each tool says what it does and what it takes. The areas:',
    ...rows,
  ].join('\n')
}

/**
 * The drawer list of the light mode: names only, every drawer whether open or not,
 * so that the text stays the same while drawers open.
 */
export function drawerList(offered: ReadonlySet<string>): string {
  const rows = DRAWER_IDS.map((id) => {
    const here = DRAWERS[id].filter((name) => offered.has(name))
    return here.length > 0 ? `- ${id}: ${here.join(', ')}` : ''
  }).filter(Boolean)
  return [
    '## Tools and drawers',
    `The tools in your list are ready. More wait in drawers to keep this request small: call ${OPEN_TOOLS} with the drawers the request needs (several at once) before you use their tools; they and their rules come from your next step on, and an open drawer stays open. A tool of a closed drawer called directly opens its drawer.`,
    ...rows,
  ].join('\n')
}

/** The fixed part of a prepared run's text, without the notes the skill adds. */
export function preparedSystem(options: {
  light: boolean
  building: boolean
  webOn: boolean
  offered: ReadonlySet<string>
}): string {
  const { light, building, webOn, offered } = options
  const parts = light
    ? [
        INTRO,
        drawerList(offered),
        SECTIONS.cannot,
        SECTIONS.newParagraphs,
        routesSection(building),
        SECTIONS.formatting,
        ALWAYS_LINES,
        SECTIONS.editing,
        SECTIONS.conversation,
      ]
    : [
        INTRO,
        toolMap(offered),
        SECTIONS.cannot,
        SECTIONS.newParagraphs,
        routesSection(building),
        SECTIONS.formatting,
        SECTIONS.styles,
        ALWAYS_LINES,
        SECTIONS.editing,
        ...(webOn ? [SECTIONS.webSearch] : []),
        SECTIONS.conversation,
      ]
  return parts.join('\n\n')
}

// ---------------------------------------------------------------------------
// What a run needs
// ---------------------------------------------------------------------------

/** What the context read of the document; null when it could not be read. */
export interface DocumentFacts {
  length: number
  /** all of the body text is in the default look (바탕글, nothing formatted) */
  plain: boolean
  fields: number
  tables: number
  notes: number
  memos: number
  pictures: number
}

export interface RunNeeds {
  request: string
  document: DocumentFacts | null
  selection: boolean
  attachments: readonly string[]
  light: boolean
  webOn: boolean
  /** the host can bring a Markdown attachment in (import_attachment) */
  importOn: boolean
  /** the host can open a Hangul file an MCP server wrote, and such a server is usable */
  generatedOn: boolean
}

export interface RunWants {
  sections: TailSectionId[]
  drawers: DrawerId[]
  late: string[]
}

/** Words of a request (Korean and English) that call for a part of the text. */
const WORDS = {
  write:
    /작성|써\s*줘|써줘|써\s*주|만들어|만들기|새\s*문서|초안|꾸며|꾸미|모양|디자인|보기\s*좋|예쁘|이쁘|깔끔|멋지|멋있|세련|표지|레이아웃|보고서|계획서|안내문|통신문|기안|공문|양식(으로|에\s*맞)|write|draft|compose|design|layout|new document|look (nice|better|good|professional|formal|polished)|pretty|beautiful|professional|polished/i,
  form: /양식|서식|채워|채우|기입|작성란|신청서|체크|☑|form|fill/i,
  table: /표|칸|셀|행을|열을|줄을|합치|나누|table|cell|row|column/i,
  toc: /차례|목차|색인|찾아보기|table of contents|\btoc\b|\bindex/i,
  citations: /참고\s*문헌|인용|문헌|APA|MLA|IEEE|Chicago|citation|bibliograph|reference/i,
  notes: /각주|미주|주석|footnote|endnote|(출처|근거)를?\s*(달|붙)/i,
  page: /쪽|페이지|용지|여백|가로|세로|다단|[2두]\s*단|단\s*나누|머리말|꼬리말|번호\s*매기|글머리|page|margin|landscape|portrait|columns?|header|footer/i,
  copy: /처럼|같은\s*(모양|서식)|똑같이|맞춰|서식\s*복사|모양\s*복사|look like|same (look|format)/i,
  pictures: /그림|사진|이미지|도표|차트|일러스트|로고|picture|image|photo|chart|logo/i,
  web: /https?:\/\/|www\.|검색|최신|인터넷|웹|링크|search|look up|\burl\b/i,
  equations: /수식|공식|방정식|분수|equation|formula/i,
  outline: /개요|수준|단락\s*(옮|이동)|순서\s*(바꾸|바꿔)|outline/i,
  styles: /스타일|글꼴|폰트|전체\s*서식|style|font/i,
  skills: /스킬|skill/i,
}

const isHwp = (name: string) => /\.hwpx?$/i.test(name)
const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name)
const isPicture = (name: string) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(name)

/**
 * The sections, drawers and late tools a run needs, in a fixed order. Where the
 * document could not be read, every section goes (what every run sent before).
 */
export function planRun(needs: RunNeeds): RunWants {
  const { request, document: doc, selection, attachments, light } = needs
  const says = (words: RegExp) => words.test(request)
  const sections: TailSectionId[] = []
  const drawers: DrawerId[] = []
  const late: string[] = []
  const want = (section: TailSectionId | null, ...open: DrawerId[]) => {
    if (section && !sections.includes(section)) sections.push(section)
    for (const id of open) if (!drawers.includes(id)) drawers.push(id)
  }
  const everything = doc === null
  const fact = (read: (facts: DocumentFacts) => boolean) => doc !== null && read(doc)
  const look = everything || fact((d) => d.plain || d.length < 300) || says(WORDS.write)
  if (look) want('look', 'tables', 'styles', 'page')
  if (everything || fact((d) => d.fields > 0) || says(WORDS.form)) want('forms', 'forms', 'tables')
  else if (fact((d) => d.tables > 0)) want('forms')
  if (says(WORDS.table)) want(null, 'tables')
  if (everything || says(WORDS.toc)) want('toc', ...(everything ? [] : ['references' as const]))
  if (everything || says(WORDS.citations))
    want('citations', ...(everything ? [] : ['references' as const]))
  if (everything || fact((d) => d.notes > 0) || says(WORDS.notes))
    want('notes', ...(everything ? [] : ['notes' as const]))
  if (everything || look || says(WORDS.page)) want('page', ...(look ? [] : ['page' as const]))
  if (everything || attachments.some(isHwp) || says(WORDS.copy)) want('copyFormat', 'styles')
  if (everything || attachments.some(isPicture) || says(WORDS.pictures))
    want('pictures', ...(everything ? [] : ['pictures' as const]))
  if (selection) want('selection')
  if (everything || fact((d) => d.memos > 0))
    want('memos', ...(everything ? [] : ['memos' as const]))
  if (needs.webOn && (everything || says(WORDS.web)))
    want('webPages', ...(everything ? [] : ['web' as const]))
  if (says(WORDS.equations)) want(null, 'equations')
  if (says(WORDS.outline)) want(null, 'outline')
  if (says(WORDS.styles)) want(null, 'styles')
  if (says(WORDS.skills)) want(null, 'skills')
  if (needs.importOn && attachments.some(isMarkdown)) {
    want('importNote')
    late.push('import_attachment')
  }
  if (needs.generatedOn) {
    want('generatedNote')
    late.push('open_generated_hwp')
  }
  return { sections, drawers: light ? drawers : [], late }
}
