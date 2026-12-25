import { describe, expect, it, vi } from 'vitest'
import type { AgentMessage, ToolExecution } from '@genoffice/agent-core'
import type { InfographicRequest, InfographicRow } from '@genoffice/pipelines/infographics'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { applyPatches } from '../src/renderer/document/patch'
import { buildProjection } from '../src/renderer/ai/redact'
import { createHtmlSkillCore, type HtmlDocAccess } from '../src/renderer/ai/tools'
import { createDocumentSkill } from '../src/renderer/ai/html-skill'
import { infographicMarker, INFOGRAPHIC_MARKER_ATTR } from '../src/renderer/ai/infographic-guide'
import {
  alignSequences,
  briefDiagramCount,
  conversationInfographicSources,
  countMarkerAttributes,
  documentSourceText,
  findInfographicMarkers,
  pageBodyFont,
  pageLang,
} from '../src/renderer/ai/infographic-markers'
import { infographicPhrases } from '../src/renderer/ai/infographics'
import { runHtmlStaticQualityAudit } from '../src/renderer/ai/html-qc'
import { PLAN_MAX_CHARS, type PageWriteResult } from '../src/renderer/ai/page-writer'

// ── fixtures ────────────────────────────────────────────────────────────────

const USER = 'Sales in 2022 were 120 units and sales in 2023 were 150 units.'
const SEARCH_OUTPUT = [
  '1. Release guide',
  '   https://example.org/release',
  '   First Plan the scope, then Build the feature, then Test it before shipping.',
  '2. Unrelated page',
  '   https://example.org/other',
  '   Nothing to see here.',
].join('\n')

function row(fields: Partial<InfographicRow>): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

const SALES: InfographicRequest = {
  kind: 'bar',
  title: 'Sales by year',
  sample: false,
  rows: [
    row({ label: '2022', value: 120, unit: 'units', evidence: 'Sales in 2022 were 120 units' }),
    row({ label: '2023', value: 150, unit: 'units', evidence: 'sales in 2023 were 150 units' }),
  ],
}
const STEPS: InfographicRequest = {
  kind: 'steps',
  title: 'Release steps',
  sample: false,
  rows: [
    row({ label: 'Plan', text: 'the scope', evidence: 'Plan the scope' }),
    row({ label: 'Build', text: 'the feature', evidence: 'Build the feature' }),
    row({ label: 'Test', text: 'before shipping', evidence: 'Test it before shipping' }),
  ],
}
const WRONG_VALUE: InfographicRequest = {
  ...SALES,
  rows: [SALES.rows[0]!, { ...SALES.rows[1]!, value: 175 }],
}
const SAMPLE: InfographicRequest = {
  kind: 'bar',
  title: 'Example sales',
  sample: true,
  rows: [
    row({ label: 'North', value: 10, unit: 'units' }),
    row({ label: 'South', value: 20, unit: 'units' }),
  ],
}
const TOO_LONG: InfographicRequest = {
  ...SAMPLE,
  rows: [
    row({ label: 'word '.repeat(38).trim(), value: 1, unit: 'u' }),
    row({ label: 'Short', value: 2, unit: 'u' }),
  ],
}

const marker = (request: InfographicRequest) => infographicMarker(request)

/** the PC HTML AI: the infographic feature is on */
const ON = { infographics: true } as const

const DOC = `<!doctype html>
<html lang="en">
<head><title>Report</title>
<style>:root { --brief-font-body: Georgia, serif; }</style>
</head>
<body>
<h1>Quarterly</h1>
<template id="keep"><p>kept as is</p></template>
<svg viewBox="0 0 10 10" class="logo"><circle cx="5" cy="5" r="4"/></svg>
<p>Closing note.</p>
</body>
</html>`

const MESSAGES: AgentMessage[] = [
  { role: 'user', text: `${USER}\n\n## Document\noutline …` },
  {
    role: 'assistant',
    text: 'I think sales in 2024 were 999 units.',
    toolCalls: [{ id: 's1', name: 'web_search', input: { query: 'release steps' } }],
  },
  { role: 'tool', results: [{ id: 's1', name: 'web_search', output: SEARCH_OUTPUT }] },
]

/** in-memory stand-in for the App: same compile → apply → version bookkeeping as tests/tools.test.ts */
function fakeAccess(initial: string, extra: Partial<HtmlDocAccess> = {}) {
  let text = initial
  let version = 1
  let lastManual = 0
  let map: ParseMap | null = null
  const writes: string[] = []
  const getMap = () => {
    if (!map || map.version !== version) map = buildParseMap(text, version, map)
    return map
  }
  const access: HtmlDocAccess = {
    getText: () => text,
    getVersion: () => version,
    getMap,
    getLastManualVersion: () => lastManual,
    getFilePath: () => '/tmp/page.html',
    getSelectedSid: () => null,
    applyOps: (ops: HtmlOp[]) => {
      const compiled = compileOps(text, getMap(), ops)
      if (compiled.errors.length) return { ok: false, errors: compiled.errors }
      text = applyPatches(text, compiled.patches)
      writes.push(text)
      version++
      return { ok: true, ranges: compiled.patches.map((p) => [p.from, p.from + p.text.length]) }
    },
    replaceAll: (html) => {
      text = html
      writes.push(text)
      version++
    },
    getInfographicSources: () => conversationInfographicSources([USER], MESSAGES, 'en'),
    ...extra,
  }
  return {
    access,
    writes,
    userTypes(next: string) {
      text = next
      version++
      lastManual = version
    },
    restore(snapshot: string) {
      text = snapshot
      version++
    },
    get text() {
      return text
    },
  }
}

const call = (name: string, input: Record<string, unknown>) => ({ id: 'c1', name, input })
const sidOf = (access: HtmlDocAccess, tag: string, nth = 0) =>
  access.getMap().elements.filter((e) => e.tag === tag)[nth]!.sid

function expectNoLeak(text: string) {
  expect(text).not.toContain(INFOGRAPHIC_MARKER_ATTR)
}

/** a page as the writers return it: the doc's head, a body with the given markup */
const page = (body: string) =>
  `<!doctype html>\n<html lang="en">\n<head><title>New</title><style>:root{--brief-font-body:Georgia}</style></head>\n<body>\n<h1>New page</h1>\n${body}\n</body>\n</html>`

// ── pure parts ──────────────────────────────────────────────────────────────

describe('infographic markers: finding and material', () => {
  it('finds well-formed markers and decodes the request the way the HTML parser does', () => {
    const text = `<p>a</p>\n${marker(STEPS)}\n<template\n  ${INFOGRAPHIC_MARKER_ATTR} = "${marker(SALES).split('"')[1]}" >  </template >`
    const found = findInfographicMarkers(text)
    expect(found).toHaveLength(2)
    expect(JSON.parse(found[0]!.request)).toEqual(STEPS)
    expect(JSON.parse(found[1]!.request)).toEqual(SALES)
    expect(text.slice(found[0]!.start, found[0]!.end)).toBe(marker(STEPS))
    // single quotes, an extra attribute, or content are not the marker form
    expect(findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}='{}'></template>`)).toEqual(
      [],
    )
    expect(
      findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}="{}" id="x"></template>`),
    ).toEqual([])
    expect(
      findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}="{}">x</template>`),
    ).toEqual([])
    expect(countMarkerAttributes(`<div DATA-IEUM-VIZ="1"></div> ${INFOGRAPHIC_MARKER_ATTR}`)).toBe(
      2,
    )
  })

  it('reads the page language and body font for the figures', () => {
    expect(pageLang(DOC)).toBe('en')
    expect(pageLang('<html><body></body></html>')).toBe('')
    expect(pageLang('<html class="x" lang=ko-KR>')).toBe('ko-KR')
    expect(pageBodyFont(DOC)).toBe('Georgia, serif')
    expect(pageBodyFont('<p></p>')).toBeUndefined()
  })

  it('collects the user, answers and read material, never the model', () => {
    const messages: AgentMessage[] = [
      ...MESSAGES,
      {
        role: 'assistant',
        text: '',
        toolCalls: [
          { id: 'a1', name: 'read_attachment', input: { index: 0 } },
          { id: 'a2', name: 'read_url', input: { url: 'https://example.org/x' } },
          { id: 'a3', name: 'plan_page', input: { mode: 'new' } },
          { id: 'a4', name: 'read_attachment', input: { index: 1 } },
        ],
      },
      {
        role: 'tool',
        results: [
          {
            id: 'a1',
            name: 'read_attachment',
            output:
              'report.pdf — 40 chars total, this slice 0–40 (end)\n\nVisitors in 2024 were 12500 people.',
          },
          {
            id: 'a2',
            name: 'read_url',
            output:
              'City stats — characters 0..30 of 30 (end)\nhttps://example.org/x\n\nPopulation 950 thousand.',
          },
          { id: 'a3', name: 'plan_page', output: 'Brief confirmed. Revenue was 777.' },
          { id: 'a4', name: 'read_attachment', output: 'secret.xlsx: failed', isError: true },
        ],
      },
    ]
    const sources = conversationInfographicSources(['typed text'], messages, 'en')
    expect(sources.map((s) => s.name)).toEqual([
      '',
      // a search result is named by its title and address, both as text
      'Release guide (https://example.org/release)',
      'Unrelated page (https://example.org/other)',
      'report.pdf',
      'City stats',
    ])
    expect(sources[1]!.text).toContain('Plan the scope')
    expect(sources[3]!.text).toBe('\nVisitors in 2024 were 12500 people.')
    const all = sources.map((s) => s.text).join('\n')
    expect(all).not.toContain('999') // the assistant's words
    expect(all).not.toContain('777') // plan_page's output
    expect(all).not.toContain('failed')
  })

  it('reads the document as text and keeps withheld spans out of it', () => {
    const doc = `<html><body><table><tr><td>North</td><td>40</td></tr></table>
<p data-gx-redact="sales">South 99</p><p>East&nbsp;&amp; West 5</p><script>var x = 77</script></body></html>`
    const text = documentSourceText(buildProjection(doc, buildParseMap(doc, 1)))
    expect(text).toContain('North 40')
    expect(text).toContain('East & West 5')
    expect(text).not.toContain('99')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('77')
  })

  it('counts the diagrams a confirmed brief names', () => {
    expect(
      briefDiagramCount([
        { brief: 'Intro.\nInfographic: bar — sales by year from the user' },
        { brief: 'No diagram here' },
        { brief: 'infographic: steps — release' },
      ]),
    ).toBe(2)
    // only a line that starts with the label and names one of the kinds
    expect(
      briefDiagramCount([
        {
          brief: [
            '- Infographic: donut — share by region',
            '2. Infographic: line — visitors by month',
            'See the Infographic: bar section below.',
            'Infographic: none needed here',
            'Infographic: chart — a chart',
            'Infographics: bar — a typo of the label',
          ].join('\n'),
        },
      ]),
    ).toBe(2)
  })
})

// ── apply_ops ───────────────────────────────────────────────────────────────

describe('apply_ops with infographic markers', () => {
  it('turns markers into figures in one atomic edit, keeping the rest of the page byte for byte', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const applyOps = vi.spyOn(doc.access, 'applyOps')
    const h1 = sidOf(doc.access, 'h1')
    const p = sidOf(doc.access, 'p', 1)
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          { op: 'insert_html', sid: h1, position: 'after', html: `\n${marker(SALES)}` },
          { op: 'insert_html', sid: p, position: 'before', html: `${marker(STEPS)}\n` },
        ],
      }),
    )
    expect(r.isError).toBeFalsy()
    expect(r.mutated).toBe(true)
    expect(applyOps).toHaveBeenCalledTimes(1)
    expectNoLeak(doc.text)
    const host = document.createElement('div')
    host.innerHTML = doc.text
    const figures = host.querySelectorAll('figure')
    expect(figures).toHaveLength(2)
    // the user's message has no name: no source line; the search result is named by its title
    expect(figures[0]!.textContent).not.toContain('Release guide')
    expect(figures[1]!.textContent).toContain('Release guide')
    // what was there stays exactly as it was
    expect(doc.text).toContain('<template id="keep"><p>kept as is</p></template>')
    expect(doc.text).toContain(
      '<svg viewBox="0 0 10 10" class="logo"><circle cx="5" cy="5" r="4"/></svg>',
    )
    const withoutFigures = doc.text.replace(/<figure[\s\S]*?<\/figure>/g, '')
    expect(withoutFigures).toBe(
      DOC.replace('</h1>\n', '</h1>\n\n').replace('</svg>\n', '</svg>\n\n'),
    )
  })

  it('leaves an ordinary batch alone and answers synchronously', () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'set_text', sid: sidOf(doc.access, 'h1'), text: 'Yearly' }],
      }),
    ) as ToolExecution
    expect(r).not.toBeInstanceOf(Promise)
    expect(r.isError).toBeFalsy()
    expect(doc.text).toBe(DOC.replace('Quarterly', 'Yearly'))
  })

  it.each([
    ['single-quoted', `<template ${INFOGRAPHIC_MARKER_ATTR}='{"kind":"bar"}'></template>`],
    ['with content', `<template ${INFOGRAPHIC_MARKER_ATTR}="{}">x</template>`],
    ['inside a comment', `<!-- ${marker(STEPS)} -->`],
    ['cut off', marker(STEPS).slice(0, 60)],
  ])('refuses a %s marker and changes nothing', async (_name, html) => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: sidOf(doc.access, 'h1'), position: 'after', html }],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toMatch(/^0 of 1 ops applied — A diagram marker is not in the required form/)
    expect(doc.text).toBe(DOC)
    expect(doc.writes).toEqual([])
  })

  it('refuses a marker typed into a text or attribute field', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'set_text', sid: sidOf(doc.access, 'h1'), text: marker(STEPS) }],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('not in the required form')
    expect(doc.text).toBe(DOC)
  })

  it('refuses the whole batch when one of several markers fails the check', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(STEPS),
          },
          { op: 'set_text', sid: sidOf(doc.access, 'p', 1), text: 'New closing.' },
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'after',
            html: marker(WRONG_VALUE),
          },
        ],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('0 of 3 ops applied')
    expect(r.output).toContain('Diagram 2 of 2')
    expect(r.output).toContain('175')
    expect(r.output).toContain('ask_questions')
    expect(r.output).not.toContain('Diagram 1 of 2')
    expect(doc.text).toBe(DOC)
  })

  it('asks for a split instead of writing a diagram that does not fit, without asking about example data', async () => {
    const confirm = vi.fn(async () => true)
    const doc = fakeAccess(DOC, { confirmSampleInfographics: confirm })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(TOO_LONG),
          },
        ],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toMatch(/split/i)
    expect(r.output).toContain('Nothing was written.')
    expect(confirm).not.toHaveBeenCalled()
    expect(doc.text).toBe(DOC)
  })

  it('writes example data only after the person agrees, and says so in the figure', async () => {
    const declined = fakeAccess(DOC, { confirmSampleInfographics: async () => false })
    let core = createHtmlSkillCore(declined.access, ON)
    core.buildContext()
    const ops = (access: HtmlDocAccess) => ({
      ops: [
        { op: 'insert_html', sid: sidOf(access, 'h1'), position: 'after', html: marker(SAMPLE) },
      ],
    })
    const no = await core.executeTool(call('apply_ops', ops(declined.access)))
    expect(no.isError).toBe(true)
    expect(no.output).toContain('declined diagrams with made-up example figures')
    expect(declined.text).toBe(DOC)

    // no way to ask (no card) is a refusal, never a silent yes
    const unasked = fakeAccess(DOC, { confirmSampleInfographics: undefined })
    core = createHtmlSkillCore(unasked.access, ON)
    core.buildContext()
    expect((await core.executeTool(call('apply_ops', ops(unasked.access)))).isError).toBe(true)
    expect(unasked.text).toBe(DOC)

    const confirm = vi.fn(async () => true)
    const allowed = fakeAccess(DOC, { confirmSampleInfographics: confirm })
    core = createHtmlSkillCore(allowed.access, ON)
    core.buildContext()
    const yes = await core.executeTool(call('apply_ops', ops(allowed.access)))
    expect(yes.isError).toBeFalsy()
    expect(confirm).toHaveBeenCalledWith(1)
    expectNoLeak(allowed.text)
    expect(allowed.text).toContain(infographicPhrases('en').sample)
  })

  it('does not write when the person stops the run while the example question is open', async () => {
    const controller = new AbortController()
    const doc = fakeAccess(DOC, {
      // Stop closes the card as "no" and aborts the run
      confirmSampleInfographics: async () => {
        controller.abort()
        return false
      },
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
        ],
      }),
      controller.signal,
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('Stopped by the user')
    expect(doc.text).toBe(DOC)
  })

  it('does not write over an edit the user made before or during the write', async () => {
    const before = fakeAccess(DOC)
    let core = createHtmlSkillCore(before.access, ON)
    core.buildContext()
    before.userTypes(DOC.replace('Closing', 'Final'))
    const html = marker(STEPS)
    const r1 = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: sidOf(before.access, 'h1'), position: 'after', html }],
      }),
    )
    expect(r1.isError).toBe(true)
    expect(r1.output).toContain('The document changed')
    expect(before.text).toBe(DOC.replace('Closing', 'Final'))

    const during: ReturnType<typeof fakeAccess> = fakeAccess(DOC, {
      confirmSampleInfographics: async () => {
        during.userTypes(DOC.replace('Closing', 'Final'))
        return true
      },
    })
    core = createHtmlSkillCore(during.access, ON)
    core.buildContext()
    const r2 = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(during.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
        ],
      }),
    )
    expect(r2.isError).toBe(true)
    expect(r2.output).toContain('The document changed')
    expect(during.text).toBe(DOC.replace('Closing', 'Final'))
  })

  it('draws a table of the document but never a withheld value, and keeps the withheld mark', async () => {
    const page = `<!doctype html>
<html lang="en"><head><title>T</title></head><body>
<table><tr><td>North</td><td>40</td></tr><tr><td>South</td><td>60</td></tr></table>
<p data-gx-redact="sales">West 90</p>
</body></html>`
    const table: InfographicRequest = {
      kind: 'bar',
      title: 'Regions',
      sample: false,
      rows: [
        row({ label: 'North', value: 40, evidence: 'North 40' }),
        row({ label: 'South', value: 60, evidence: 'South 60' }),
      ],
    }
    const hidden: InfographicRequest = {
      ...table,
      rows: [...table.rows, row({ label: 'West', value: 90, evidence: 'West 90' })],
    }
    const doc = fakeAccess(page, { getInfographicSources: () => [] })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const at = () => sidOf(doc.access, 'table')

    const refused = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: at(), position: 'after', html: marker(hidden) }],
      }),
    )
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('not found in any material')
    expect(doc.text).toBe(page)

    const ok = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: at(), position: 'after', html: marker(table) }],
      }),
    )
    expect(ok.isError).toBeFalsy()
    expectNoLeak(doc.text)
    expect(doc.text).toContain('<p data-gx-redact="sales">West 90</p>')
    expect(doc.text).toContain('<figure')
    expect(doc.text).not.toMatch(/Source|출처/)
  })

  it('after reopening, changes one diagram with replace_element and the change undoes as one step', async () => {
    const first = fakeAccess(DOC)
    let core = createHtmlSkillCore(first.access, ON)
    core.buildContext()
    await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'h1'),
            position: 'after',
            html: `\n${marker(SALES)}`,
          },
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'p', 1),
            position: 'before',
            html: `${marker(STEPS)}\n`,
          },
        ],
      }),
    )
    const saved = first.text
    expect(saved.match(/<figure/g)).toHaveLength(2)

    // reopened: plain HTML in a new document access and a new conversation
    const reopened = fakeAccess(saved)
    core = createHtmlSkillCore(reopened.access, ON)
    core.buildContext()
    const figures = reopened.access.getMap().elements.filter((e) => e.tag === 'figure')
    const [firstFigure, secondFigure] = figures.map((e) => saved.slice(e.range[0], e.range[1]))
    const shorter: InfographicRequest = {
      ...STEPS,
      rows: STEPS.rows.slice(0, 2),
      title: 'Release steps, short',
    }
    const snapshot = reopened.text
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'replace_element', sid: figures[1]!.sid, html: marker(shorter) }],
      }),
    )
    expect(r.isError).toBeFalsy()
    expect(reopened.writes).toHaveLength(1)
    expectNoLeak(reopened.text)
    expect(reopened.text).toContain(firstFigure!)
    expect(reopened.text).not.toContain(secondFigure!)
    expect(reopened.text).toContain('Release steps, short')
    // the app's undo restores the run's snapshot: one step back to the saved page
    reopened.restore(snapshot)
    expect(reopened.text).toBe(saved)
  })

  it('keeps a figure out of the static quality findings about hardcoded colors', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(SALES),
          },
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'before',
            html: marker(STEPS),
          },
        ],
      }),
    )
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
    const codes = runHtmlStaticQualityAudit(doc.text, { userPrompt: USER }).findings.map(
      (f) => f.code,
    )
    expect(codes).toEqual([])
  })
})

// ── whole pages ─────────────────────────────────────────────────────────────

describe('write_page with infographic markers', () => {
  const writes = (doc: ReturnType<typeof fakeAccess>) => createHtmlSkillCore(doc.access, ON)
  const modelWrites = { modelWritesPage: () => true }

  it('lands the page with figures in one replace', async () => {
    const doc = fakeAccess('', modelWrites)
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(`${marker(SALES)}\n${marker(STEPS)}`) }),
    )
    expect(r.isError).toBeFalsy()
    expect(r.output).toContain('2 diagram(s) drawn')
    expect(doc.writes).toHaveLength(1)
    expectNoLeak(doc.text)
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
    expect(doc.text.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
  })

  it.each([
    [
      'a malformed marker',
      `<template ${INFOGRAPHIC_MARKER_ATTR}='{}'></template>`,
      'not in the required form',
    ],
    ['a value the material does not state', marker(WRONG_VALUE), 'Diagram 2 of 2'],
    ['a diagram that does not fit', marker(TOO_LONG), 'split'],
  ])('refuses %s and leaves the document as it was', async (_name, body, message) => {
    const doc = fakeAccess(DOC, modelWrites)
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(`${marker(STEPS)}\n${body}`) }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain(message)
    expect(r.output).toContain('The document is unchanged. Fix it and call write_page again')
    expect(doc.writes).toEqual([])
    expect(doc.text).toBe(DOC)
  })

  it('refuses a page the stop reached while the example question was open', async () => {
    const controller = new AbortController()
    const doc = fakeAccess('', {
      ...modelWrites,
      confirmSampleInfographics: async () => {
        controller.abort()
        return false
      },
    })
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(marker(SAMPLE)) }),
      controller.signal,
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('Stopped by the user')
    expect(doc.writes).toEqual([])
  })

  it('writes an ordinary page as before', async () => {
    const doc = fakeAccess('', modelWrites)
    const core = writes(doc)
    core.buildContext()
    const html = page('<p>Plain text.</p>')
    const r = await core.executeTool(call('write_page', { html }))
    expect(r.isError).toBeFalsy()
    expect(doc.text).toBe(html)
  })

  it('needs every diagram the confirmed brief named', async () => {
    const brief = {
      core_hook: 'Sales grew',
      style: { tone: 'calm' },
      sections: [{ title: 'Sales', brief: 'Infographic: bar — sales by year from the user' }],
    }
    const doc = fakeAccess('', {
      ...modelWrites,
      confirmBrief: async (b) => ({ kind: 'confirmed', brief: b }),
    })
    const core = writes(doc)
    core.buildContext()
    const planned = await core.executeTool(call('plan_page', { mode: 'new', brief }))
    expect(planned.isError).toBeFalsy()
    expect(planned.output).toContain('quote diagram evidence word for word')
    const missing = await core.executeTool(call('write_page', { html: page('<p>No chart.</p>') }))
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('names 1 diagram(s), but the page holds 0')
    expect(doc.writes).toEqual([])
    const ok = await core.executeTool(call('write_page', { html: page(marker(SALES)) }))
    expect(ok.isError).toBeFalsy()
    expectNoLeak(doc.text)
  })
})

describe('the page writer (plan_page, write_document) with infographic markers', () => {
  const writer =
    (html: string | null): HtmlDocAccess['writePage'] =>
    async (): Promise<PageWriteResult> =>
      html === null ? { ok: false, error: 'stopped' } : { ok: true, html }

  it('write_document lands the written page with its figures', async () => {
    const doc = fakeAccess('', { writePage: writer(page(marker(SALES))) })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'A sales memo with a chart' }))
    expect(r.isError).toBeFalsy()
    expect(doc.writes).toHaveLength(1)
    expectNoLeak(doc.text)
    expect(doc.text).toContain('<figure')
  })

  it('write_document refuses a page whose diagram fails, and leaves the document as it was', async () => {
    const doc = fakeAccess(DOC, { writePage: writer(page(marker(WRONG_VALUE))) })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'A sales memo with a chart' }))
    expect(r.isError).toBe(true)
    expect(r.output).toContain('call write_document again')
    expect(doc.writes).toEqual([])
    expect(doc.text).toBe(DOC)
  })

  it('a stopped writer writes nothing', async () => {
    const doc = fakeAccess(DOC, { writePage: writer(null) })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'memo' }))
    expect(r.isError).toBe(true)
    expect(doc.writes).toEqual([])
  })

  it('a confirmed brief that names a diagram refuses a page without it; with it the page lands', async () => {
    const raw = {
      core_hook: 'Sales grew',
      style: { tone: 'calm' },
      sections: [
        { title: 'Sales', brief: 'Infographic: bar — sales by year from the user' },
        { title: 'Release', brief: 'Infographic: steps — from the release guide' },
      ],
    }
    let html = page(marker(SALES))
    const doc = fakeAccess('', {
      planBrief: async () => ({ ok: true, raw }),
      confirmBrief: async (b) => ({ kind: 'confirmed', brief: b }),
      writePage: async () => ({ ok: true, html }),
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const missing = await core.executeTool(call('plan_page', { mode: 'new' }))
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('names 2 diagram(s), but the page holds 1')
    expect(missing.output).toContain('call plan_page with mode "new"')
    expect(doc.writes).toEqual([])

    html = page(`${marker(SALES)}\n${marker(STEPS)}`)
    const landed = await core.executeTool(call('plan_page', { mode: 'new' }))
    expect(landed.isError).toBeFalsy()
    expectNoLeak(doc.text)
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
  })
})

// ── review fixes ────────────────────────────────────────────────────────────

/** one web_search call and its result, the way the loop records them */
function searched(id: string, output: string): AgentMessage[] {
  return [
    {
      role: 'assistant',
      text: '',
      toolCalls: [{ id, name: 'web_search', input: { query: 'q' } }],
    },
    { role: 'tool', results: [{ id, name: 'web_search', output }] },
  ]
}

const MARKET_SEARCH = [
  '1. Market guide',
  '   https://example.org/market',
  '   North 10 units and South 20 units this year.',
].join('\n')

const REGIONS_BAR: InfographicRequest = {
  kind: 'bar',
  title: 'Units by region',
  sample: false,
  rows: [
    row({ label: 'North', value: 10, unit: 'units', evidence: 'North 10 units' }),
    row({ label: 'South', value: 20, unit: 'units', evidence: 'South 20 units' }),
  ],
}

/** the same values as a donut, quoting the description lines of a drawn bar */
const REGIONS_DONUT: InfographicRequest = {
  kind: 'donut',
  title: 'Share by region',
  sample: false,
  rows: [
    row({ label: 'North', value: 10, unit: 'units', evidence: 'North: 10 units' }),
    row({ label: 'South', value: 20, unit: 'units', evidence: 'South: 20 units' }),
  ],
}

const figureSids = (access: HtmlDocAccess) =>
  access
    .getMap()
    .elements.filter((e) => e.tag === 'figure')
    .map((e) => e.sid)

const sourceLines = (html: string) =>
  [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('figure > p')]
    .map((p) => p.textContent ?? '')
    .filter((text) => text.startsWith('Source: '))

describe('example diagrams are never evidence', () => {
  it('refuses a real diagram whose values only an allowed example diagram states', async () => {
    const first = fakeAccess(DOC, {
      getInfographicSources: () => [],
      confirmSampleInfographics: async () => true,
    })
    let core = createHtmlSkillCore(first.access, ON)
    core.buildContext()
    const drawn = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
        ],
      }),
    )
    expect(drawn.isError).toBeFalsy()
    expect(first.text).toContain(infographicPhrases('en').sample)

    const real = (evidence: (label: string, value: number) => string): InfographicRequest => ({
      ...REGIONS_DONUT,
      rows: REGIONS_DONUT.rows.map((r) => ({ ...r, evidence: evidence(r.label, r.value!) })),
    })
    // the same conversation, and the page reopened in a new one
    const reopened = fakeAccess(first.text, { getInfographicSources: () => [] })
    for (const doc of [first, reopened]) {
      core = createHtmlSkillCore(doc.access, ON)
      core.buildContext()
      for (const request of [
        real((label, value) => `${label} ${value} units`),
        real((label, value) => `${label}: ${value} units`),
      ]) {
        const before = doc.text
        const r = await core.executeTool(
          call('apply_ops', {
            ops: [
              {
                op: 'insert_html',
                sid: sidOf(doc.access, 'h1'),
                position: 'after',
                html: marker(request),
              },
            ],
          }),
        )
        expect(r.isError, r.output).toBe(true)
        expect(r.output).toContain('not found in any material')
        expect(doc.text).toBe(before)
      }
    }
  })

  it('still reads the rest of the page around an example diagram', async () => {
    const doc = fakeAccess(DOC, {
      getInfographicSources: () => [],
      confirmSampleInfographics: async () => true,
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'before',
            html: '<p>Stores in 2024 were 12 shops and stores in 2025 were 15 shops.</p>\n',
          },
        ],
      }),
    )
    const text = documentSourceText(buildProjection(doc.text, buildParseMap(doc.text, 1)))
    expect(text).toContain('Stores in 2024 were 12 shops')
    expect(text).toContain('Closing note.')
    expect(text).not.toContain('North')
    expect(text).not.toContain(infographicPhrases('en').sample)
  })
})

describe('a redrawn diagram keeps its sources', () => {
  it('names the search result of a reopened diagram when it is drawn again', async () => {
    const first = fakeAccess(DOC, {
      getInfographicSources: () =>
        conversationInfographicSources([], searched('m1', MARKET_SEARCH), 'en'),
    })
    let core = createHtmlSkillCore(first.access, ON)
    core.buildContext()
    const drawn = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'h1'),
            position: 'after',
            html: marker(REGIONS_BAR),
          },
        ],
      }),
    )
    expect(drawn.isError, drawn.output).toBeFalsy()
    const original = sourceLines(first.text)
    expect(original).toHaveLength(1)
    expect(original[0]).toContain('Market guide')

    // reopened: a new conversation that never saw the search
    const reopened = fakeAccess(first.text, { getInfographicSources: () => [] })
    core = createHtmlSkillCore(reopened.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'replace_element',
            sid: figureSids(reopened.access)[0]!,
            html: marker(REGIONS_DONUT),
          },
        ],
      }),
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(reopened.text).toContain('Share by region')
    expect(reopened.text).not.toContain('Units by region')
    expect(sourceLines(reopened.text)).toEqual(original)
  })

  it('keeps every source of a diagram drawn from two search results', async () => {
    const two = [
      '1. North report',
      '   https://example.org/north',
      '   North 10 units.',
      '2. South report',
      '   https://example.org/south',
      '   South 20 units.',
    ].join('\n')
    const first = fakeAccess(DOC, {
      getInfographicSources: () => conversationInfographicSources([], searched('m2', two), 'en'),
    })
    let core = createHtmlSkillCore(first.access, ON)
    core.buildContext()
    const drawn = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'h1'),
            position: 'after',
            html: marker(REGIONS_BAR),
          },
        ],
      }),
    )
    expect(drawn.isError, drawn.output).toBeFalsy()
    const original = sourceLines(first.text)
    expect(original[0]).toMatch(/^Source: \[1\] North report.*; \[2\] South report/)

    const reopened = fakeAccess(first.text, { getInfographicSources: () => [] })
    core = createHtmlSkillCore(reopened.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'replace_element',
            sid: figureSids(reopened.access)[0]!,
            html: marker(REGIONS_DONUT),
          },
        ],
      }),
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(sourceLines(reopened.text)).toEqual(original)
    const items = [
      ...new DOMParser().parseFromString(reopened.text, 'text/html').querySelectorAll('figure li'),
    ].map((li) => li.textContent ?? '')
    expect(items.find((t) => t.startsWith('North'))).toMatch(/\[1\]$/)
    expect(items.find((t) => t.startsWith('South'))).toMatch(/\[2\]$/)
  })
})

describe('with the infographic feature off (the mobile HTML AI)', () => {
  const OLD_CHART_RULE =
    '- Real data: charts as inline <svg> with width/height, tables as real <table>; never invent facts or numbers, and attribute sources when web_search was used.'

  it('gives the prompt it gave before the feature', () => {
    const off = createDocumentSkill(fakeAccess(DOC).access).systemPrompt
    expect(off).toContain(OLD_CHART_RULE)
    expect(off).not.toContain(INFOGRAPHIC_MARKER_ATTR)
    expect(off).not.toMatch(/## Infographics|infographic marker/i)
    const on = createDocumentSkill(fakeAccess(DOC).access, undefined, ON).systemPrompt
    expect(on).toContain(INFOGRAPHIC_MARKER_ATTR)
    expect(on).not.toContain(OLD_CHART_RULE)
  })

  it('draws a chart as inline SVG through apply_ops as before, and never turns a marker into a figure', async () => {
    const doc = fakeAccess(DOC, { getInfographicSources: () => [] })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const svg =
      '<svg width="200" height="100" viewBox="0 0 200 100"><rect x="0" y="0" width="120" height="40"/></svg>'
    const chart = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: sidOf(doc.access, 'h1'), position: 'after', html: svg }],
      }),
    )
    expect(chart.isError, chart.output).toBeFalsy()
    expect(doc.text).toContain(svg)

    // a marker is ordinary markup here: it lands as written (an inert empty template), unchecked
    const before = doc.text
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'before',
            html: marker(WRONG_VALUE),
          },
        ],
      }),
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(doc.text).not.toBe(before)
    expect(doc.text).toContain(marker(WRONG_VALUE))
    expect(doc.text).not.toContain('<figure')
  })
})

describe('text the AI wrote in this conversation is not evidence', () => {
  const START = DOC.replace('<p>Closing note.</p>', '<p>Visitors in 2023 were 450 people.</p>')
  const kpi = (label: string, value: number, unit: string, period: string, evidence: string) =>
    marker({
      kind: 'kpi',
      title: label,
      sample: false,
      rows: [row({ label, value, unit, period, evidence })],
    })
  const insert = (access: HtmlDocAccess, html: string) =>
    call('apply_ops', {
      ops: [{ op: 'insert_html', sid: sidOf(access, 'h1'), position: 'after', html }],
    })

  it('refuses a value only a sentence the AI added states, and takes the text that was there', async () => {
    const doc = fakeAccess(START, {
      getInfographicSources: () => [],
      getConversationStart: () => START,
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const wrote = await core.executeTool(
      insert(doc.access, '<p>Revenue in 2024 was 999 units.</p>'),
    )
    expect(wrote.isError, wrote.output).toBeFalsy()
    const before = doc.text
    const r = await core.executeTool(
      insert(doc.access, kpi('Revenue', 999, 'units', '2024', 'Revenue in 2024 was 999 units')),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('not found in any material')
    expect(doc.text).toBe(before)

    const ok = await core.executeTool(
      insert(
        doc.access,
        kpi('Visitors', 450, 'people', '2023', 'Visitors in 2023 were 450 people'),
      ),
    )
    expect(ok.isError, ok.output).toBeFalsy()
    expect(doc.text).toContain('<figure')
  })

  it('refuses a value the AI changed in the page, and counts it in a later conversation', async () => {
    const doc = fakeAccess(START, {
      getInfographicSources: () => [],
      getConversationStart: () => START,
    })
    let core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const changed = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'str_replace', old: 'were 450 people', new: 'were 460 people' }],
      }),
    )
    expect(changed.isError, changed.output).toBeFalsy()
    const marker460 = kpi('Visitors', 460, 'people', '2023', 'Visitors in 2023 were 460 people')
    const refused = await core.executeTool(insert(doc.access, marker460))
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('not found in any material')

    // a new conversation starts from the page as it is now
    const now = doc.text
    const later = fakeAccess(now, {
      getInfographicSources: () => [],
      getConversationStart: () => now,
    })
    core = createHtmlSkillCore(later.access, ON)
    core.buildContext()
    const ok = await core.executeTool(insert(later.access, marker460))
    expect(ok.isError, ok.output).toBeFalsy()
  })

  it('reads the page as it is when no conversation start is known', () => {
    const page = '<html><body><p>Kept 1 a.</p><p>New 2 b.</p></body></html>'
    const proj = buildProjection(page, buildParseMap(page, 1))
    expect(documentSourceText(proj)).toBe('Kept 1 a. New 2 b.')
    const since = documentSourceText(proj, '<html><body><p>Kept 1 a.</p></body></html>')
    expect(since).toContain('Kept 1 a.')
    expect(since).not.toContain('New 2 b.')
  })
})

describe('the brief that binds write_page', () => {
  const brief = {
    core_hook: 'Sales grew',
    style: { tone: 'calm' },
    sections: [{ title: 'Sales', brief: 'Infographic: bar — sales by year from the user' }],
  }
  const plain = page('<p>No chart.</p>')

  it('binds only the run that confirmed it', async () => {
    const doc = fakeAccess('', {
      modelWritesPage: () => true,
      confirmBrief: async (b) => ({ kind: 'confirmed', brief: b }),
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    expect((await core.executeTool(call('plan_page', { mode: 'new', brief }))).isError).toBeFalsy()
    // the next run starts: the brief of the last one does not count any more
    core.buildContext()
    const r = await core.executeTool(call('write_page', { html: plain }))
    expect(r.isError, r.output).toBeFalsy()
  })

  it.each([
    ['dismissed', { kind: 'cancelled' }],
    ['sent back for a redo', { kind: 'redo', note: 'shorter' }],
  ] as const)('is gone once a new brief is %s', async (_name, decision) => {
    let next: 'confirm' | 'other' = 'confirm'
    const doc = fakeAccess('', {
      modelWritesPage: () => true,
      confirmBrief: async (b) =>
        next === 'confirm' ? { kind: 'confirmed', brief: b } : (decision as never),
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    await core.executeTool(call('plan_page', { mode: 'new', brief }))
    next = 'other'
    const again = await core.executeTool(call('plan_page', { mode: 'new', brief }))
    expect(again.output).not.toContain('Brief confirmed')
    const r = await core.executeTool(call('write_page', { html: plain }))
    expect(r.isError, r.output).toBeFalsy()
  })
})

describe('diagrams a write_document plan names', () => {
  it('refuses a written page that leaves out a diagram the plan names, and lands it with the diagram', async () => {
    let html = page('<p>No chart.</p>')
    const doc = fakeAccess(DOC, { writePage: async () => ({ ok: true, html }) })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const plan = 'A sales memo.\nInfographic: bar — sales by year from the user'
    const missing = await core.executeTool(call('write_document', { plan }))
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('The plan names 1 diagram(s), but the page holds 0')
    expect(missing.output).toContain('ask the user for it with ask_questions first')
    expect(doc.text).toBe(DOC)
    html = page(marker(SALES))
    const ok = await core.executeTool(call('write_document', { plan }))
    expect(ok.isError, ok.output).toBeFalsy()
    expect(doc.text).toContain('<figure')
  })

  it('does not count a diagram line past the part of the plan the writer sees', async () => {
    const doc = fakeAccess(DOC, {
      writePage: async () => ({ ok: true, html: page(marker(SALES)) }),
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const head = 'A sales memo.\nInfographic: bar — sales by year from the user\n'
    const plan = `${head}${'x'.repeat(PLAN_MAX_CHARS - head.length)}\nInfographic: steps — release`
    const r = await core.executeTool(call('write_document', { plan }))
    expect(r.isError, r.output).toBeFalsy()
    expect(doc.text).toContain('<figure')
  })
})

describe('a marker inside a sentence', () => {
  const refusedWith = async (
    doc: ReturnType<typeof fakeAccess>,
    ops: Record<string, unknown>[],
  ) => {
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const before = doc.text
    const r = await core.executeTool(call('apply_ops', { ops }))
    expect(r.isError).toBe(true)
    expect(r.output).toContain('inside a paragraph, heading or other text-level element')
    expect(doc.text).toBe(before)
  }

  it('is refused in a paragraph, a heading or a span of the new HTML', async () => {
    for (const html of [
      `<p>Intro ${marker(STEPS)} more.</p>`,
      `<h2>Steps ${marker(STEPS)}</h2>`,
      `<div><span>${marker(STEPS)}</span></div>`,
    ]) {
      const doc = fakeAccess(DOC)
      await refusedWith(doc, [
        { op: 'insert_html', sid: sidOf(doc.access, 'h1'), position: 'after', html },
      ])
    }
  })

  it('is refused where an op puts it into an existing paragraph or heading', async () => {
    let doc = fakeAccess(DOC)
    await refusedWith(doc, [
      { op: 'str_replace', old: 'Closing note.', new: `Closing ${marker(STEPS)} note.` },
    ])
    doc = fakeAccess(DOC)
    await refusedWith(doc, [
      { op: 'set_inner_html', sid: sidOf(doc.access, 'h1'), html: `Quarterly ${marker(STEPS)}` },
    ])
  })

  it('is refused in a written page', async () => {
    const doc = fakeAccess('', { modelWritesPage: () => true })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(`<h2>Steps ${marker(STEPS)}</h2>`) }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('inside a paragraph, heading or other text-level element')
    expect(doc.writes).toEqual([])
  })

  it('stands between blocks, in a list item, a table cell or a section', async () => {
    for (const html of [
      `<section>${marker(STEPS)}</section>`,
      `<ul><li>${marker(STEPS)}</li></ul>`,
      `<table><tr><td>${marker(STEPS)}</td></tr></table>`,
    ]) {
      const doc = fakeAccess(DOC)
      const core = createHtmlSkillCore(doc.access, ON)
      core.buildContext()
      const r = await core.executeTool(
        call('apply_ops', {
          ops: [{ op: 'insert_html', sid: sidOf(doc.access, 'h1'), position: 'after', html }],
        }),
      )
      expect(r.isError, `${html}: ${r.output}`).toBeFalsy()
      expect(doc.text).toContain('<figure')
    }
  })
})

describe('a search result in the source line', () => {
  it('names the result by its title and address as text, never as a link', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(STEPS),
          },
        ],
      }),
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(sourceLines(doc.text)).toEqual(['Source: Release guide (https://example.org/release)'])
    const figure = doc.text.slice(doc.text.indexOf('<figure'), doc.text.indexOf('</figure>'))
    expect(figure).not.toMatch(/\b(href|src|xlink:href)\s*=|url\(|@import/i)
  })
})

describe('the document as it was when the conversation started', () => {
  const NOT_FOUND = 'not found in any material'
  const START_ONLY = 'only text that was already there when this conversation started'
  const after = (access: HtmlDocAccess, tag: string, html: string, nth = 0) =>
    call('apply_ops', {
      ops: [{ op: 'insert_html', sid: sidOf(access, tag, nth), position: 'after', html }],
    })

  /** a page that holds an example diagram the person allowed in an earlier conversation */
  async function pageWithSample(): Promise<string> {
    const first = fakeAccess(DOC, {
      getInfographicSources: () => [],
      confirmSampleInfographics: async () => true,
    })
    const core = createHtmlSkillCore(first.access, ON)
    core.buildContext()
    const drawn = await core.executeTool(after(first.access, 'h1', marker(SAMPLE)))
    expect(drawn.isError, drawn.output).toBeFalsy()
    expect(first.text).toContain(infographicPhrases('en').sample)
    return first.text
  }

  function startedOn(start: string, extra: Partial<HtmlDocAccess> = {}) {
    const confirm = vi.fn(async () => true)
    const doc = fakeAccess(start, {
      getInfographicSources: () => [],
      getConversationStart: () => start,
      confirmSampleInfographics: confirm,
      ...extra,
    })
    const core = createHtmlSkillCore(doc.access, ON)
    core.buildContext()
    return { doc, core, confirm }
  }

  async function expectRefused(
    doc: ReturnType<typeof fakeAccess>,
    core: ReturnType<typeof createHtmlSkillCore>,
    request: InfographicRequest,
  ) {
    const before = doc.text
    const r = await core.executeTool(after(doc.access, 'h1', marker(request)))
    expect(r.isError, r.output).toBe(true)
    expect(r.output).toContain(NOT_FOUND)
    expect(r.output).toContain(START_ONLY)
    expect(doc.text).toBe(before)
  }

  it('P1a: values copied out of an example diagram into the page back nothing', async () => {
    const start = await pageWithSample()
    const { doc, core, confirm } = startedOn(start)
    const copied = await core.executeTool(
      after(doc.access, 'h1', '<ul><li>North: 10 units</li><li>South: 20 units</li></ul>'),
    )
    expect(copied.isError, copied.output).toBeFalsy()
    await expectRefused(doc, core, REGIONS_DONUT)
    await expectRefused(doc, core, {
      ...REGIONS_DONUT,
      rows: REGIONS_DONUT.rows.map((r) => ({ ...r, evidence: `${r.label} ${r.value} units` })),
    })
    expect(confirm).not.toHaveBeenCalled()
    expect(doc.text).not.toContain('Share by region')
  })

  it('P1b: an example diagram whose notice the AI took out still backs nothing', async () => {
    const start = await pageWithSample()
    const { doc, core, confirm } = startedOn(start)
    const cleared = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'str_replace',
            old: infographicPhrases('en').sample,
            new: 'Regional sales',
            replace_all: true,
          },
        ],
      }),
    )
    // the notice sits inside the diagram, which changes only as a whole
    expect(cleared.isError, cleared.output).toBe(true)
    expect(doc.text).toContain(infographicPhrases('en').sample)
    await expectRefused(doc, core, REGIONS_DONUT)
    expect(confirm).not.toHaveBeenCalled()
  })

  const TABLE = DOC.replace(
    '<p>Closing note.</p>',
    '<table><tr><td>North</td><td>10 units</td></tr><tr><td>South</td><td>20 units</td></tr><tr><td>East</td><td>30 units</td></tr></table>',
  )
  const bar = (a: [string, number], b: [string, number]): InfographicRequest => ({
    kind: 'bar',
    title: 'Units by region',
    sample: false,
    rows: [a, b].map(([label, value]) =>
      row({ label, value, unit: 'units', evidence: `${label} ${value} units` }),
    ),
  })

  it('P3a: a cell the AI rewrote in this conversation does not pair with its row', async () => {
    const { doc, core } = startedOn(TABLE)
    const changed = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'str_replace', old: '<td>10 units</td>', new: '<td>20 units</td>' }],
      }),
    )
    expect(changed.isError, changed.output).toBeFalsy()
    await expectRefused(doc, core, bar(['North', 20], ['East', 30]))
    // the rows the AI left alone still back a diagram
    const ok = await core.executeTool(
      after(doc.access, 'h1', marker(bar(['South', 20], ['East', 30]))),
    )
    expect(ok.isError, ok.output).toBeFalsy()
    expect(doc.text).toContain('<figure')
  })

  it('cells the AI deleted do not join their neighbours, and moved cells do not pair anew', async () => {
    const deleted = startedOn(TABLE)
    const cut = await deleted.core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'str_replace', old: '<td>10 units</td></tr><tr><td>South</td>', new: '' }],
      }),
    )
    expect(cut.isError, cut.output).toBeFalsy()
    expect(deleted.doc.text).toContain('<td>North</td><td>20 units</td>')
    await expectRefused(deleted.doc, deleted.core, bar(['North', 20], ['East', 30]))

    const moved = startedOn(TABLE)
    const swap = await moved.core.executeTool(
      call('apply_ops', {
        ops: [
          { op: 'str_replace', old: '<td>North</td><td>10 units</td>', new: '<td>North</td>' },
          { op: 'str_replace', old: '<td>East</td>', new: '<td>East</td><td>10 units</td>' },
        ],
      }),
    )
    expect(swap.isError, swap.output).toBeFalsy()
    await expectRefused(moved.doc, moved.core, bar(['South', 20], ['East', 10]))
  })

  it('a quote that copies the break placeholder does not reach across a break or a withheld span', async () => {
    const wall = String.fromCharCode(0xfffc)
    const quoted = (evidence: string): InfographicRequest => ({
      kind: 'bar',
      title: 'Units by region',
      sample: false,
      rows: [
        row({ label: 'North', value: 20, unit: 'units', evidence }),
        row({ label: 'East', value: 30, unit: 'units', evidence: 'East 30 units' }),
      ],
    })
    const deleted = startedOn(TABLE)
    const cut = await deleted.core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'str_replace', old: '<td>10 units</td></tr><tr><td>South</td>', new: '' }],
      }),
    )
    expect(cut.isError, cut.output).toBeFalsy()
    for (const evidence of [`North ${wall} 20 units`, `North ${wall} ${wall} 20 units`])
      await expectRefused(deleted.doc, deleted.core, quoted(evidence))

    const start = DOC.replace(
      '<p>Closing note.</p>',
      '<p>North <span data-gx-redact="v">99</span> 20 units.</p><p>East 30 units.</p>',
    )
    const withheld = startedOn(start)
    for (const evidence of [`North ${wall} 20 units`, `North ${wall} ${wall} 20 units`])
      await expectRefused(withheld.doc, withheld.core, quoted(evidence))
  })

  it('a withheld value of the starting page backs nothing', async () => {
    const start = DOC.replace(
      '<p>Closing note.</p>',
      '<p>North 40 units.</p><p data-gx-redact="sales">West 90 units.</p>',
    )
    const { doc, core } = startedOn(start)
    await expectRefused(doc, core, bar(['North', 40], ['West', 90]))
  })

  it('a reopened diagram drawn again keeps its source line, with one source or two', async () => {
    const two = [
      '1. North report',
      '   https://example.org/north',
      '   North 10 units.',
      '2. South report',
      '   https://example.org/south',
      '   South 20 units.',
    ].join('\n')
    for (const output of [MARKET_SEARCH, two]) {
      const first = fakeAccess(DOC, {
        getInfographicSources: () =>
          conversationInfographicSources([], searched('m3', output), 'en'),
      })
      const firstCore = createHtmlSkillCore(first.access, ON)
      firstCore.buildContext()
      const drawn = await firstCore.executeTool(after(first.access, 'h1', marker(REGIONS_BAR)))
      expect(drawn.isError, drawn.output).toBeFalsy()
      const original = sourceLines(first.text)
      expect(original).toHaveLength(1)

      const { doc, core } = startedOn(first.text)
      const r = await core.executeTool(
        call('apply_ops', {
          ops: [
            {
              op: 'replace_element',
              sid: figureSids(doc.access)[0]!,
              html: marker(REGIONS_DONUT),
            },
          ],
        }),
      )
      expect(r.isError, r.output).toBeFalsy()
      expect(sourceLines(doc.text)).toEqual(original)
    }
  })

  it('an edit inside a diagram figure is refused; only the whole figure can be replaced', async () => {
    const first = fakeAccess(DOC, {
      getInfographicSources: () =>
        conversationInfographicSources([], searched('m4', MARKET_SEARCH), 'en'),
    })
    const firstCore = createHtmlSkillCore(first.access, ON)
    firstCore.buildContext()
    await firstCore.executeTool(after(first.access, 'h1', marker(REGIONS_BAR)))
    const { doc, core } = startedOn(first.text)
    const drawn = doc.text
    const item = /<li[^>]*>North: 10 units<\/li>/.exec(drawn)![0]
    for (const op of [
      { op: 'str_replace', old: item, new: item.replace('10 units', '15 units') },
      { op: 'str_replace', old: 'viewBox="0 0 640', new: 'viewBox="0 0 200' },
      { op: 'set_style', sid: figureSids(doc.access)[0]!, styles: { display: 'none' } },
    ]) {
      const r = await core.executeTool(call('apply_ops', { ops: [op] }))
      expect(r.isError, r.output).toBe(true)
      expect(r.output).toContain('inside of a diagram figure')
      expect(doc.text).toBe(drawn)
    }
    // text next to the figure is an ordinary edit
    const near = await core.executeTool(after(doc.access, 'h1', '<p>Note.</p>'))
    expect(near.isError, near.output).toBeFalsy()
    // the whole figure still gives way to a new marker
    const replaced = await core.executeTool(
      call('apply_ops', {
        ops: [
          { op: 'replace_element', sid: figureSids(doc.access)[0]!, html: marker(REGIONS_DONUT) },
        ],
      }),
    )
    expect(replaced.isError, replaced.output).toBeFalsy()
  })
})

describe('aligning the starting page with the page now', () => {
  /** length of a longest common subsequence, the plain way */
  function lcs(a: number[], b: number[]): number {
    const row = new Array<number>(b.length + 1).fill(0)
    for (const x of a) {
      let diagonal = 0
      for (let j = 1; j <= b.length; j++) {
        const above = row[j]!
        row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(row[j]!, row[j - 1]!)
        diagonal = above
      }
    }
    return row[b.length]!
  }

  it('matches a longest common subsequence in order', () => {
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 300; round++) {
      const a = Array.from({ length: next(30) }, () => next(5))
      const b = Array.from({ length: next(30) }, () => next(5))
      const match = alignSequences(a, b)!
      expect(match).not.toBeNull()
      let last = -1
      let count = 0
      match.forEach((j, i) => {
        if (j < 0) return
        expect(j).toBeGreaterThan(last)
        expect(b[j]).toBe(a[i])
        last = j
        count++
      })
      expect(count).toBe(lcs(a, b))
    }
  })

  it('gives up past its limits, and then the page backs nothing', () => {
    const a = Array.from({ length: 50 }, (_, i) => i)
    const b = Array.from({ length: 50 }, (_, i) => i + 100)
    expect(alignSequences(a, b, { edits: 20, steps: 1e9 })).toBeNull()
    expect(alignSequences(a, b, { edits: 1000, steps: 10 })).toBeNull()
    expect(alignSequences(a, a, { edits: 0, steps: 0 })).toEqual(Int32Array.from(a))
  })
})
