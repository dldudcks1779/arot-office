// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildParseMap } from '../src/renderer/document/parse-map'
import { HTML_PRINT_CURSOR_MARKER_PREFIX, buildHtmlCursorProbe } from '../src/renderer/print-cursor'
import { findPdfDestinationPage } from '../src/main/pdf-dest'

function pdfWithObjects(objects: string[]): Uint8Array {
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(body)
}

describe('buildHtmlCursorProbe', () => {
  it('injects an id and hidden fragment anchor on the selected element without mutating the source', () => {
    const html =
      '<!doctype html><html><head><title>T</title></head><body><h1>One</h1><p>Two</p></body></html>'
    const map = buildParseMap(html, 1)
    const p = map.elements.find((e) => e.tag === 'p')!
    const probe = buildHtmlCursorProbe(html, map, p.sid, null)

    expect(probe).not.toBeNull()
    expect(probe!.cursorMarkerId).toBe(HTML_PRINT_CURSOR_MARKER_PREFIX)
    expect(probe!.cursorHtml).toContain(`<p id="${HTML_PRINT_CURSOR_MARKER_PREFIX}">Two</p>`)
    expect(probe!.cursorHtml).toContain(
      `<a href="#${HTML_PRINT_CURSOR_MARKER_PREFIX}" style="display:none" aria-hidden="true"></a></body>`,
    )
    expect(html).not.toContain(HTML_PRINT_CURSOR_MARKER_PREFIX)
  })

  it('uses cursorPos when selectedSid is null and reuses a safe existing id', () => {
    const html = '<html><body><section id="chap-3"><p>Body text</p></section></body></html>'
    const map = buildParseMap(html, 1)
    const probe = buildHtmlCursorProbe(html, map, null, html.indexOf('chap-3'))
    expect(probe).not.toBeNull()
    expect(probe!.cursorMarkerId).toBe('chap-3')
    expect(probe!.cursorHtml).toContain('<section id="chap-3">')
    expect(probe!.cursorHtml).toContain('href="#chap-3"')
  })

  it('avoids marker id collisions and handles self-closing tags', () => {
    const html = `<html><body><div id="${HTML_PRINT_CURSOR_MARKER_PREFIX}">a</div><hr/></body></html>`
    const map = buildParseMap(html, 1)
    const hr = map.elements.find((e) => e.tag === 'hr')!
    const probe = buildHtmlCursorProbe(html, map, hr.sid, null)
    expect(probe).not.toBeNull()
    expect(probe!.cursorMarkerId).toBe(`${HTML_PRINT_CURSOR_MARKER_PREFIX}_1`)
    expect(probe!.cursorHtml).toContain(`<hr id="${HTML_PRINT_CURSOR_MARKER_PREFIX}_1"/>`)
  })

  it('returns null for head elements and structural wrappers', () => {
    const html = '<html><head><style>p{color:red}</style></head><body><p>Hi</p></body></html>'
    const map = buildParseMap(html, 1)
    const style = map.elements.find((e) => e.tag === 'style')!
    expect(buildHtmlCursorProbe(html, map, style.sid, null)).toBeNull()
    expect(buildHtmlCursorProbe(html, map, null, html.indexOf('color:red'))).toBeNull()
  })
})

describe('findPdfDestinationPage', () => {
  it('resolves Chromium-style indirect Catalog /Dests to a 1-based page number', () => {
    const pdf = pdfWithObjects([
      '<< /Type /Catalog /Pages 2 0 R /Dests 6 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      '<< /__genoffice_print_cursor__ [4 0 R /XYZ 0 700 0] >>',
    ])
    expect(findPdfDestinationPage(pdf, '__genoffice_print_cursor__')).toBe(2)
    expect(findPdfDestinationPage(pdf, 'missing')).toBeNull()
  })

  it('handles nested /Pages trees, /Names /Dests name trees, and stream objects', () => {
    const pdf = pdfWithObjects([
      '<< /Type /Catalog /Pages 2 0 R /Names 8 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 3 >>',
      '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 5 0 R] /Count 2 >>',
      '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 595 842] >>',
      '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 595 842] /Contents 7 0 R >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
      '<< /Length 20 >>\nstream\nfake endobj inside stream\nendstream',
      '<< /Dests 9 0 R >>',
      '<< /Names [(mark_p3) << /D [6 0 R /Fit] >>] >>',
    ])
    expect(findPdfDestinationPage(pdf, 'mark_p3')).toBe(3)
  })

  it('returns null for empty or malformed PDF bytes', () => {
    expect(findPdfDestinationPage(new Uint8Array(), 'mark')).toBeNull()
    expect(findPdfDestinationPage(new TextEncoder().encode('not a pdf'), 'mark')).toBeNull()
  })
})
