import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  attachFrameGuards,
  frameDocumentFiresEvents,
  resolveElementAtFramePoint,
} from '../src/renderer/editors/html/HtmlPreviewFrame'
import {
  PREVIEW_CSP,
  PREVIEW_SANDBOX,
  SID_ATTR,
  buildPreviewCopy,
  hasDocumentScript,
  mapDocument,
} from '../src/renderer/editors/html/htmlPreview'

const PAGE = [
  '<!DOCTYPE html>',
  '<html lang="ko">',
  '<head>',
  '  <meta charset="UTF-8">',
  '  <title>보고서</title>',
  '</head>',
  '<body>',
  '  <h1>제목</h1>',
  '  <p>문단 <a href="https://example.com/">링크</a></p>',
  '  <script>document.body.textContent = "x"</script>',
  '</body>',
  '</html>',
  '',
].join('\n')

function copyOf(source: string): string {
  return buildPreviewCopy(source, mapDocument(source, 0, null))
}

function cspIndex(copy: string): number {
  return copy.indexOf('<meta http-equiv="Content-Security-Policy"')
}

describe('the HTML preview copy', () => {
  it('preserves embedded HTML after inserting the CSP without injecting an inspector', () => {
    const code = `const html = "<body>${'x'.repeat(512)}</body>"`
    const copy = copyOf(`<html><head></head><body><script>${code}</script><p>end</p></body></html>`)
    expect(copy).toContain(PREVIEW_CSP)
    expect(copy).not.toContain('data-gx-inspector')
    expect(copy).toContain(`>${code}</script>`)
    expect(copy).toContain('>end</p></body></html>')
  })

  it('puts the CSP first in <head> with the exact policy', () => {
    const copy = copyOf(PAGE)
    expect(PREVIEW_CSP).toBe(
      "script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'",
    )
    expect(copy).toContain(`content="${PREVIEW_CSP}"`)
    const head = /<head\b[^>]*>/.exec(copy)
    expect(head).not.toBeNull()
    expect(cspIndex(copy)).toBe(head!.index + head![0].length)
    // only one policy
    expect(copy.split('Content-Security-Policy').length).toBe(2)
  })

  it('puts the CSP after the doctype when there is no <head>, else at the start', () => {
    const noHead = '<!doctype html>\n<p>글</p>'
    const copy = copyOf(noHead)
    expect(copy.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(true)
    expect(copyOf('<p>글</p>').startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true)
    // the policy sits before every element of the document
    const parsed = new DOMParser().parseFromString(copy, 'text/html')
    expect(parsed.head.firstElementChild?.getAttribute('http-equiv')).toBe(
      'Content-Security-Policy',
    )
  })

  it('gives every element a data-gx-sid, as the desktop instrumenter does, and no inspector script', () => {
    const copy = copyOf(PAGE)
    const parsed = new DOMParser().parseFromString(copy, 'text/html')
    for (const tag of ['html', 'head', 'body', 'h1', 'p', 'a', 'title', 'script']) {
      const el = parsed.querySelector(tag)
      expect(el?.getAttribute(SID_ATTR), tag).toMatch(/^\d+$/)
    }
    expect(copy).not.toContain('data-gx-inspector')
    // the document's own script stays as it is (the CSP and the sandbox keep it from running)
    expect(parsed.querySelectorAll('script')).toHaveLength(1)
  })

  it('keeps the rest of the source as it is', () => {
    const copy = copyOf(PAGE)
    const stripped = copy
      .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
      .replace(/ data-gx-sid="\d+"/g, '')
    expect(stripped).toBe(PAGE)
  })

  it('replaces a data-gx-sid the author wrote', () => {
    const copy = copyOf('<p data-gx-sid="999">a</p>')
    expect(copy).not.toContain('data-gx-sid="999"')
    expect(copy.match(/data-gx-sid=/g)).toHaveLength(1)
  })

  it('takes away the effect of a meta refresh in the copy only', () => {
    const source = '<head><meta http-equiv="refresh" content="0;url=https://example.com"></head>'
    const copy = copyOf(source)
    expect(copy).not.toMatch(/\shttp-equiv\s*=\s*"refresh"/i)
    expect(source).toContain('http-equiv="refresh"')
  })

  it.each([
    ['a slash before the attribute', '<meta/http-equiv="refresh" content="0;url=https://e.com">'],
    ['a ">" in an earlier quoted value', '<meta content="a>b" http-equiv=refresh>'],
    ['upper case and spaces', "<META HTTP-EQUIV = ' Refresh ' content='0'>"],
  ])('takes away a meta refresh spelled with %s', (_name, tag) => {
    const copy = copyOf(`<head>${tag}</head><p>a</p>`)
    const metas = copy.match(/<meta(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []
    const refresh = metas.filter((m) =>
      /(?:^|[\s/])http-equiv\s*=\s*["']?\s*refresh/i.test(m.slice(5)),
    )
    expect(refresh).toHaveLength(0)
    // the copy's own policy tag keeps working
    expect(copy).toContain('<meta http-equiv="Content-Security-Policy"')
  })

  it('tells whether the source has a script element', () => {
    expect(hasDocumentScript(mapDocument(PAGE, 0, null))).toBe(true)
    expect(hasDocumentScript(mapDocument('<!-- <script> --><p>a</p>', 0, null))).toBe(false)
  })

  it('uses a sandbox without scripts, and no HTML editor file grants them', () => {
    expect(PREVIEW_SANDBOX).toBe('allow-same-origin')
    const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/editors/html')
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) =>
      /\.(ts|tsx)$/.test(name),
    )
    expect(files.length).toBeGreaterThan(0)
    for (const name of files) {
      const text = readFileSync(join(folder, name), 'utf8')
      expect(text, name).not.toMatch(/allow-(scripts|forms|popups|top-navigation)/)
    }
  })
})

describe('the frame guards', () => {
  function frameDoc(html: string): Document {
    return new DOMParser().parseFromString(html, 'text/html')
  }

  it('stops a link press from moving the frame', () => {
    const doc = frameDoc('<p><a href="https://example.com/"><b>링크</b></a> 글</p>')
    attachFrameGuards(doc)
    const inner = doc.querySelector('b')!
    const press = new MouseEvent('click', { bubbles: true, cancelable: true })
    inner.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)

    const text = new MouseEvent('click', { bubbles: true, cancelable: true })
    doc.querySelector('p')!.dispatchEvent(text)
    expect(text.defaultPrevented).toBe(false)
  })

  it('stops a form from submitting and reports the element pressed', () => {
    const doc = frameDoc(
      `<form action="https://example.com/"><p ${SID_ATTR}="7"><span>x</span></p></form>`,
    )
    const pressed: Array<number | null> = []
    const detach = attachFrameGuards(doc, (sid) => pressed.push(sid))
    const submit = new Event('submit', { bubbles: true, cancelable: true })
    doc.querySelector('form')!.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)
    doc.querySelector('span')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(pressed).toEqual([7])

    detach()
    const after = new MouseEvent('click', { bubbles: true, cancelable: true })
    doc.querySelector('span')!.dispatchEvent(after)
    expect(pressed).toEqual([7])
  })

  it('selects the outermost atomic element or latex formula when pressing inside it', () => {
    const doc = frameDoc(
      [
        `<svg ${SID_ATTR}="10"><g ${SID_ATTR}="11"><rect ${SID_ATTR}="12" width="10" height="10"/></g></svg>`,
        `<svg ${SID_ATTR}="15"><svg ${SID_ATTR}="16"><path ${SID_ATTR}="17"/></svg></svg>`,
        `<math ${SID_ATTR}="20"><mrow ${SID_ATTR}="21"><mi ${SID_ATTR}="22">x</mi></mrow></math>`,
        `<canvas ${SID_ATTR}="30"><span ${SID_ATTR}="31">fallback</span></canvas>`,
        `<span data-latex="x^2" ${SID_ATTR}="40"><span ${SID_ATTR}="41"><svg ${SID_ATTR}="42"><path ${SID_ATTR}="43"/></svg></span></span>`,
        `<div data-latex="\\frac{1}{2}" ${SID_ATTR}="50"><math ${SID_ATTR}="51"><mi ${SID_ATTR}="52">a</mi></math></div>`,
      ].join(''),
    )
    const pressed: Array<number | null> = []
    attachFrameGuards(doc, (sid) => pressed.push(sid))

    doc.querySelector('rect')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    doc
      .querySelector(`[${SID_ATTR}="17"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    doc
      .querySelector(`[${SID_ATTR}="22"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    doc
      .querySelector(`[${SID_ATTR}="31"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    doc
      .querySelector(`[${SID_ATTR}="43"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    doc
      .querySelector(`[${SID_ATTR}="52"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(pressed).toEqual([10, 15, 20, 30, 40, 50])
  })

  it('selects non-interactive elements on a single-finger touch tap even without a click event (iOS WKWebView)', () => {
    const doc = frameDoc(
      `<p ${SID_ATTR}="11">첫 문단</p><a href="https://example.com/" ${SID_ATTR}="12">링크</a>`,
    )
    const pressed: Array<number | null> = []
    attachFrameGuards(doc, (sid) => pressed.push(sid))

    const p = doc.querySelector('p')!
    const touch = (type: string, x: number, y: number, count = 1) => {
      const ev = new Event(type, { bubbles: true, cancelable: true })
      const point = { identifier: 1, clientX: x, clientY: y }
      const list = count === 2 ? [point, { identifier: 2, clientX: x + 20, clientY: y }] : [point]
      Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : list })
      Object.defineProperty(ev, 'changedTouches', { value: [point] })
      return ev
    }

    // Single tap with no trailing click (iOS WebKit on non-clickable <p>).
    p.dispatchEvent(touch('touchstart', 40, 80))
    p.dispatchEvent(touch('touchend', 42, 81))
    expect(pressed).toEqual([11])

    // A trailing synthetic click right after touchend does not double-report,
    // while link navigation is still prevented.
    const link = doc.querySelector('a')!
    link.dispatchEvent(touch('touchstart', 50, 120))
    link.dispatchEvent(touch('touchend', 50, 120))
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(pressed).toEqual([11, 12])

    // Dragging (>10px) or pinching (2 fingers) does not select an element.
    p.dispatchEvent(touch('touchstart', 40, 80))
    p.dispatchEvent(touch('touchmove', 40, 110))
    p.dispatchEvent(touch('touchend', 40, 110))
    p.dispatchEvent(touch('touchstart', 40, 80, 2))
    p.dispatchEvent(touch('touchend', 40, 80))
    expect(pressed).toEqual([11, 12])
  })

  it('detects when a sandboxed iframe document suppresses event listeners (iOS WebKit) and resolves hits from parent coordinates', () => {
    const normalDoc = frameDoc(`<p ${SID_ATTR}="21"><span>hello</span></p>`)
    expect(frameDocumentFiresEvents(normalDoc)).toBe(true)

    // Simulate WebKit silently ignoring listeners on a sandboxed iframe document without allow-scripts.
    const blockedDoc = frameDoc(`<p ${SID_ATTR}="21"><span>hello</span></p>`)
    blockedDoc.dispatchEvent = () => true
    expect(frameDocumentFiresEvents(blockedDoc)).toBe(false)

    const span = normalDoc.querySelector('span')!
    const fakeFrame = {
      contentDocument: Object.assign(normalDoc, {
        elementFromPoint: (x: number, y: number) => (x === 40 && y === 60 ? span : normalDoc.body),
      }),
      clientLeft: 0,
      clientTop: 0,
      getBoundingClientRect: () => ({ left: 10, top: 100, width: 300, height: 500 }),
    } as unknown as HTMLIFrameElement

    expect(resolveElementAtFramePoint(fakeFrame, 50, 160)).toBe(21)
    expect(resolveElementAtFramePoint(fakeFrame, 200, 300)).toBeNull()
  })
})

it('keeps the preview and source at the full available width', () => {
  const css = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/editors/html/htmlEditor.css'),
    'utf8',
  )
  for (const selector of ['web-html-viewport', 'web-html-frame', 'web-html-source']) {
    const rule = css.match(new RegExp('\\.' + selector + ' \\{([^}]+)'))?.[1]
    expect(rule).toContain('max-width: none')
  }
})
