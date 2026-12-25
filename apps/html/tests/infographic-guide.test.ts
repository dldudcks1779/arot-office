import { describe, expect, it } from 'vitest'
import type { AgentStreamCallbacks, AgentTransport } from '@genoffice/agent-core'
import {
  INFOGRAPHIC_GUIDE,
  parseInfographicRequest,
  type InfographicRequest,
} from '@genoffice/pipelines/infographics'
import {
  BRIEF_FORMAT,
  BRIEF_TASKS,
  buildBriefWriterRequest,
  parseBriefJson,
  streamBrief,
} from '../src/renderer/ai/brief-writer'
import { createDocumentSkill } from '../src/renderer/ai/html-skill'
import {
  escapeInfographicAttribute,
  INFOGRAPHIC_MARKER_ATTR,
  infographicMarker,
} from '../src/renderer/ai/infographic-guide'
import { buildPageWriterRequest, streamPage } from '../src/renderer/ai/page-writer'
import type { HtmlDocAccess } from '../src/renderer/ai/tools'
import type { Brief } from '../src/renderer/document/brief'
import { buildParseMap } from '../src/renderer/document/parse-map'

const DOC = '<!doctype html><html><head><title>T</title></head><body><h1>Hello</h1></body></html>'

const access: HtmlDocAccess = {
  getText: () => DOC,
  getVersion: () => 1,
  getMap: () => buildParseMap(DOC, 1, null),
  getLastManualVersion: () => 0,
  getFilePath: () => null,
  getSelectedSid: () => null,
  applyOps: () => ({ ok: true, ranges: [] }),
  replaceAll: () => undefined,
}

const chat = createDocumentSkill(access, undefined, { infographics: true }).systemPrompt

/** Scripted transport: replays one fixed reply as text deltas. */
function fixedReply(text: string): AgentTransport {
  return {
    stream: (_req, cb: AgentStreamCallbacks) => {
      queueMicrotask(() => {
        cb.onDelta(text.slice(0, 40))
        cb.onDelta(text.slice(40))
        cb.onStopReason?.('end_turn')
        cb.onDone()
      })
      return { cancel: () => undefined }
    },
  }
}

/** The request a marker carries, read the way a browser reads the attribute. */
function markersOf(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll(`template[${INFOGRAPHIC_MARKER_ATTR}]`)].map(
    (el) => el.getAttribute(INFOGRAPHIC_MARKER_ATTR) ?? '',
  )
}

const row = (fields: Partial<InfographicRequest['rows'][number]>) => ({
  label: '',
  text: '',
  value: null,
  unit: '',
  period: '',
  evidence: '',
  ...fields,
})

/** Three new documents, each with the diagram its data calls for. */
const NEW_DOCS: { name: string; instruction: string; request: InfographicRequest }[] = [
  {
    name: 'presentation',
    instruction: 'Make a 5-slide deck on our onboarding process: sign up, verify, first project.',
    request: {
      kind: 'steps',
      title: 'Onboarding',
      sample: false,
      rows: [
        row({ label: 'Sign up', evidence: 'sign up, verify, first project' }),
        row({ label: 'Verify', evidence: 'sign up, verify, first project' }),
        row({ label: 'First project', evidence: 'sign up, verify, first project' }),
      ],
    },
  },
  {
    name: 'report',
    instruction: '분기 보고서를 만들어 줘. 1분기 매출 120억 원, 2분기 매출 150억 원이야.',
    request: {
      kind: 'bar',
      title: '분기별 매출 "실적" & <요약>',
      sample: false,
      rows: [
        row({ label: '1분기', value: 120, unit: '억 원', evidence: '1분기 매출 120억 원' }),
        row({ label: '2분기', value: 150, unit: '억 원', evidence: '2분기 매출 150억 원' }),
      ],
    },
  },
  {
    name: 'dashboard',
    instruction: 'A support dashboard: target 500 tickets, closed 420 tickets in May.',
    request: {
      kind: 'target',
      title: "Tickets closed in May (team's goal)",
      sample: false,
      rows: [
        row({
          label: 'Target',
          value: 500,
          unit: 'tickets',
          period: 'May',
          evidence: 'target 500 tickets',
        }),
        row({
          label: 'Closed',
          value: 420,
          unit: 'tickets',
          period: 'May',
          evidence: 'closed 420 tickets in May',
        }),
      ],
    },
  },
]

const brief = {
  core_hook: 'hook',
  style: { tone: 'bold', palette: {}, typography: {} },
  alternatives: [],
  sections: [{ title: 'Numbers', brief: 'Infographic: bar — revenue by quarter' }],
  meta: {},
} as unknown as Brief

describe('the same twelve-kind summary reaches every writer', () => {
  it.each(NEW_DOCS)('$name: chat, brief writer and page writers carry the guide', (doc) => {
    const briefReq = buildBriefWriterRequest(
      { mode: 'new' },
      [{ role: 'user', text: doc.instruction }],
      '',
    )
    const design = buildPageWriterRequest(
      { kind: 'design', brief, instruction: doc.instruction },
      '',
    )
    const content = buildPageWriterRequest(
      { kind: 'content', plan: 'p', instruction: doc.instruction },
      '',
    )
    for (const system of [chat, briefReq.system, design.system, content.system])
      expect(system).toContain(INFOGRAPHIC_GUIDE)
    // whoever writes HTML writes markers; the brief writer only proposes, in the section brief
    for (const system of [chat, design.system, content.system])
      expect(system).toContain(`<template ${INFOGRAPHIC_MARKER_ATTR}="`)
    expect(briefReq.system).toContain('Infographic: <kind>')
    expect(briefReq.user).toContain(doc.instruction)
  })

  it('the model-writes brief format carries the same summary and proposal line', () => {
    expect(BRIEF_FORMAT).toContain(INFOGRAPHIC_GUIDE)
    expect(BRIEF_FORMAT).toContain('Infographic: <kind>')
  })

  it('hands over the summary only, never the original examples', () => {
    for (const system of [chat, buildBriefWriterRequest({ mode: 'new' }, [], '').system]) {
      expect(system).not.toMatch(/awesome-ai-infographics|vocabulary\.md|SKILL\.md/)
    }
  })

  it('no sentence still tells the model to draw data charts as inline <svg>', () => {
    const design = buildPageWriterRequest({ kind: 'design', brief, instruction: 'x' }, '').system
    for (const system of [chat, design]) {
      expect(system).not.toMatch(/charts? as inline <svg>/i)
      // inline svg stays allowed for decoration, and says so
      expect(system).toMatch(/decorat[^.]*inline <svg>|inline <svg>[^.]*decorat/i)
    }
  })
})

describe('when a diagram applies', () => {
  it('new pages: proposed in the brief only where it helps, the user can drop it', () => {
    expect(BRIEF_FORMAT).toMatch(/comparison, change over time/)
    expect(BRIEF_FORMAT).toMatch(/title[^.]*prose-only sections get none/i)
    expect(BRIEF_FORMAT).toMatch(/exclusions win/i)
    expect(BRIEF_FORMAT).toMatch(/a kind the user named wins/i)
    // redesign, restyle and extract keep what is there and add nothing unasked
    expect(BRIEF_FORMAT).toMatch(/redesign, restyle and extract[^.]*keep the diagrams/i)
    expect(BRIEF_TASKS.new).toBeTruthy()
  })

  it('the page writers draw only the diagrams the brief or plan names', () => {
    const design = buildPageWriterRequest({ kind: 'design', brief, instruction: 'x' }, '').system
    const content = buildPageWriterRequest(
      { kind: 'content', plan: 'p', instruction: 'x' },
      '',
    ).system
    expect(design).toMatch(/only where the confirmed brief names one/i)
    expect(content).toMatch(/only where the plan names one \("Infographic: <kind>/i)
    for (const system of [design, content]) expect(system).toMatch(/add none of your own/i)
  })

  it('explicit request and exclusion', () => {
    expect(chat).toMatch(/turn this table into a chart/i)
    expect(chat).toMatch(/does not want diagrams[^.]*none/i)
  })

  it('typo fixes, tidying and full redesigns are not a request for one', () => {
    expect(chat).toMatch(/make it look nicer/i)
    expect(chat).toMatch(/full redesign/i)
    expect(chat).toMatch(/fixing typos/i)
    expect(chat).toMatch(/add none and change none/i)
  })

  it('an ambiguous place is asked about first', () => {
    expect(chat).toMatch(/cannot tell which[^.]*ask with ask_questions first/i)
  })

  it('adding keeps the original, replacing touches only the named element, existing figures survive', () => {
    expect(chat).toMatch(/insert_html[^.]*the source stays/i)
    expect(chat).toMatch(/replace_element[^.]*only that element/i)
    expect(chat).toMatch(/several diagrams/i)
    expect(chat).toMatch(/ordinary edits keep their labels, values, units/i)
  })
})

describe('data rules', () => {
  it('a missing number is asked for alone and nothing is drawn meanwhile', () => {
    expect(chat).toMatch(/ask with ask_questions for the missing items only/i)
    expect(chat).toMatch(/80 cases against the target/)
    expect(chat).toMatch(/requested kind does not fit[^.]*agree/i)
    expect(chat).toMatch(/redaction placeholders[^.]*not evidence/i)
  })

  it('example data only on an explicit request, otherwise refused', () => {
    expect(chat).toMatch(/explicitly asks for example/i)
    expect(chat).toMatch(/otherwise do not make up values: ask for the data/i)
    expect(INFOGRAPHIC_GUIDE).toMatch(/set "sample" to true, leave every "evidence" empty/)
  })

  it('the brief keeps the passages a diagram draws on word for word', () => {
    expect(BRIEF_FORMAT).toMatch(/word for word/)
    const design = buildPageWriterRequest({ kind: 'design', brief, instruction: 'x' }, '').system
    expect(design).toMatch(/evidence[^.]*word for word from the reference material/i)
  })
})

describe('the marker', () => {
  it('escapes every character that could end or confuse an attribute', () => {
    expect(escapeInfographicAttribute(`a&b"c<d>e'f`)).toBe('a&amp;b&quot;c&lt;d&gt;e&#39;f')
    expect(escapeInfographicAttribute('&quot;')).toBe('&amp;quot;')
  })

  it('is one empty template element', () => {
    const marker = infographicMarker(NEW_DOCS[0]!.request)
    expect(marker).toMatch(/^<template data-ieum-viz="[^"]*"><\/template>$/)
  })

  it.each(NEW_DOCS)('$name: serialize → read the attribute → parse round-trips', (doc) => {
    const markers = markersOf(`<section><h2>x</h2>${infographicMarker(doc.request)}</section>`)
    expect(markers).toHaveLength(1)
    const parsed = parseInfographicRequest(markers[0]!)
    expect(parsed).toEqual({ ok: true, request: doc.request })
  })

  it('keeps quotes, ampersands, angle brackets, entity-like text and Korean intact', () => {
    const request: InfographicRequest = {
      kind: 'compare',
      title: `"A" & <B> vs '&quot;' 한국어`,
      sample: false,
      rows: [
        row({ label: 'A & Co', text: '가격: <낮음> "싸다"' }),
        row({ label: 'B </template>', text: '가격: 높음 &amp; 비쌈' }),
      ],
    }
    const [attr] = markersOf(`<div>${infographicMarker(request)}<p>after</p></div>`)
    const parsed = parseInfographicRequest(attr!)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.request.title).toBe(request.title)
    if (parsed.ok) expect(parsed.request.rows[1]!.label).toBe('B </template>')
  })
})

describe('fixed replies through the writers', () => {
  it.each(NEW_DOCS)('$name: a page reply with a marker yields the request', async (doc) => {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>:root{}</style></head><body><section data-section="data"><h2>${doc.name}</h2>${infographicMarker(doc.request)}</section></body></html>`
    const { system, user } = buildPageWriterRequest(
      { kind: 'design', brief, instruction: doc.instruction },
      '',
    )
    const outcome = await streamPage({ transport: fixedReply(page), system, user })
    expect(outcome.status).toBe('complete')
    if (outcome.status !== 'complete') return
    const markers = markersOf(outcome.html)
    expect(markers.map((m) => parseInfographicRequest(m))).toEqual([
      { ok: true, request: doc.request },
    ])
  })

  it('a brief reply shows the proposal in the section the user confirms', async () => {
    const reply = JSON.stringify({
      core_hook: 'h',
      style: {},
      alternatives: [],
      sections: [
        { title: 'Cover', type: 'hero', brief: 'Title only' },
        { title: 'Revenue', type: 'data', brief: 'Infographic: bar — revenue by quarter' },
      ],
      meta: {},
      context: '1분기 매출 120억 원',
    })
    const result = await streamBrief({ transport: fixedReply(reply), system: 's', user: 'u' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const sections = (parseBriefJson(JSON.stringify(result.raw))?.sections ?? []) as {
      brief: string
    }[]
    expect(sections.map((s) => /^Infographic: (\w+)/.exec(s.brief)?.[1] ?? null)).toEqual([
      null,
      'bar',
    ])
  })
})
