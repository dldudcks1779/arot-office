// V6 HTML UI integration tests: breadcrumb, duplicate (selects copy), move up/down + boundary
// disabled state, 48px drag grip drop, non-modal style sheet (390px) & docked side panel (880px),
// in-place style sync without iframe reload, style burst undo coalescing, and image style tools.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { ToastRequest } from '../src/renderer/components/Toast'
import type {
  EditorDocument,
  EditorFrameProps,
  EditorHost,
} from '../src/renderer/editors/editorKind'
import { htmlEditorKind } from '../src/renderer/editors/html/kind'
import { HtmlStyleSheet } from '../src/renderer/editors/html/HtmlStyleSheet'
import { compileStyleEdit } from '../src/renderer/editors/html/htmlElementEdit'
import { mapDocument } from '../src/renderer/editors/html/htmlPreview'
import type { ComputedSnapshot } from '../src/renderer/editors/html/htmlComputedStyle'
import { compileOps } from '../../html/src/renderer/document/ops'
import { applyPatches } from '../../html/src/renderer/document/patch'
import { parseDocText, serializeDocText } from '../../html/src/renderer/document/envelope'
import {
  parseTextEnvelope,
  serializeTextEnvelope,
} from '../../../packages/mobile-bridge/src/html/text-envelope'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PAGE = [
  '<!DOCTYPE html>',
  '<html lang="ko">',
  '<head><meta charset="UTF-8"><title>안내</title></head>',
  '<body>',
  '  <main id="main">',
  '    <section class="hero" style="background-image: linear-gradient(90deg, #dbeafe, #e0f2fe)">',
  '      <h2 class="hero-title" style="font-size: 20px">워크숍 안내</h2>',
  '      <p id="lead">함께 만드는 문서</p>',
  '    </section>',
  '    <img id="banner" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="배너" style="width: 200px; height: 100px">',
  '    <ul>',
  '      <li id="li1">첫째</li>',
  '      <li id="li2">둘째</li>',
  '    </ul>',
  '  </main>',
  '</body>',
  '</html>',
  '',
].join('\n')

const ko = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

const SESSION: MobileDocSession = {
  sessionId: 'html-v6',
  docKey: 'doc-html-v6',
  name: 'workshop.html',
  ext: 'html',
  format: 'html',
  writable: true,
  ephemeral: false,
  uriHint: 'content://docs/workshop.html',
}

function activeDoc(): ActiveDocState {
  return {
    session: SESSION,
    dirty: true,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
    isUntitled: false,
  }
}

interface Call {
  command: string
  args?: Record<string, unknown>
}

function clientFor(text: string) {
  const calls: Call[] = []
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      if (command === 'mobile_read_file_bytes') {
        return { bytesBase64: Buffer.from(text, 'utf8').toString('base64') } as T
      }
      return { ok: true } as T
    },
    async listen() {
      return () => {}
    },
  }
  return { client: createMobileClient(transport), calls }
}

interface Harness {
  readonly el: HTMLElement
  readonly doc: EditorDocument
  readonly toasts: Array<ToastRequest | string>
  source(): Promise<string>
}

const cleanups: Array<() => void> = []

beforeAll(async () => {
  await import('../src/renderer/editors/html/htmlDocument')
}, 120_000)

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  vi.restoreAllMocks()
})

async function setup(text = PAGE, width = 390, aiEnabled = false): Promise<Harness> {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  const { client, calls } = clientFor(text)
  const opened = await htmlEditorKind.open({ session: SESSION, client, isUntitled: false })
  const toasts: Array<ToastRequest | string> = []
  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (toast) => {
      toasts.push(toast)
    },
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => (width >= 840 ? 'expanded' : width >= 600 ? 'medium' : 'compact'),
  }
  const doc = opened.start(host)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root: Root = createRoot(el)
  const mode: DocumentMode = 'edit'
  const frame: EditorFrameProps = {
    docTitle: SESSION.name,
    docFormat: 'html',
    saveState: 'dirty',
    mode,
    canEdit: true,
    aiEnabled,
    aiPanelContent: null,
    onBack: () => {},
    onEnterEdit: () => {},
    onDone: () => {},
    onExitEdit: () => {},
    onSave: () => {},
    onSaveAs: () => {},
    onShare: () => {},
    onOpenBackups: () => {},
  }
  act(() =>
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">
          <doc.Workspace frame={frame} mode={mode} canEdit lang="ko" theme="light" />
        </MobileLocaleProvider>
      </BackStackProvider>,
    ),
  )
  cleanups.push(() => {
    act(() => root.unmount())
    el.remove()
    doc.dispose?.()
  })
  return {
    el,
    doc,
    toasts,
    async source() {
      await doc.share(activeDoc())
      const shared = calls.filter((c) => c.command === 'mobile_share_file').at(-1)
      return Buffer.from(String(shared?.args?.bytesBase64), 'base64').toString('utf8')
    },
  }
}

const frameOf = (h: Harness) =>
  h.el.querySelector<HTMLIFrameElement>('[data-testid="web-html-preview"]')!

async function loadFrame(h: Harness): Promise<Document> {
  const iframe = frameOf(h)
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc') ?? '')
  doc.close()
  await act(async () => {
    iframe.dispatchEvent(new Event('load'))
  })
  return doc
}

async function pressInFrame(doc: Document, selector: string) {
  const el = doc.querySelector(selector)
  expect(el, selector).not.toBeNull()
  await act(async () => {
    el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

const toolbarBtn = (h: Harness, key: Parameters<typeof translateMobile>[1]) =>
  h.el.querySelector<HTMLButtonElement>(
    ['phone-quick-toolbar', 'tablet-toolbar']
      .map((id) => `[data-testid="${id}"] button[aria-label="${ko(key)}"]`)
      .join(', '),
  )

const headerBtn = (h: Harness, key: 'undo' | 'redo') =>
  h.el.querySelector<HTMLButtonElement>(
    `[data-testid="editor-header"] button[aria-label="${ko(key)}"]`,
  )

describe('V6 HTML breadcrumb, duplicate and move up/down', () => {
  it('shows ancestors in the breadcrumb bar, lets user step up and deselect, with no AI UI when AI is off', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, 'h2.hero-title')

    const bar = h.el.querySelector('[data-testid="web-html-breadcrumb"]')
    expect(bar).not.toBeNull()
    const labels = Array.from(bar!.querySelectorAll('.web-html-crumb')).map((b) => b.textContent)
    expect(labels).toEqual(['main#main', 'section.hero', 'h2.hero-title'])

    // AI off: no AI button or hide entry
    expect(h.el.querySelector('[data-testid="phone-ai-open-btn"]')).toBeNull()
    expect(toolbarBtn(h, 'webHideFromAi')).toBeNull()

    // Tap ancestor <section.hero>
    const sectionBtn = Array.from(bar!.querySelectorAll('.web-html-crumb')).find(
      (b) => b.textContent === 'section.hero',
    )!
    await click(sectionBtn)
    expect(h.el.querySelector('[data-testid="web-html-selection"]')?.getAttribute('data-sid')).toBe(
      doc.querySelector('section.hero')!.getAttribute('data-gx-sid'),
    )

    // Tap deselect button
    await click(h.el.querySelector('[data-testid="web-html-deselect"]'))
    expect(h.el.querySelector('[data-testid="web-html-selection"]')).toBeNull()
    expect(h.el.querySelector('[data-testid="web-html-breadcrumb"]')).toBeNull()
  })

  it('duplicates an element and selects the new copy (Q3 A), undoable in one step', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, '#lead')
    const origSid = doc.querySelector('#lead')!.getAttribute('data-gx-sid')

    await click(toolbarBtn(h, 'webHtmlDuplicate'))
    expect(h.toasts).toContain(ko('webHtmlDuplicated'))
    const after = await h.source()
    expect(after.match(/<p id="lead">함께 만드는 문서<\/p>/g)).toHaveLength(2)

    await loadFrame(h)
    const selectedSid = h.el
      .querySelector('[data-testid="web-html-selection"]')
      ?.getAttribute('data-sid')
    expect(selectedSid).not.toBeNull()
    expect(selectedSid).not.toBe(origSid)

    await click(headerBtn(h, 'undo'))
    expect(await h.source()).toBe(PAGE)
  })

  it('disables moveUp at list top boundary (Q4 A) and moves item down while keeping selection', async () => {
    const h = await setup()
    let doc = await loadFrame(h)
    await pressInFrame(doc, '#li1')

    expect(toolbarBtn(h, 'webHtmlMoveUp')?.disabled).toBe(true)
    expect(toolbarBtn(h, 'webHtmlMoveDown')?.disabled).toBe(false)

    await click(toolbarBtn(h, 'webHtmlMoveDown'))
    const moved = await h.source()
    expect(moved.indexOf('id="li2"')).toBeLessThan(moved.indexOf('id="li1"'))

    doc = await loadFrame(h)
    expect(h.el.querySelector('[data-testid="web-html-selection"]')?.getAttribute('data-sid')).toBe(
      doc.querySelector('#li1')!.getAttribute('data-gx-sid'),
    )
    expect(toolbarBtn(h, 'webHtmlMoveUp')?.disabled).toBe(false)
    expect(toolbarBtn(h, 'webHtmlMoveDown')?.disabled).toBe(true)

    await click(headerBtn(h, 'undo'))
    expect(await h.source()).toBe(PAGE)
  })

  it('drags an element via the 48px drag grip and drops it before/after a target (Q1 B)', async () => {
    const h = await setup()
    let doc = await loadFrame(h)
    const li1 = doc.querySelector('#li1')!
    const li2 = doc.querySelector('#li2')!
    // Give li1 and li2 non-overlapping vertical rects in jsdom
    vi.spyOn(li1, 'getBoundingClientRect').mockReturnValue({
      left: 16,
      top: 100,
      width: 300,
      height: 40,
      right: 316,
      bottom: 140,
      x: 16,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect)
    vi.spyOn(li2, 'getBoundingClientRect').mockReturnValue({
      left: 16,
      top: 150,
      width: 300,
      height: 40,
      right: 316,
      bottom: 190,
      x: 16,
      y: 150,
      toJSON: () => ({}),
    } as DOMRect)
    // jsdom lacks elementsFromPoint; stub it to return li2 when pointer moves over y=180
    Object.defineProperty(doc, 'elementsFromPoint', {
      configurable: true,
      value: (_x: number, y: number) => (y >= 150 ? [li2, li2.parentElement!, doc.body] : [li1]),
    })

    await pressInFrame(doc, '#li1')
    const grip = h.el.querySelector<HTMLButtonElement>('[data-testid="web-html-drag-grip"]')!
    expect(grip).not.toBeNull()

    const firePointer = (type: string, clientX: number, clientY: number) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      act(() => {
        grip.dispatchEvent(ev)
      })
    }

    firePointer('pointerdown', 40, 120)
    // Move past 6px dead zone onto lower half of li2 (y=180 -> 'after' li2)
    firePointer('pointermove', 40, 180)
    expect(h.el.querySelector('[data-testid="web-html-drop-line"]')).not.toBeNull()
    expect(h.el.querySelector('[data-testid="web-html-drop-badge"]')).not.toBeNull()

    firePointer('pointerup', 40, 180)
    await act(async () => {
      await Promise.resolve()
    })

    // Drop indicator clears and #li1 moved after #li2
    expect(h.el.querySelector('[data-testid="web-html-drop-line"]')).toBeNull()
    const moved = await h.source()
    expect(moved.indexOf('id="li2"')).toBeLessThan(moved.indexOf('id="li1"'))

    // Selection follows moved element
    doc = await loadFrame(h)
    expect(h.el.querySelector('[data-testid="web-html-selection"]')?.getAttribute('data-sid')).toBe(
      doc.querySelector('#li1')!.getAttribute('data-gx-sid'),
    )
  })
})

describe('V6 HTML style editing, in-place sync and undo coalescing', () => {
  it('changes only the chosen element font family and uses the HTML undo path', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, 'h2.hero-title')
    await click(toolbarBtn(h, 'webHtmlStyle'))
    await click(document.querySelector('[data-testid="web-html-font-current"]'))
    const group = document.querySelector('[data-testid="web-html-font-choices"]')
    const batang = Array.from(group?.querySelectorAll('[role="radio"]') ?? []).find((option) =>
      option.textContent?.includes('바탕'),
    )
    await click(batang ?? null)

    expect(doc.querySelector('h2.hero-title')?.getAttribute('style')).toBe(
      'font-size: 20px; font-family: "바탕"',
    )
    expect(await h.source()).toContain(
      '<h2 class="hero-title" style="font-size: 20px; font-family: &quot;바탕&quot;">',
    )
    expect(await h.source()).toContain('background-image: linear-gradient(90deg, #dbeafe, #e0f2fe)')

    await click(headerBtn(h, 'undo'))
    expect(await h.source()).toBe(PAGE)
  })

  it('applies styles in-place without reloading srcDoc and coalesces burst edits within 800ms', async () => {
    let now = 100_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    const h = await setup()
    const doc = await loadFrame(h)
    const initialSrcDoc = frameOf(h).getAttribute('srcdoc')

    await pressInFrame(doc, 'h2.hero-title')
    // Drag grip is shown when style sheet is closed
    expect(h.el.querySelector('[data-testid="web-html-drag-grip"]')).not.toBeNull()

    await click(toolbarBtn(h, 'webHtmlStyle'))
    expect(document.querySelector('[data-testid="web-html-style-sheet"]')).not.toBeNull()
    // Drag grip hides while style sheet is open
    expect(h.el.querySelector('[data-testid="web-html-drag-grip"]')).toBeNull()

    // Tap font-size + three times within 800ms (20 -> 22 -> 24 -> 26px)
    const incBtn = () => document.querySelector('[data-testid="web-html-style-fontsize-inc"]')
    await click(incBtn())
    now += 200
    await click(incBtn())
    now += 200
    await click(incBtn())

    // iframe srcDoc never reloaded! Live DOM style matches source
    expect(frameOf(h).getAttribute('srcdoc')).toBe(initialSrcDoc)
    expect(doc.querySelector('h2.hero-title')?.getAttribute('style')).toBe('font-size: 26px')
    expect(await h.source()).toContain('<h2 class="hero-title" style="font-size: 26px">')

    // Change a different property (bold) -> new undo step
    now += 100
    await click(document.querySelector('[data-testid="web-html-style-bold"]'))
    expect(await h.source()).toContain('font-weight: 700')

    // First undo reverts ONLY bold (back to 26px)
    await click(headerBtn(h, 'undo'))
    const afterUndo1 = await h.source()
    expect(afterUndo1).toContain('font-size: 26px')
    expect(afterUndo1).not.toContain('font-weight')

    // Second undo reverts the ENTIRE 3-tap font-size burst back to 20px in one step!
    await click(headerBtn(h, 'undo'))
    expect(await h.source()).toBe(PAGE)
  })

  it('supports gradient background replacement and collapsed Advanced custom CSS (Q2 A)', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, 'section.hero')
    await click(toolbarBtn(h, 'webHtmlStyle'))

    // Pick a background swatch over a gradient -> writes background-image: none too
    await click(document.querySelector('[data-testid="web-html-bg-ffff00"]'))
    const afterBg = await h.source()
    expect(afterBg).toContain('background-image: none')
    expect(afterBg).toContain('background-color: #ffff00')

    // Advanced CSS starts collapsed
    expect(document.querySelector('[data-testid="web-html-custom-css-input"]')).toBeNull()
    await click(document.querySelector('[data-testid="web-html-custom-css-toggle"]'))
    const input = document.querySelector<HTMLInputElement>(
      '[data-testid="web-html-custom-css-input"]',
    )!
    expect(input).not.toBeNull()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, 'letter-spacing: 1px; border: 1px solid #ccc')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(document.querySelector('[data-testid="web-html-custom-css-apply"]'))
    const afterCss = await h.source()
    expect(afterCss).toContain('letter-spacing: 1px')
    expect(afterCss).toContain('border: 1px solid #ccc')
  })

  it('shows image-specific style tools for <img> and docks as a right panel on 880px tablet', async () => {
    const h = await setup(PAGE, 880)
    const doc = await loadFrame(h)
    await pressInFrame(doc, '#banner')
    await click(toolbarBtn(h, 'webHtmlStyle'))

    // Tablet (>=840px) renders right docked side panel instead of bottom sheet
    expect(h.el.querySelector('[data-testid="web-html-style-panel"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="web-html-style-sheet"]')).toBeNull()

    // Flip horizontal + rotate right + center align + object-fit cover + alt text
    await click(h.el.querySelector('[data-testid="web-html-img-flip-h"]'))
    await click(h.el.querySelector('[data-testid="web-html-img-rot-r"]'))
    await click(h.el.querySelector('[data-testid="web-html-img-align-center"]'))
    await click(h.el.querySelector('[data-testid="web-html-fit-cover"]'))

    const altInput = h.el.querySelector<HTMLInputElement>('[data-testid="web-html-img-alt-input"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(altInput, '수정된 배너')
      altInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(h.el.querySelector('[data-testid="web-html-img-alt-apply"]'))

    const src = await h.source()
    expect(src).toContain('transform: rotate(90deg) scale(-1, 1)')
    expect(src).toContain('display: block')
    expect(src).toContain('margin-left: auto')
    expect(src).toContain('margin-right: auto')
    expect(src).toContain('object-fit: cover')
    expect(src).toContain('alt="수정된 배너"')

    // Reset image size clears width and height
    await click(h.el.querySelector('[data-testid="web-html-img-reset-size"]'))
    const afterReset = await h.source()
    expect(afterReset).not.toContain('width: 200px')
    expect(afterReset).not.toContain('height: 100px')
  })

  it('supports resetting text color, clearing/typing width input, and BackStack order (sheet -> selection)', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, 'h2.hero-title')
    await click(toolbarBtn(h, 'webHtmlStyle'))

    // Pick red text color, then reset via default/none swatch
    await click(document.querySelector('[data-testid="web-html-color-c00000"]'))
    expect(await h.source()).toContain('color: #c00000')
    await click(document.querySelector('[data-testid="web-html-color-none"]'))
    expect(await h.source()).not.toContain('color:')

    // Clear width input to empty string without snapping back, then type a new pixel width
    const widthInput = document.querySelector<HTMLInputElement>(
      '[data-testid="web-html-size-width"]',
    )!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(widthInput, '')
      widthInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(widthInput.value).toBe('')
    act(() => {
      setter.call(widthInput, '240')
      widthInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(await h.source()).toContain('width: 240px')

    // Back order: first popstate closes style sheet while keeping selection;
    // second popstate clears the element selection.
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(document.querySelector('[data-testid="web-html-style-sheet"]')).toBeNull()
    expect(h.el.querySelector('[data-testid="web-html-selection"]')).not.toBeNull()

    // Flush the synthetic history.back() popstate caused by removing the sheet layer
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    // Now user presses Back again -> clears selection
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(h.el.querySelector('[data-testid="web-html-selection"]')).toBeNull()
    expect(h.el.querySelector('[data-testid="web-html-breadcrumb"]')).toBeNull()
  })

  it('matches desktop StylePanel.sizeStyle bytes: displayed aspect ratio and verbatim px without rounding', () => {
    const rawHtml =
      '\uFEFF<!DOCTYPE html>\r\n<html><body>\r\n<img id="pic" src="a.png" style="width: 200px; height: 100px">\r\n<div id="box">hi</div>\r\n</body></html>\r\n'
    const rawBytes = new TextEncoder().encode(rawHtml)

    // Natural size (400x400, 1:1) differs from displayed size (200x100, 2:1);
    // desktop StylePanel.sizeStyle scales by displayed h/w (100/200), and keeps typed px verbatim.
    const imgSnapshot: ComputedSnapshot = {
      color: '#000000',
      fontSize: '16',
      fontWeight: '400',
      fontStyle: 'normal',
      textAlign: 'left',
      background: '',
      backgroundImage: 'none',
      width: '200',
      height: '100',
      borderRadius: '0',
      padding: '0',
      opacity: '1',
      transform: '',
      marginLeft: '',
      marginRight: '',
      objectFit: 'fill',
      image: { src: 'a.png', alt: '', naturalWidth: 400, naturalHeight: 400 },
    }

    const emitted: Array<Record<string, string | null>> = []
    const hostEl = document.createElement('div')
    document.body.appendChild(hostEl)
    const root = createRoot(hostEl)
    cleanups.push(() => {
      act(() => root.unmount())
      hostEl.remove()
    })

    const renderSheet = (tag: string, snapshot: ComputedSnapshot) => {
      act(() =>
        root.render(
          <BackStackProvider>
            <MobileLocaleProvider lang="ko">
              <HtmlStyleSheet
                open
                isTablet
                tag={tag}
                tagLabel={tag}
                snapshot={snapshot}
                onStyle={(styles) => emitted.push(styles)}
                onAttr={() => {}}
                onClose={() => {}}
              />
            </MobileLocaleProvider>
          </BackStackProvider>,
        ),
      )
    }

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const typeVal = (testId: string, val: string) => {
      const input = hostEl.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!
      expect(input, testId).not.toBeNull()
      act(() => {
        setter.call(input, val)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    // 1. Image width edit with aspect ratio lock on (150.5 -> width: 150.5px, height: 75px)
    renderSheet('img', imgSnapshot)
    typeVal('web-html-size-width', '150.5')
    expect(emitted.at(-1)).toEqual({ width: '150.5px', height: '75px' })

    // 2. Image height edit with aspect ratio lock on (75.5 -> height: 75.5px, width: 151px)
    typeVal('web-html-size-height', '75.5')
    expect(emitted.at(-1)).toEqual({ height: '75.5px', width: '151px' })

    // 3. Image width edit with aspect ratio lock off (150.5 -> width: 150.5px only)
    const lockSwitch = hostEl.querySelector<HTMLElement>('[data-testid="web-html-img-lock-ratio"]')!
    act(() => lockSwitch.click())
    typeVal('web-html-size-width', '150.5')
    expect(emitted.at(-1)).toEqual({ width: '150.5px' })

    // 4. Non-image box width edit (240.5 -> width: 240.5px without rounding)
    renderSheet('div', { ...imgSnapshot, image: undefined })
    typeVal('web-html-size-width', '240.5')
    expect(emitted.at(-1)).toEqual({ width: '240.5px' })

    // Verify byte-for-byte parity with desktop StylePanel.sizeStyle + compileOps + serializeDocText
    const desktopDoc = parseDocText(rawHtml)
    const desktopMap0 = mapDocument(desktopDoc.text, 0, null)
    const desktopImg = desktopMap0.elements.find((e) => e.tag === 'img')!
    const desktopImgStep = compileOps(desktopDoc.text, desktopMap0, [
      { op: 'set_style', sid: desktopImg.sid, styles: { width: '150.5px', height: '75px' } },
    ])
    const desktopAfterImg = applyPatches(desktopDoc.text, desktopImgStep.patches)
    const desktopMap1 = mapDocument(desktopAfterImg, 1, desktopMap0)
    const desktopDiv = desktopMap1.elements.find((e) => e.tag === 'div')!
    const desktopDivStep = compileOps(desktopAfterImg, desktopMap1, [
      { op: 'set_style', sid: desktopDiv.sid, styles: { width: '240.5px' } },
    ])
    const desktopFinal = applyPatches(desktopAfterImg, desktopDivStep.patches)
    const desktopBytes = new TextEncoder().encode(
      serializeDocText({ text: desktopFinal, envelope: desktopDoc.envelope }),
    )

    const mobileEnv = parseTextEnvelope(rawBytes)
    const mobileMap0 = mapDocument(mobileEnv.body, 0, null)
    const mobileImg = mobileMap0.elements.find((e) => e.tag === 'img')!
    const mobileImgRes = compileStyleEdit(mobileEnv.body, mobileMap0, mobileImg.sid, emitted[0]!)
    expect(mobileImgRes.ok).toBe(true)
    if (!mobileImgRes.ok) return
    const mobileAfterImg = applyPatches(mobileEnv.body, mobileImgRes.compiled.patches)
    const mobileMap1 = mapDocument(mobileAfterImg, 1, mobileMap0)
    const mobileDiv = mobileMap1.elements.find((e) => e.tag === 'div')!
    const mobileDivRes = compileStyleEdit(mobileAfterImg, mobileMap1, mobileDiv.sid, emitted[3]!)
    expect(mobileDivRes.ok).toBe(true)
    if (!mobileDivRes.ok) return
    const mobileFinal = applyPatches(mobileAfterImg, mobileDivRes.compiled.patches)
    const mobileBytes = serializeTextEnvelope(mobileFinal, mobileEnv.envelope)

    expect(mobileBytes).toEqual(desktopBytes)
  })

  it('clears padding, border-radius, opacity, font-size, text-align, image align, object-fit and custom CSS via set_style null', async () => {
    const h = await setup()
    const doc = await loadFrame(h)
    await pressInFrame(doc, 'h2.hero-title')
    await click(toolbarBtn(h, 'webHtmlStyle'))

    // Set text-align, padding, radius, opacity and two custom CSS declarations
    await click(document.querySelector('[data-testid="web-html-align-center"]'))
    await click(document.querySelector('[data-testid="web-html-style-padding-inc"]'))
    await click(document.querySelector('[data-testid="web-html-style-radius-inc"]'))
    await click(document.querySelector('[data-testid="web-html-style-opacity-dec"]'))
    await click(document.querySelector('[data-testid="web-html-custom-css-toggle"]'))
    const cssInput = document.querySelector<HTMLInputElement>(
      '[data-testid="web-html-custom-css-input"]',
    )!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(cssInput, 'letter-spacing: 1px; border: 1px solid #ccc')
      cssInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(document.querySelector('[data-testid="web-html-custom-css-apply"]'))

    const styledSrc = await h.source()
    expect(styledSrc).toContain('font-size: 20px')
    expect(styledSrc).toContain('text-align: center')
    expect(styledSrc).toContain('padding: 4px')
    expect(styledSrc).toContain('border-radius: 2px')
    expect(styledSrc).toContain('opacity: 0.9')
    expect(styledSrc).toContain('letter-spacing: 1px')
    expect(styledSrc).toContain('border: 1px solid #ccc')

    // Clear each named property individually
    await click(document.querySelector('[data-testid="web-html-clear-fontsize"]'))
    await click(document.querySelector('[data-testid="web-html-clear-align"]'))
    await click(document.querySelector('[data-testid="web-html-clear-padding"]'))
    await click(document.querySelector('[data-testid="web-html-clear-radius"]'))
    await click(document.querySelector('[data-testid="web-html-clear-opacity"]'))

    // Clear one custom CSS declaration via the inline property list button
    await click(document.querySelector('[data-testid="web-html-clear-prop-letter-spacing"]'))

    // Clear the remaining custom CSS declaration via empty-value syntax (`border:`)
    act(() => {
      setter.call(cssInput, 'border:')
      cssInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(document.querySelector('[data-testid="web-html-custom-css-apply"]'))

    const clearedTextSrc = await h.source()
    expect(clearedTextSrc).toContain('<h2 class="hero-title">워크숍 안내</h2>')

    // Now test image alignment and object-fit clear
    await pressInFrame(doc, '#banner')
    await click(document.querySelector('[data-testid="web-html-img-align-center"]'))
    await click(document.querySelector('[data-testid="web-html-fit-cover"]'))
    const styledImgSrc = await h.source()
    expect(styledImgSrc).toContain('display: block')
    expect(styledImgSrc).toContain('margin-left: auto')
    expect(styledImgSrc).toContain('margin-right: auto')
    expect(styledImgSrc).toContain('object-fit: cover')

    await click(document.querySelector('[data-testid="web-html-clear-img-align"]'))
    await click(document.querySelector('[data-testid="web-html-clear-fit"]'))
    const clearedImgSrc = await h.source()
    expect(clearedImgSrc).not.toContain('display: block')
    expect(clearedImgSrc).not.toContain('margin-left:')
    expect(clearedImgSrc).not.toContain('margin-right:')
    expect(clearedImgSrc).not.toContain('object-fit:')
  })
})
