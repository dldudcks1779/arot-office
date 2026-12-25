import { describe, expect, it } from 'vitest'
import {
  canMoveStep,
  compileAttrEdit,
  compileDuplicate,
  compileMoveStep,
  compileMoveTo,
  compileStyleEdit,
  elementAncestors,
  elementBreadcrumbLabel,
  extractStartTagAttr,
  findInsertedEntry,
} from '../src/renderer/editors/html/htmlElementEdit'
import { mapDocument } from '../src/renderer/editors/html/htmlPreview'
import {
  STYLE_UNDO_COALESCE_MS,
  shouldCoalesceStyleUndo,
  type StyleUndoKey,
} from '../src/renderer/editors/html/htmlComputedStyle'
import { compileOps, type HtmlOp } from '../../html/src/renderer/document/ops'
import { moveTarget } from '../../html/src/renderer/document/move-target'
import { backgroundPickStyles } from '../../html/src/renderer/document/background-style'
import {
  flipImage,
  imageAlignStyles,
  parseImageTransform,
  rotateImage,
  transformStyles,
} from '../../html/src/renderer/document/image-style'
import { parseDeclarations } from '../../html/src/renderer/document/float-position'
import { parseDocText, serializeDocText } from '../../html/src/renderer/document/envelope'
import { applyPatches } from '../../html/src/renderer/document/patch'
import type { ParseMap } from '../../html/src/renderer/document/parse-map'
import {
  parseTextEnvelope,
  serializeTextEnvelope,
} from '../../../packages/mobile-bridge/src/html/text-envelope'

const SAMPLE_HTML = [
  '<!DOCTYPE html>',
  '<html lang="ko">',
  '<head><meta charset="UTF-8"><title>워크숍 &amp; 안내</title></head>',
  '<body>',
  '  <main id="content">',
  '    <section class="hero card" style="background-image: linear-gradient(90deg, #dbeafe, #e0f2fe)">',
  '      <h2 class="hero-title" data-gx-redact="제목">하반기 안내</h2>',
  '      <p>첫째 문단 &lt;중요&gt;</p>',
  '    </section>',
  '    <div class="box">',
  '      <img src="https://example.com/a.png" alt="배너" style=\'width: 200px\'>',
  '      <ul>',
  '        <li>항목 1</li>',
  '        <li>항목 2</li>',
  '      </ul>',
  '    </div>',
  '  </main>',
  '  <script>window.__keep = 1 < 2;</script>',
  '</body>',
  '</html>',
  '',
].join('\n')

function entry(map: ParseMap, tag: string, nth = 0) {
  const found = map.elements.filter((e) => e.tag === tag)[nth]
  expect(found, `<${tag}> #${nth}`).toBeDefined()
  return found!
}

describe('V6 HTML element operations (duplicate, move, style, attr)', () => {
  const map = mapDocument(SAMPLE_HTML, 0, null)

  it('duplicates an element immediately after itself and finds the new copy', () => {
    const p = entry(map, 'p')
    const res = compileDuplicate(SAMPLE_HTML, map, p.sid)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.compiled.errors).toEqual([])
    const next = applyPatches(SAMPLE_HTML, res.compiled.patches)
    const nextMap = mapDocument(next, 1, map)
    const copy = findInsertedEntry(next, nextMap, res.compiled.patches)
    expect(copy?.tag).toBe('p')
    expect(copy?.sid).not.toBe(p.sid)
    expect(copy!.startTag[0]).toBeGreaterThan(p.range[1])
    expect(next.slice(copy!.range[0], copy!.range[1])).toBe('<p>첫째 문단 &lt;중요&gt;</p>')
  })

  it('refuses structural elements (html, head, body) for duplicate, move, style and attr', () => {
    for (const tag of ['html', 'head', 'body'] as const) {
      const sid = entry(map, tag).sid
      expect(compileDuplicate(SAMPLE_HTML, map, sid)).toEqual({ ok: false, reason: 'structural' })
      expect(compileMoveStep(SAMPLE_HTML, map, sid, 1)).toEqual({
        ok: false,
        reason: 'structural',
      })
      expect(compileStyleEdit(SAMPLE_HTML, map, sid, { color: '#000' })).toEqual({
        ok: false,
        reason: 'structural',
      })
      expect(compileAttrEdit(SAMPLE_HTML, map, sid, 'alt', 'x')).toEqual({
        ok: false,
        reason: 'structural',
      })
      expect(canMoveStep(map, sid, -1)).toBe(false)
      expect(canMoveStep(map, sid, 1)).toBe(false)
    }
  })

  it('moves up/down using PC moveTarget rules and keeps list items inside their list', () => {
    const li1 = entry(map, 'li', 0)
    const li2 = entry(map, 'li', 1)
    // First li cannot move out of <ul>, second li can move up
    expect(canMoveStep(map, li1.sid, -1)).toBe(false)
    expect(canMoveStep(map, li1.sid, 1)).toBe(true)
    expect(canMoveStep(map, li2.sid, -1)).toBe(true)
    expect(canMoveStep(map, li2.sid, 1)).toBe(false)
    expect(compileMoveStep(SAMPLE_HTML, map, li1.sid, -1)).toEqual({
      ok: false,
      reason: 'boundary',
    })

    // Move li2 before li1 (up) and verify findInsertedEntry follows li2
    const up = compileMoveStep(SAMPLE_HTML, map, li2.sid, -1)
    expect(up.ok).toBe(true)
    if (!up.ok) return
    const afterUp = applyPatches(SAMPLE_HTML, up.compiled.patches)
    const afterUpMap = mapDocument(afterUp, 1, map)
    const moved = findInsertedEntry(afterUp, afterUpMap, up.compiled.patches)
    expect(moved?.tag).toBe('li')
    expect(afterUp.slice(moved!.inner[0], moved!.inner[1])).toBe('항목 2')

    // Move li1 after li2 (down) when deletion happens before insertion
    const down = compileMoveStep(SAMPLE_HTML, map, li1.sid, 1)
    expect(down.ok).toBe(true)
    if (!down.ok) return
    const afterDown = applyPatches(SAMPLE_HTML, down.compiled.patches)
    const afterDownMap = mapDocument(afterDown, 1, map)
    const movedDown = findInsertedEntry(afterDown, afterDownMap, down.compiled.patches)
    expect(movedDown?.tag).toBe('li')
    expect(afterDown.slice(movedDown!.inner[0], movedDown!.inner[1])).toBe('항목 1')
  })

  it('moves an element to a drop target and refuses moving into self or descendant', () => {
    const section = entry(map, 'section')
    const h2 = entry(map, 'h2')
    const box = entry(map, 'div')

    expect(compileMoveTo(SAMPLE_HTML, map, section.sid, 'after', h2.sid).ok).toBe(false)
    expect(compileMoveTo(SAMPLE_HTML, map, section.sid, 'before', section.sid).ok).toBe(false)

    const okMove = compileMoveTo(SAMPLE_HTML, map, section.sid, 'after', box.sid)
    expect(okMove.ok).toBe(true)
    if (!okMove.ok) return
    const next = applyPatches(SAMPLE_HTML, okMove.compiled.patches)
    const nextMap = mapDocument(next, 1, map)
    const moved = findInsertedEntry(next, nextMap, okMove.compiled.patches)
    expect(moved?.tag).toBe('section')
    expect(moved!.startTag[0]).toBeGreaterThan(entry(nextMap, 'div').range[1])
  })

  it('refuses editing, moving, duplicating or targeting descendants inside atomic elements (svg, math, canvas)', () => {
    const atomicHtml = [
      '<!DOCTYPE html>',
      '<html><body>',
      '<p>a</p>',
      '<svg><rect width="1"/><g><path d="M0 0"/></g></svg>',
      '<math><mrow><mi>x</mi></mrow></math>',
      '<canvas><span>fallback</span></canvas>',
      '</body></html>',
    ].join('\n')
    const atomicMap = mapDocument(atomicHtml, 0, null)
    const p = entry(atomicMap, 'p')
    const svg = entry(atomicMap, 'svg')
    const rect = entry(atomicMap, 'rect')
    const path = entry(atomicMap, 'path')
    const mi = entry(atomicMap, 'mi')
    const canvasSpan = entry(atomicMap, 'span')

    for (const child of [rect, path, mi, canvasSpan]) {
      expect(canMoveStep(atomicMap, child.sid, -1)).toBe(false)
      expect(canMoveStep(atomicMap, child.sid, 1)).toBe(false)
      expect(compileMoveStep(atomicHtml, atomicMap, child.sid, -1)).toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(compileMoveTo(atomicHtml, atomicMap, child.sid, 'after', p.sid)).toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(compileMoveTo(atomicHtml, atomicMap, p.sid, 'after', child.sid)).toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(compileDuplicate(atomicHtml, atomicMap, child.sid)).toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(compileStyleEdit(atomicHtml, atomicMap, child.sid, { opacity: '0.5' })).toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(compileAttrEdit(atomicHtml, atomicMap, child.sid, 'id', 'x')).toEqual({
        ok: false,
        reason: 'invalid',
      })
    }

    // The outer <svg> itself remains movable and duplicatable as a whole
    expect(canMoveStep(atomicMap, svg.sid, -1)).toBe(true)
    expect(compileMoveStep(atomicHtml, atomicMap, svg.sid, -1).ok).toBe(true)
    expect(compileDuplicate(atomicHtml, atomicMap, svg.sid).ok).toBe(true)
  })

  it('extracts decoded start-tag attributes for in-place DOM sync', () => {
    const img = entry(map, 'img')
    expect(extractStartTagAttr(SAMPLE_HTML, img, 'style')).toBe('width: 200px')
    expect(extractStartTagAttr(SAMPLE_HTML, img, 'alt')).toBe('배너')
    expect(extractStartTagAttr(SAMPLE_HTML, img, 'title')).toBeNull()

    const styled = compileStyleEdit(SAMPLE_HTML, map, img.sid, {
      'font-family': "'Noto Sans', sans-serif",
    })
    expect(styled.ok).toBe(true)
    if (!styled.ok) return
    const after = applyPatches(SAMPLE_HTML, styled.compiled.patches)
    const afterMap = mapDocument(after, 1, map)
    expect(extractStartTagAttr(after, entry(afterMap, 'img'), 'style')).toBe(
      "width: 200px; font-family: 'Noto Sans', sans-serif",
    )
  })

  it('builds ancestor chain excluding html/head/body and formats labels like PC Breadcrumb', () => {
    const h2 = entry(map, 'h2')
    const chain = elementAncestors(map, h2.sid)
    expect(chain.map((e) => elementBreadcrumbLabel(SAMPLE_HTML, e))).toEqual([
      'main#content',
      'section.hero.card',
      'h2.hero-title',
    ])
  })
})

describe('PC byte-for-byte save parity (BOM + CRLF + untouched markup)', () => {
  it('produces byte-identical saved output to PC across duplicate, move, text/box/image/custom CSS edits', () => {
    // Raw file with UTF-8 BOM + CRLF line endings
    const crlfRaw = `\uFEFF${SAMPLE_HTML.replace(/\n/g, '\r\n')}`
    const originalBytes = new TextEncoder().encode(crlfRaw)

    // --- PC path ---
    const pcDoc = parseDocText(crlfRaw)
    let pcText = pcDoc.text
    let pcMap = mapDocument(pcText, 0, null)
    const pcRun = (ops: HtmlOp[]) => {
      const compiled = compileOps(pcText, pcMap, ops)
      expect(compiled.errors).toEqual([])
      pcText = applyPatches(pcText, compiled.patches)
      pcMap = mapDocument(pcText, pcMap.version + 1, pcMap)
    }

    // --- Mobile path ---
    const mobileEnv = parseTextEnvelope(originalBytes)
    expect(mobileEnv.utf8).toBe(true)
    let mobText = mobileEnv.body
    let mobMap = mapDocument(mobText, 0, null)
    const mobRun = (res: ReturnType<typeof compileDuplicate>) => {
      expect(res.ok).toBe(true)
      if (!res.ok) return
      expect(res.compiled.errors).toEqual([])
      mobText = applyPatches(mobText, res.compiled.patches)
      mobMap = mapDocument(mobText, mobMap.version + 1, mobMap)
    }

    // PC envelope strips the trailing newline while mobile keeps it in body; compare serialized output too
    const expectSameBody = () => {
      expect(mobText).toBe(`${pcText}\n`)
    }

    // 1. Duplicate <p>
    const pcP = entry(pcMap, 'p')
    const mobP = entry(mobMap, 'p')
    pcRun([
      {
        op: 'insert_html',
        sid: pcP.sid,
        position: 'after',
        html: `\n${pcText.slice(pcP.range[0], pcP.range[1])}`,
      },
    ])
    mobRun(compileDuplicate(mobText, mobMap, mobP.sid))
    expectSameBody()

    // 2. Move <h2> down past <p>
    const pcH2 = entry(pcMap, 'h2')
    const mobH2 = entry(mobMap, 'h2')
    const pcTarget = moveTarget(pcMap, pcH2.sid, 1)!
    pcRun([{ op: 'move', sid: pcH2.sid, ...pcTarget }])
    mobRun(compileMoveStep(mobText, mobMap, mobH2.sid, 1))
    expectSameBody()

    // 3. Text + box styles on <h2> and gradient background pick on <section>
    const textStyles = {
      'font-weight': '700',
      'font-style': 'italic',
      'font-size': '26px',
      color: '#1d4ed8',
      'text-align': 'center',
      padding: '12px',
      'border-radius': '8px',
      opacity: '0.9',
      ...parseDeclarations('letter-spacing: 0.5px; text-transform: uppercase'),
    }
    pcRun([{ op: 'set_style', sid: entry(pcMap, 'h2').sid, styles: textStyles }])
    mobRun(compileStyleEdit(mobText, mobMap, entry(mobMap, 'h2').sid, textStyles))
    expectSameBody()

    const bgStyles = backgroundPickStyles('#fef3c7', 'linear-gradient(90deg, #dbeafe, #e0f2fe)')
    pcRun([{ op: 'set_style', sid: entry(pcMap, 'section').sid, styles: bgStyles }])
    mobRun(compileStyleEdit(mobText, mobMap, entry(mobMap, 'section').sid, bgStyles))
    expectSameBody()

    // 4. Image flip + rotate + align + object-fit + alt + reset size
    const imgTransform = transformStyles(rotateImage(flipImage(parseImageTransform(''), 'h'), 1))
    const imgStyles = {
      ...imgTransform,
      ...imageAlignStyles('center'),
      'object-fit': 'contain',
      width: null,
      height: null,
    }
    pcRun([
      { op: 'set_style', sid: entry(pcMap, 'img').sid, styles: imgStyles },
      { op: 'set_attr', sid: entry(pcMap, 'img').sid, name: 'alt', value: '새 배너 설명' },
    ])
    mobRun(compileStyleEdit(mobText, mobMap, entry(mobMap, 'img').sid, imgStyles))
    mobRun(compileAttrEdit(mobText, mobMap, entry(mobMap, 'img').sid, 'alt', '새 배너 설명'))
    expectSameBody()

    // 5. Drag moveTo: move <section> after <div class="box">
    pcRun([
      {
        op: 'move',
        sid: entry(pcMap, 'section').sid,
        position: 'after',
        ref_sid: entry(pcMap, 'div').sid,
      },
    ])
    mobRun(
      compileMoveTo(
        mobText,
        mobMap,
        entry(mobMap, 'section').sid,
        'after',
        entry(mobMap, 'div').sid,
      ),
    )
    expectSameBody()

    // Untouched script, redaction attribute and entities survive verbatim
    expect(mobText).toContain('<script>window.__keep = 1 < 2;</script>')
    expect(mobText).toContain('data-gx-redact="제목"')
    expect(mobText).not.toContain('data-gx-sid')
    expect(mobText).not.toContain('Content-Security-Policy')

    // Serialized bytes match PC byte-for-byte
    const pcSavedBytes = new TextEncoder().encode(
      serializeDocText({ text: pcText, envelope: pcDoc.envelope }),
    )
    const mobSavedBytes = serializeTextEnvelope(mobText, mobileEnv.envelope)
    expect(mobSavedBytes).toEqual(pcSavedBytes)
  })
})

describe('style undo coalescing rule', () => {
  const prev: StyleUndoKey = {
    start: 120,
    tag: 'h2',
    propsKey: 'font-size',
    atMs: 10_000,
  }

  it('coalesces repeated edits on the same element and same property set within the window', () => {
    expect(
      shouldCoalesceStyleUndo(prev, {
        start: 120,
        tag: 'h2',
        propsKey: 'font-size',
        atMs: 10_000 + STYLE_UNDO_COALESCE_MS,
      }),
    ).toBe(true)
  })

  it('starts a new undo step when element, property set or time window differs', () => {
    expect(shouldCoalesceStyleUndo(null, prev)).toBe(false)
    expect(
      shouldCoalesceStyleUndo(prev, {
        ...prev,
        atMs: 10_000 + STYLE_UNDO_COALESCE_MS + 1,
      }),
    ).toBe(false)
    expect(shouldCoalesceStyleUndo(prev, { ...prev, propsKey: 'padding', atMs: 10_200 })).toBe(
      false,
    )
    expect(shouldCoalesceStyleUndo(prev, { ...prev, start: 200, atMs: 10_200 })).toBe(false)
    expect(shouldCoalesceStyleUndo(prev, { ...prev, tag: 'p', atMs: 10_200 })).toBe(false)
  })
})
