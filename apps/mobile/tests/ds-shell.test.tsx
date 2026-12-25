// The common editor shell on the design system parts (BASE2-06): the app bar title, the row of
// view tools and AI, the edit bar, the format / insert / more sheets and their press areas.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { PageIndicator } from '../src/renderer/ds'
import {
  EditorShell,
  type EditorQuickActionItem,
  type EditorShellProps,
} from '../src/renderer/shell/EditorShell'
import { cutTitle } from '../src/renderer/shell/HeaderTitle'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const shellDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/shell')
const shellSource = (name: string) => readFileSync(resolve(shellDir, name), 'utf8')

/** The declarations of every rule with exactly this selector. */
function rule(css: string, selector: string): string {
  const found: string[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[1].split(',').some((part) => part.trim() === selector)) found.push(m[2])
  }
  return found.join('\n').replace(/\s+/g, ' ')
}

let host: HTMLDivElement
let root: Root

const isWide = (c: string) => /[\p{Script=Hangul}\p{Script=Han}]/u.test(c)
const textWidth = (text: string) => [...text].reduce((sum, c) => sum + (isWide(c) ? 14 : 8), 0)
/** A circle is 48; a pill is padding and border 34, icon 24, gap 4 and its text. */
const toolWidth = (el: Element) => {
  const text = el.getAttribute('data-text')
  return text === null ? 48 : 34 + (el.children.length > 0 ? 28 : 0) + textWidth(text)
}

beforeEach(() => {
  // jsdom has no layout. The row is the window less the 16px inset on both sides; a measuring
  // strip is the sum of its tools and the 8px gaps.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    let width = 0
    if (this.classList.contains('ds-floating-row-track')) width = window.innerWidth - 32
    else if (/ds-floating-measure-/.test(this.className))
      width = [...this.children].reduce((sum, el, i) => sum + toolWidth(el) + (i > 0 ? 8 : 0), 0)
    else if (this.classList.contains('ds-page-indicator-sizer')) width = 128
    return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0 } as DOMRect
  })
  setWidth(390)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.documentElement.removeAttribute('dir')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
}
function resized(width: number) {
  setWidth(width)
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
}

const noop = () => {}
const viewTools = (lang: Lang): EditorShellProps['viewTools'] => [
  { id: 'fontSmaller', label: translateMobile(lang, 'fontSmaller'), onPress: noop },
  { id: 'fontBigger', label: translateMobile(lang, 'fontBigger'), onPress: noop },
  { id: 'pageView', label: translateMobile(lang, 'pageView'), showLabel: true, onPress: noop },
]

function draw(overrides: Partial<EditorShellProps> = {}, lang: Lang = 'ko') {
  act(() =>
    root.render(
      <MobileLocaleProvider lang={lang}>
        <EditorShell
          docTitle="회의 메모.md"
          docFormat="md"
          saveState="saved"
          mode="view"
          canEdit
          aiEnabled={false}
          quickActions={[]}
          aiPanelContent={<p>AI panel</p>}
          onBack={noop}
          onEnterEdit={noop}
          onDone={noop}
          onExitEdit={noop}
          onSave={noop}
          onSaveAs={noop}
          onShare={noop}
          onFitToWidth={noop}
          onOpenBackups={noop}
          {...overrides}
        >
          {overrides.children ?? <div data-testid="body">body</div>}
        </EditorShell>
      </MobileLocaleProvider>,
    ),
  )
}

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = (id: string) => {
  expect(byId(id), id).not.toBeNull()
  act(() => byId(id)!.click())
}
const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].map((s) => s.segment)

describe('cutTitle', () => {
  // counts user-perceived characters
  const chars = (max: number) => (text: string) => graphemes(text).length <= max

  it('leaves a name that fits alone', () => {
    expect(cutTitle('회의 메모.md', 'md', chars(50))).toBe('회의 메모.md')
  })

  it('cuts the middle of a Hangul name and keeps both ends and the extension', () => {
    const cut = cutTitle('회의 안건과 지난 회의에서 정한 일 메모.md', 'md', chars(12))
    expect(cut).toMatch(/^회의.*….*메모\.md$/u)
    expect(chars(12)(cut)).toBe(true)
    // as long as the room allows
    expect(chars(9)(cut)).toBe(false)
  })

  it('does not leave spaces around the cut', () => {
    for (let max = 6; max < 18; max += 1) {
      expect(cutTitle('aaa bbb ccc ddd.md', 'md', chars(max))).not.toMatch(/\s…|…\s/u)
    }
  })

  it('never splits an emoji, a flag or a combining mark', () => {
    const family = '\u{1F469}‍\u{1F469}‍\u{1F467}'
    const flag = '\u{1F1F0}\u{1F1F7}'
    const accent = 'é'
    const name = `${(family + flag + accent).repeat(3)}.docx`
    const whole = new Set([family, flag, accent, '…', '.', 'd', 'o', 'c', 'x'])
    for (let max = 7; max < 14; max += 1) {
      const cut = cutTitle(name, 'docx', chars(max))
      expect(graphemes(cut).filter((p) => !whole.has(p))).toEqual([])
      expect(cut.endsWith('.docx')).toBe(true)
      expect(cut).toContain('…')
    }
  })

  it('cuts right-to-left names in reading order', () => {
    expect(cutTitle('تقرير الاجتماع السنوي النهائي.docx', 'docx', chars(14))).toMatch(
      /^تقر.*….*ائي\.docx$/u,
    )
    expect(cutTitle('סיכום ישיבה שנתית סופי.pdf', 'pdf', chars(12))).toMatch(/^סיכ.*….*פי\.pdf$/u)
  })

  it.each([
    ['a very long name without any extension', 'txt'],
    ['.gitignore-of-the-project', 'txt'],
    ['report.thisisnotreallyanextension', 'txt'],
    ['chapter 1. the beginning of it', 'txt'],
    ['name that ends with a dot.', 'txt'],
    // a book or deck title may hold a dot; its extension is only its own format
    ['Learning Node.js in a week with Node.js', 'epub'],
    ['Learning with Node.js', 'pptx'],
  ])('leaves the end of "%s" (%s) to the ellipsis', (name, format) => {
    expect(cutTitle(name, format, chars(10))).toBe(name)
  })

  it('keeps the extension of a deck or book shown by its file name', () => {
    expect(cutTitle('The long deck of the year.pptx', 'pptx', chars(14))).toMatch(/….*\.pptx$/u)
    expect(cutTitle('A long book of the year.EPUB', 'epub', chars(14))).toMatch(/….*\.EPUB$/u)
  })

  it('gives the whole name back when not even one character and the extension fit', () => {
    expect(cutTitle('abcdef.hwpx', 'hwpx', chars(4))).toBe('abcdef.hwpx')
  })

  it('measures a few times only', () => {
    const fits = vi.fn(chars(20))
    cutTitle(`${'가'.repeat(200)}.md`, 'md', fits)
    expect(fits.mock.calls.length).toBeLessThan(14)
  })
})

describe('app bar', () => {
  function stubLayout(width: number) {
    let notify: (() => void) | null = null
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly run: ResizeObserverCallback) {}
        observe(el: Element) {
          if (!el.classList.contains('mobile-header-title')) return
          notify = () =>
            this.run(
              [{ target: el, contentRect: { width } } as unknown as ResizeObserverEntry],
              this as unknown as ResizeObserver,
            )
        }
        disconnect() {}
        unobserve() {}
      },
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: (text: string) => ({ width: textWidth(text) }),
    } as unknown as RenderingContext as never)
    return () => act(() => notify?.())
  }

  it('shows the cut name and speaks the full one', () => {
    const name = '2026학년도 학교 안내와 교육 과정 계획.hwpx'
    const measured = stubLayout(120)
    draw({ docTitle: name, docFormat: 'hwpx' })
    measured()
    const title = host.querySelector('.mobile-header-title')!
    const seen = title.querySelector('[aria-hidden="true"]')!
    expect(seen.textContent).toMatch(/^2026.*….*\.hwpx$/u)
    expect(textWidth(seen.textContent!)).toBeLessThanOrEqual(120)
    expect(title.querySelector('.mobile-sr-only')?.textContent).toBe(name)
    expect(title.getAttribute('dir')).toBe('auto')
    // another document starts from its own name
    draw({ docTitle: 'a.md' })
    expect(host.querySelector('.mobile-header-title')?.textContent).toBe('a.md')
  })

  it('keeps one plain text while the name fits or cannot be measured', () => {
    draw({ docTitle: 'A Reader Book', docFormat: 'epub' })
    expect(host.querySelector('.mobile-header-title')?.textContent).toBe('A Reader Book')
    const measured = stubLayout(400)
    draw({ docTitle: 'b.md' })
    measured()
    expect(host.querySelector('.mobile-header-title')?.textContent).toBe('b.md')
  })

  it('every header button is at least 48 wide and the save state takes a 48 press', () => {
    const css = shellSource('shell.css')
    const appbar = shellSource('appbar.css')
    expect(css).not.toContain('44px')
    const iconButton = rule(css, '.mobile-editor-header .mobile-icon-btn')
    expect(iconButton).toContain('width: var(--m-hit)')
    expect(iconButton).toContain('height: var(--m-hit)')
    expect(rule(css, '.mobile-editor-header .mobile-text-btn')).toContain(
      'min-height: var(--m-hit)',
    )
    expect(rule(appbar, '.mobile-header-title-stack')).toContain('min-height: var(--m-hit)')
    const save = rule(appbar, '.mobile-save-state')
    expect(save).toContain('min-height: var(--m-hit)')
    expect(save).toContain('min-width: var(--m-hit)')
  })

  it('keeps the button names, test ids and the save press', () => {
    const onSave = vi.fn()
    draw({
      mode: 'edit',
      saveState: 'dirty',
      onSave,
      quickActions: [{ id: 'undo', label: '실행취소', onPress: noop }],
    })
    click('editor-save-btn')
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(byId('editor-mode-toggle')?.textContent).toBe('완료')
    for (const id of ['editor-back-btn', 'editor-more-btn']) {
      expect(byId(id)?.getAttribute('aria-label')).toBeTruthy()
      expect(byId(id)?.querySelector('svg')).not.toBeNull()
    }
    expect(host.querySelector('.mobile-header-actions [aria-label="실행취소"] svg')).not.toBeNull()
    draw()
    expect(byId('editor-mode-toggle')?.textContent).toBe('편집')
  })

  it('the notice is an InlineNotice with a named close button', () => {
    const onDismissNotice = vi.fn()
    draw({ noticeBanner: '읽기 전용입니다.', onDismissNotice })
    const notice = byId('editor-notice-banner')!
    expect(notice.classList.contains('ds-inline-notice')).toBe(true)
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.textContent).toBe('읽기 전용입니다.')
    const close = notice.querySelector('button')!
    expect(close.classList.contains('ds-icon-btn')).toBe(true)
    act(() => close.click())
    expect(onDismissNotice).toHaveBeenCalledTimes(1)
  })
})

describe('view tools and AI row', () => {
  const pill = <PageIndicator text="1 / 9" label="Page 1 of 9" testId="chip" />
  const state = () => ({
    raised: host
      .querySelector('.ds-page-indicator')
      ?.classList.contains('ds-page-indicator-raised'),
    labels: byId('view-tool-pageView')?.textContent !== '',
    rows: host.querySelector('.ds-floating-row')?.getAttribute('data-rows'),
  })

  // width, language, AI, pill raised, labels shown. Two circles and one labelled pill (and the
  // AI circle), in the three stages of the row.
  it.each<[number, Lang, boolean, boolean, boolean]>([
    [360, 'ko', false, true, true],
    [360, 'ko', true, true, true],
    [390, 'ko', false, false, true],
    [390, 'ko', true, true, true],
    [820, 'ko', true, false, true],
    [360, 'de', false, true, true],
    [360, 'de', true, true, false],
    [390, 'de', true, true, true],
    [820, 'de', true, false, true],
    [360, 'ar', true, true, true],
    [820, 'ar', true, false, true],
  ])('at %i px in %s with AI %s', (width, lang, aiEnabled, raised, labels) => {
    if (lang === 'ar') document.documentElement.setAttribute('dir', 'rtl')
    setWidth(width)
    draw({ viewTools: viewTools(lang), aiEnabled, children: pill }, lang)
    expect(state()).toEqual({ raised, labels, rows: raised ? '2' : '1' })
    expect(byId('view-tool-pageView')?.getAttribute('aria-label')).toBe(
      translateMobile(lang, 'pageView'),
    )
  })

  it('draws the tools and AI in one named toolbar, AI last as a circle', () => {
    draw({ viewTools: viewTools('ko'), aiEnabled: true })
    const bar = host.querySelector('.ds-floating-tools')!
    expect(bar.getAttribute('role')).toBe('toolbar')
    expect(bar.getAttribute('aria-label')).toBe('보기 도구')
    const buttons = [...bar.querySelectorAll('button')]
    expect(buttons.map((b) => b.dataset.testid)).toEqual([
      'view-tool-fontSmaller',
      'view-tool-fontBigger',
      'view-tool-pageView',
      'phone-view-ai-btn',
    ])
    const ai = byId('phone-view-ai-btn')!
    expect(ai.textContent).toBe('')
    expect(ai.getAttribute('aria-label')).toBe(translateMobile('ko', 'aiTitle'))
    expect(ai.classList.contains('ds-floating-tool-ai')).toBe(true)
    expect(byId('view-tool-pageView')?.textContent).toBe(translateMobile('ko', 'pageView'))
    expect(buttons.every((b) => b.querySelector('svg'))).toBe(true)
    click('phone-view-ai-btn')
    expect(byId('editor-ai-sheet')?.textContent).toContain('AI panel')
  })

  it('has no AI entry at all when AI is off, and no row without tools', () => {
    draw({ viewTools: viewTools('ko') })
    expect(byId('phone-view-ai-btn')).toBeNull()
    draw({ viewTools: [] })
    expect(host.querySelector('.ds-floating-tools')).toBeNull()
    expect(host.querySelector('.ds-floating-row')?.getAttribute('data-rows')).toBe('0')
    draw({ mode: 'edit', quickActions: [{ id: 'bold', label: 'B', onPress: noop }] })
    expect(byId('phone-ai-open-btn')).toBeNull()
    draw({ viewTools: viewTools('ko') })
    resized(1280)
    expect(byId('tablet-ai-toggle')).toBeNull()
    expect(host.innerHTML).not.toContain(translateMobile('ko', 'aiTitle'))
  })

  it('from 840px the tools and AI are in the header and nothing floats', () => {
    setWidth(840)
    draw({ viewTools: viewTools('ko'), aiEnabled: true, children: pill })
    const header = byId('editor-header')!
    expect(header.querySelector('[data-testid="view-tool-pageView"]')?.textContent).toBe(
      translateMobile('ko', 'pageView'),
    )
    expect(header.querySelector('[data-testid="tablet-ai-toggle"]')).not.toBeNull()
    expect(host.querySelector('.ds-floating-tools')).toBeNull()
    expect(byId('phone-view-ai-btn')).toBeNull()
    expect(state()).toEqual({ raised: false, labels: true, rows: '1' })
    click('tablet-ai-toggle')
    // the AI panel stays outside the area the row is judged by
    expect(byId('tablet-ai-dock')).not.toBeNull()
    expect(byId('tablet-ai-dock')?.closest('.ds-floating-row')).toBeNull()
  })

  it('keeps the document mounted when the mode changes', () => {
    const mounts = vi.fn()
    function Body() {
      useEffect(() => {
        mounts()
      }, [])
      return null
    }
    const props = { viewTools: viewTools('ko'), aiEnabled: true, children: <Body /> }
    draw(props)
    draw({ ...props, mode: 'edit' })
    expect(host.querySelector('.ds-floating-tools')).toBeNull()
    draw(props)
    expect(mounts).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.mobile-editor-stage .ds-floating-row')).not.toBeNull()
  })
})

describe('edit bar and its sheets', () => {
  const bold = { id: 'bold', label: '굵게', onPress: noop }
  const edit: Partial<EditorShellProps> = {
    mode: 'edit',
    aiEnabled: true,
    quickActions: [bold, { id: 'unknown', label: '모름', onPress: noop }],
    formatGroups: [
      { id: 'text', title: '글자', items: [bold] },
      { id: 'insert', title: '넣기', items: [{ id: 'image', label: '그림', onPress: noop }] },
    ],
  }

  it('is one toolbar with a translated name in every language', () => {
    const names = new Set<string>()
    for (const lang of LANGS) {
      draw(edit, lang)
      const bar = byId('phone-quick-toolbar')!
      expect(bar.getAttribute('role')).toBe('toolbar')
      names.add(bar.getAttribute('aria-label') ?? '')
    }
    expect(names.has('')).toBe(false)
    expect(names.has('Quick formatting')).toBe(false)
    expect(names.size).toBeGreaterThan(15)
  })

  it('keeps the order, opens sheets as disclosures and toggles the keyboard lock', () => {
    draw(edit)
    const bar = byId('phone-quick-toolbar')!
    expect([...bar.querySelectorAll('button')].map((b) => b.dataset.testid ?? b.title)).toEqual([
      '굵게',
      '모름',
      'insert-panel-btn',
      'format-panel-btn',
      'keyboard-lock-btn',
      'phone-ai-open-btn',
    ])
    expect(bar.querySelector('[aria-label="모름"]')?.textContent).toBe('모름')
    expect(byId('format-panel-btn')?.getAttribute('aria-expanded')).toBe('false')
    click('format-panel-btn')
    expect(byId('format-panel-btn')?.getAttribute('aria-expanded')).toBe('true')
    click('insert-panel-btn')
    expect(byId('editor-format-sheet')).toBeNull()
    expect(byId('insert-panel-btn')?.getAttribute('aria-expanded')).toBe('true')
    expect(byId('editor-insert-image')?.querySelector('svg')).not.toBeNull()
    click('keyboard-lock-btn')
    expect(byId('keyboard-lock-btn')?.getAttribute('aria-pressed')).toBe('true')
  })

  it.each([
    [390, 'phone-quick-toolbar', 'insert-panel-btn'],
    [1024, 'tablet-toolbar', 'tablet-insert-panel-btn'],
  ])('at %i px a press on a button does not take the focus out of the text', (width, bar, plus) => {
    setWidth(width)
    draw(edit)
    const buttons: Element[] = [...byId(bar)!.querySelectorAll('button')]
    expect(buttons.length).toBeGreaterThan(3)
    click(plus)
    buttons.push(byId('editor-insert-image')!)
    for (const button of buttons) {
      const press = new Event('pointerdown', { bubbles: true, cancelable: true })
      act(() => {
        button.dispatchEvent(press)
      })
      expect(press.defaultPrevented, button.getAttribute('aria-label') ?? '').toBe(true)
    }
  })

  it('rides above the keyboard and offers to hide it', () => {
    vi.stubGlobal('visualViewport', {
      height: window.innerHeight - 300,
      offsetTop: 0,
      offsetLeft: 0,
      addEventListener: noop,
      removeEventListener: noop,
    })
    draw(edit)
    resized(390)
    expect(byId('hide-keyboard-btn')).not.toBeNull()
    expect(byId('phone-quick-toolbar')?.classList).toContain('ds-edit-bar-above-keyboard')
  })
})

describe('quick action states', () => {
  const tools: EditorQuickActionItem[] = [
    { id: 'pen', label: 'Pen', icon: <svg />, pressed: true, testId: 'own-pen', onPress: noop },
    { id: 'cells', label: 'Cells', icon: <svg />, showLabel: true, expanded: false, onPress: noop },
    { id: 'bold', label: 'Bold', icon: <svg />, onPress: noop },
  ]

  it('the edit bar says what is on and what is open, and shows the names asked for', () => {
    draw({ mode: 'edit', quickActions: tools })
    // by accessible name: an icon-only toggle carries it as hidden text, not aria-label
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
      )!
    expect(button('Pen').getAttribute('aria-pressed')).toBe('true')
    expect(button('Pen').getAttribute('data-testid')).toBe('own-pen')
    expect(button('Cells').getAttribute('aria-expanded')).toBe('false')
    expect(button('Cells').textContent).toBe('Cells')
    expect(button('Bold').hasAttribute('aria-pressed')).toBe(false)
    expect(button('Bold').textContent).toBe('')
  })

  it('an open sheet is what its button controls', () => {
    draw({ mode: 'edit', formatGroups: [{ id: 'text', title: 'Text', items: tools }] })
    const opener = host.querySelector<HTMLElement>('[data-testid="format-panel-btn"]')!
    expect(opener.hasAttribute('aria-controls')).toBe(false)
    act(() => opener.click())
    const sheet = document.getElementById(opener.getAttribute('aria-controls') ?? '')
    expect(sheet?.getAttribute('role')).toBe('dialog')
    expect(sheet?.querySelector('[aria-pressed="true"]')?.textContent).toBe('Pen')
  })
})

describe('more sheet', () => {
  const open = () => {
    draw({
      docFormat: 'hwp',
      onExportPdf: noop,
      onPrint: noop,
      moreItems: [
        { id: 'docCheck', label: '문서 점검', onPress: noop },
        { id: 'somethingNew', label: '새 줄', onPress: noop },
        { id: 'webExportDocx', label: '워드로 저장', section: 'file', onPress: noop },
        { id: 'own', label: '자기 아이콘', icon: <svg data-testid="own-icon" />, onPress: noop },
      ],
      morePairs: [
        {
          id: 'hwpView',
          label: '화면 보기',
          actions: [
            { id: 'pageView', label: '쪽 보기', active: true, onPress: noop },
            { id: 'flowView', label: '읽기 보기', active: false, onPress: noop },
          ],
        },
      ],
    })
    click('editor-more-btn')
  }

  it('every row has exactly one icon and keeps its name, id and order', () => {
    open()
    const rows = [
      ...byId('editor-more-sheet')!.querySelectorAll<HTMLElement>('.mobile-menu-row-btn'),
    ]
    expect(rows.map((row) => row.dataset.testid)).toEqual([
      'editor-more-docCheck',
      'editor-more-somethingNew',
      'editor-more-own',
      'editor-fit-width-btn',
      'editor-save-as-btn',
      'editor-sheet-share-btn',
      'editor-export-pdf-btn',
      'editor-print-btn',
      'editor-more-webExportDocx',
      'editor-backups-btn',
    ])
    for (const row of rows) {
      expect(row.querySelectorAll('.ds-action-icon > svg'), row.textContent ?? '').toHaveLength(1)
    }
    expect(byId('own-icon')?.closest('[data-testid="editor-more-own"]')).not.toBeNull()
    expect(byId('editor-more-docCheck')?.textContent).toBe('문서 점검')
  })

  it('a pair is a named group of two toggles', () => {
    open()
    const group = byId('more-pair-hwpView')!.querySelector('[role="group"]')!
    expect(group.getAttribute('aria-label')).toBe('화면 보기')
    expect(byId('more-pair-hwpView-pageView')?.getAttribute('aria-pressed')).toBe('true')
    expect(byId('more-pair-hwpView-flowView')?.getAttribute('aria-pressed')).toBe('false')
    expect(byId('more-pair-hwpView-flowView')?.querySelector('svg')).not.toBeNull()
  })
})

describe('shell styles', () => {
  it('leave the elevation and the safe area to the tokens and the tools to the parts', () => {
    for (const name of ['shell.css', 'appbar.css']) {
      expect(shellSource(name), name).not.toMatch(/box-shadow: var\(--shadow/)
      expect(shellSource(name), name).not.toMatch(/env\(/)
    }
    expect(shellSource('shell.css')).not.toMatch(/mobile-view-fab-bar|mobile-fab-mini/)
  })

  it('leave the place of the page pill to the parts', () => {
    expect(shellSource('shell.css')).not.toMatch(/page-chip|page-number|mobile-fab-pill/)
  })
})
