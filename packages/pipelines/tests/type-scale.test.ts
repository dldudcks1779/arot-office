import { describe, expect, it } from 'vitest'
import type { RenderSlide, ShapeRenderNode } from '@genoffice/pptx-render'
import { auditTypeScale, TYPE_MIN_BODY_PT, TYPE_MIN_TEXT_PT } from '../src/slides/layout-audit'
import {
  listSlideTemplates,
  PRESENTATION_MIN_BODY_PT,
  PRESENTATION_MIN_TEXT_PT,
  PRESENTATION_TYPE_NOTE,
  PRESENTATION_TYPE_NOTE_HEAD,
  presentationSizePt,
  presentationStyleSheet,
} from '../src/slides/templates'

describe('presentationSizePt', () => {
  it('lifts body sizes to 20pt and up and keeps the order of sizes', () => {
    expect(presentationSizePt(10)).toBe(20)
    expect(presentationSizePt(13)).toBe(23)
    expect(presentationSizePt(15)).toBe(25)
    let prev = 0
    for (let pt = 6; pt <= 120; pt += 0.5) {
      const next = presentationSizePt(pt)
      expect(next).toBeGreaterThanOrEqual(prev)
      expect(next).toBeGreaterThanOrEqual(pt)
      prev = next
    }
  })

  it('leaves line widths, and sizes of 80pt and up, as they are', () => {
    expect(presentationSizePt(0.5)).toBe(0.5)
    expect(presentationSizePt(2.25)).toBe(2.25)
    expect(presentationSizePt(80)).toBe(80)
    expect(presentationSizePt(300)).toBe(300)
  })

  it('puts small text in the label range and body text at the body minimum or above', () => {
    expect(presentationSizePt(7.5, 'small')).toBe(PRESENTATION_MIN_TEXT_PT)
    expect(presentationSizePt(12, 'small')).toBe(16)
    expect(presentationSizePt(16, 'small')).toBe(18)
    expect(presentationSizePt(8.5, 'body')).toBe(PRESENTATION_MIN_BODY_PT)
    expect(presentationSizePt(13, 'body')).toBe(23)
  })
})

describe('presentationStyleSheet', () => {
  const sheet =
    'Fonts: Big titles 40-48pt; subtitles 18-24pt; body 10-11pt; labels 7.5pt; hero numbers 120-250pt.\n' +
    '- Kicker: 12pt Pretendard capitals over a 0.5pt rule; a soft shadow (18pt, 5pt down).\n' +
    '- Notes Source Serif 4 10.5pt; card copy 9pt.'

  it('lifts font sizes by role and keeps line widths and effect lengths', () => {
    const out = presentationStyleSheet(sheet)
    expect(out).toContain('Big titles 50-56pt')
    expect(out).toContain('subtitles 28-35pt')
    expect(out).toContain('body 20-21pt')
    expect(out).toContain('labels 14pt')
    expect(out).toContain('hero numbers 120-250pt')
    expect(out).toContain('Kicker: 16pt Pretendard')
    expect(out).toContain('0.5pt rule')
    expect(out).toContain('shadow (18pt, 5pt down)')
    // "Notes" is small text, the font name "Source Serif" is not a source line
    expect(out).toContain('Notes Source Serif 4 14pt')
    expect(out).toContain('card copy 20pt')
    expect(out.endsWith(`\n${PRESENTATION_TYPE_NOTE}`)).toBe(true)
  })

  it('does not lift a sheet twice', () => {
    const once = presentationStyleSheet(sheet)
    expect(presentationStyleSheet(once)).toBe(once)
    expect(once.split(PRESENTATION_TYPE_NOTE_HEAD)).toHaveLength(2)
  })

  it('leaves every built-in template with body text of 20pt or more and nothing below 14pt', () => {
    for (const t of listSlideTemplates()) {
      const out = presentationStyleSheet(t.styleSheet)
      // colors and everything but the sizes stay
      expect(out.replace(/\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?/g, '#')).toContain(
        t.styleSheet.trimEnd().replace(/\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?/g, '#'),
      )
      for (const m of out.matchAll(/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?\s*pt\b/g)) {
        const pt = Number(m[1])
        if (pt >= 6) expect(pt, `${t.id}: ${m[0]}`).toBeGreaterThanOrEqual(PRESENTATION_MIN_TEXT_PT)
      }
      for (const m of out.matchAll(
        /\bbody[^;.,(\n]{0,30}?(\d+(?:\.\d+)?)(?:\s*(?:-|–)\s*\d+(?:\.\d+)?)?pt/gi,
      ))
        if (Number(m[1]) >= 6)
          expect(Number(m[1]), `${t.id}: ${m[0]}`).toBeGreaterThanOrEqual(PRESENTATION_MIN_BODY_PT)
    }
  })
})

function textNode(id: string, runs: { text: string; pt: number }[], y = 100): ShapeRenderNode {
  return {
    id,
    type: 'text',
    box: {
      x: 80,
      y,
      w: 1000,
      h: 200,
      rotationDeg: 0,
      flipH: false,
      flipV: false,
      centerX: 580,
      centerY: y + 100,
    },
    sourceId: id,
    fill: { kind: 'none' },
    text: {
      lines: runs.map((r, i) => ({
        runs: [
          {
            text: r.text,
            x: 0,
            baselineY: 20,
            fontFamily: 'Pretendard',
            fontSizePx: (r.pt * 96) / 72,
            color: '#111111',
            bold: false,
            italic: false,
            underline: false,
            widthPx: 400,
          },
        ],
        top: i * 40,
        height: 40,
      })),
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 'top',
      fontScale: 1,
      contentHeight: runs.length * 40,
      wrap: true,
    },
  }
}

function slide(nodes: RenderSlide['nodes']): RenderSlide {
  return {
    widthPx: 1280,
    heightPx: 720,
    scale: 1,
    background: { kind: 'solid', color: '#FFFFFF' },
    nodes,
  }
}

const BODY = 'Regional sales grew in every quarter of the year'

describe('auditTypeScale', () => {
  it('passes a page set on the presentation scale', () => {
    const page = slide([
      textNode('t', [{ text: 'Quarterly results', pt: 48 }], 40),
      textNode('b', [
        { text: BODY, pt: 24 },
        { text: BODY, pt: 22 },
      ]),
      textNode('s', [{ text: 'Source: annual report', pt: 14 }], 640),
    ])
    expect(auditTypeScale(page)).toEqual([])
  })

  it('reports runs below the smallest size', () => {
    const page = slide([
      textNode('b', [{ text: BODY, pt: 24 }]),
      textNode('s', [{ text: 'Source: annual report', pt: 10 }], 640),
    ])
    const issues = auditTypeScale(page)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain(`below ${TYPE_MIN_TEXT_PT}pt (smallest 10pt)`)
  })

  it('reports body text below the body minimum', () => {
    const page = slide([
      textNode('t', [{ text: 'Quarterly results', pt: 44 }], 40),
      textNode('b', [
        { text: BODY, pt: 16 },
        { text: BODY, pt: 16 },
      ]),
    ])
    const issues = auditTypeScale(page)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain(`Body text is 16pt`)
    expect(issues[0]).toContain(`${TYPE_MIN_BODY_PT}pt or more`)
  })

  it('does not call a page of a few words small body text', () => {
    const page = slide([textNode('l', [{ text: 'Q3', pt: 16 }])])
    expect(auditTypeScale(page)).toEqual([])
  })

  it('agrees with the template scale', () => {
    expect(TYPE_MIN_TEXT_PT).toBe(PRESENTATION_MIN_TEXT_PT)
    expect(TYPE_MIN_BODY_PT).toBe(PRESENTATION_MIN_BODY_PT)
  })
})
