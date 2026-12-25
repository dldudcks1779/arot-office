/**
 * Deck generation where the model in the chat writes the pages itself
 * (DeckAccess.modelWritesSlides, decision 0192): design_deck hands it the
 * design sheet (the template or its own style, the page format, the fonts) and
 * write_slides builds and lands the page specs it passes. No request leaves the
 * app from here. The generation pipeline (generate_deck) asks a model for every
 * style, outline and page; this is its counterpart for a connection that takes
 * no such requests.
 */
import type { AgentToolDef } from '../../shared/ipc'

/**
 * Pages of one write_slides call. A longer argument risks arriving cut, and
 * nothing reaches the panel while the program writes it: its silence watchdog
 * (IPC_STREAM_SILENCE_TIMEOUT_MS) would end the run.
 */
export const WRITE_SLIDES_MAX = 2

/** Tools of the generation pipeline, hidden while the model writes the slides */
export const PIPELINE_TOOLS: readonly string[] = ['plan_deck', 'generate_deck', 'regenerate_slide']

const DATA_SOURCE = {
  type: 'string',
  enum: ['user', 'document', 'search', 'sample'],
  description:
    "Required when the pages carry specific figures (%, money, magnitudes): where they came from — 'user'/'document'/'search' (run web_search or read_url first)/'sample' (disclose to the user)",
} as const

export const DECK_WRITER_TOOLS: AgentToolDef[] = [
  {
    name: 'design_deck',
    description:
      '[Before write_slides, once per deck] Settles the design and returns the design sheet: the deck style, the page spec format, the layout skeleton and the fonts. With a design template (the one selected for this document, or one named in style_template) the style is the template; leave style empty unless the user asks for a look that differs from it, and then pass just that request. Without a template, write the style yourself: call once without style to get its required structure, then again with style filled in.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic of the deck or of the pages' },
        style: {
          type: 'string',
          description:
            'Without a template: the complete style guide in the required structure. With a template: only a request of the user on top of it',
        },
        style_template: {
          type: 'string',
          description:
            "Optional: a built-in design template's id or name, or a saved style's name (from list_style_templates); it becomes the document's selected template",
        },
      },
      required: ['topic'],
    },
  },
  {
    name: 'write_slides',
    description: `[Creating a deck, adding pages, redoing a page] Builds the pages you wrote and lands them on the canvas. Call design_deck first and follow its sheet. At most ${WRITE_SLIDES_MAX} pages per call; call again for the rest, in page order, until every planned page is done. A page that does not build comes back with the reason: fix its spec and send only that page again. The result carries a layout audit; fix what it reports with execute_slide_script.`,
    inputSchema: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          minItems: 1,
          maxItems: WRITE_SLIDES_MAX,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Page title' },
              spec: {
                type: 'object',
                description:
                  'The page spec in the format of the design sheet: {background, elements}',
              },
            },
            required: ['title', 'spec'],
          },
        },
        insert_mode: {
          type: 'string',
          enum: ['replace', 'append'],
          description:
            'replace = these are the first pages of a new deck and everything on the canvas goes; append (default) = add at the end, also for every later call of the same new deck',
        },
        replace_slide_index: {
          type: 'integer',
          description:
            'Redo one existing page in place (0-based); pass exactly one page. read_slide first and keep its real text and data',
        },
        dataSource: DATA_SOURCE,
      },
      required: ['pages'],
    },
  },
]

export const DECK_WRITER_NOTE =
  '\n\nNote: on this connection plan_deck, generate_deck and regenerate_slide are unavailable and you write the slides yourself. Wherever the instructions above send work to them, use design_deck and write_slides instead:\n' +
  '- A whole new deck: gather the material first (web_search, read_attachment), plan the pages (a narrative core hook, a cover, varied layouts, a closing page), then design_deck once, then write_slides with insert_mode:"replace" for the first pages and "append" for the rest, until every planned page is done.\n' +
  '- More pages for an existing deck: look at the existing pages, design_deck, then write_slides with insert_mode:"append".\n' +
  '- Redoing a page: read_slide, design_deck unless you already have the sheet, then write_slides with replace_slide_index.\n' +
  '- Photos: call image_search first and put the returned URLs into image elements; nothing is searched for you.\n' +
  '- Style templates work the same: style_template goes to design_deck.\n'

/** Every string a page shows, for the figure check (coordinates and sizes are no figures) */
export function specText(spec: unknown): string {
  const out: string[] = []
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        if (key === 'text' && typeof inner === 'string') out.push(inner)
        // a table cell may be a bare string
        else if (key === 'rows' && Array.isArray(inner))
          for (const cell of inner.flat()) {
            if (typeof cell === 'string') out.push(cell)
            else walk(cell)
          }
        else walk(inner)
      }
    }
  }
  walk(spec)
  return out.join('\n')
}

/** A spec a model passed as text instead of an object is taken as it is */
export function specJsonOf(spec: unknown): string {
  return typeof spec === 'string' ? spec : JSON.stringify(spec ?? null)
}
