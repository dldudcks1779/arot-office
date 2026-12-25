// Floating row of the design system: the geometry decision (pure function), what the parts
// draw for it, and the tools / page pill accessibility contract.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FloatingRow,
  FloatingTools,
  floatingRowLayout,
  Icon,
  PageIndicator,
  useFloatingRow,
  type FloatingToolItem,
} from '../src/renderer/ds'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const dsCss = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer/ds/ds.css'),
  'utf8',
)

let host: HTMLDivElement
let root: Root
let widths: Record<string, number>

// jsdom has no layout: each measured box gets its width from this table, by class name.
beforeEach(() => {
  widths = {}
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const key = Object.keys(widths).find((name) => this.classList.contains(name))
    const width = key ? widths[key] : 0
    return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0 } as DOMRect
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const draw = (node: React.ReactNode) => act(() => root.render(node))
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const icon = (
  <Icon size="m">
    <circle cx="12" cy="12" r="4" />
  </Icon>
)

describe('a hidden row that scrolls sideways', () => {
  it('lets touches through while hidden and while only AI is left', () => {
    const rule = /([^{}]*\.ds-floating-tools-scroll)\s*\{\s*pointer-events: none;\s*\}/.exec(dsCss)
    expect(rule?.[1]).toContain("[data-visibility='hidden']")
    expect(rule?.[1]).toContain("[data-visibility='busy-only']")
  })
})

describe('floatingRowLayout', () => {
  const base = {
    row: 'shared' as const,
    available: 328,
    labelledTools: 200,
    compactTools: 104,
    pillMax: 120,
    gap: 8,
  }

  it('keeps one row when the pill and the labelled tools fit, exactly included', () => {
    expect(floatingRowLayout(base)).toEqual({
      pillRaised: false,
      labelsHidden: false,
      toolsScroll: false,
      reservedRows: 1,
    })
  })

  it('raises only the pill one pixel past the limit and keeps the labels', () => {
    expect(floatingRowLayout({ ...base, pillMax: 121 })).toMatchObject({
      pillRaised: true,
      labelsHidden: false,
      reservedRows: 2,
    })
    expect(floatingRowLayout({ ...base, gap: 9 }).pillRaised).toBe(true)
  })

  it('hides labels only when the tools alone do not fit', () => {
    expect(floatingRowLayout({ ...base, labelledTools: 328 })).toMatchObject({
      pillRaised: true,
      labelsHidden: false,
    })
    expect(floatingRowLayout({ ...base, labelledTools: 329 })).toMatchObject({
      pillRaised: true,
      labelsHidden: true,
      toolsScroll: false,
      reservedRows: 2,
    })
  })

  it('tools that overflow even without labels stay on one row', () => {
    expect(
      floatingRowLayout({ ...base, labelledTools: 500, compactTools: 329, pillMax: 0 }),
    ).toEqual({ pillRaised: false, labelsHidden: true, toolsScroll: true, reservedRows: 1 })
  })

  it('reserves nothing without parts and one row for a pill or tools alone', () => {
    const empty = { ...base, labelledTools: 0, compactTools: 0 }
    expect(floatingRowLayout({ ...empty, pillMax: 0 }).reservedRows).toBe(0)
    expect(floatingRowLayout(empty)).toMatchObject({ pillRaised: false, reservedRows: 1 })
    // a pill wider than the area is clamped by its own style, there is nothing to rise above
    expect(floatingRowLayout({ ...empty, pillMax: 900 })).toMatchObject({
      pillRaised: false,
      reservedRows: 1,
    })
    expect(floatingRowLayout({ ...base, pillMax: 0 }).reservedRows).toBe(1)
  })

  it('an own-row pill is never raised and reserves only the tools row', () => {
    const own = { ...base, row: 'own' as const, pillMax: 300 }
    expect(floatingRowLayout(own)).toMatchObject({ pillRaised: false, reservedRows: 1 })
    expect(floatingRowLayout({ ...own, labelledTools: 329 }).labelsHidden).toBe(true)
    expect(floatingRowLayout({ ...own, labelledTools: 0, compactTools: 0 }).reservedRows).toBe(0)
  })

  it('an area not measured yet changes nothing but still reserves the row', () => {
    expect(floatingRowLayout({ ...base, available: 0 })).toEqual({
      pillRaised: false,
      labelsHidden: false,
      toolsScroll: false,
      reservedRows: 1,
    })
  })

  // Window widths of the spec, less the 16px inset on both sides. The same tools in a short
  // and a long language, with AI on (one more circle: 48 + 8) and off.
  it.each([
    // width, labelled, compact, pill raised, labels hidden
    [360, 160, 104, false, false],
    [360, 216, 160, true, false],
    [360, 330, 160, true, true],
    [390, 216, 160, false, false],
    [390, 330, 160, true, false],
    [390, 386, 216, true, true],
    [820, 386, 216, false, false],
  ])('at %i px with %i/%i px of tools', (width, labelledTools, compactTools, raised, hidden) => {
    expect(
      floatingRowLayout({ ...base, available: width - 32, labelledTools, compactTools }),
    ).toMatchObject({ pillRaised: raised, labelsHidden: hidden })
  })
})

const read: FloatingToolItem = {
  id: 'read',
  label: 'Reading view',
  shortLabel: 'Read',
  icon,
  showLabel: true,
  onPress: () => {},
  testId: 'view-tool-read',
}
const fit: FloatingToolItem = { id: 'fit', label: 'Fit width', icon, onPress: () => {} }

describe('FloatingTools', () => {
  it('shows the short text but speaks the full label', () => {
    draw(<FloatingTools label="View tools" items={[read, fit]} />)
    const bar = host.querySelector('[role="toolbar"]')
    expect(bar?.getAttribute('aria-label')).toBe('View tools')
    expect(byId('view-tool-read')?.getAttribute('aria-label')).toBe('Reading view')
    expect(byId('view-tool-read')?.textContent).toBe('Read')
    const buttons = host.querySelectorAll('button')
    expect(buttons).toHaveLength(2)
    expect(buttons[1].getAttribute('aria-label')).toBe('Fit width')
    expect(buttons[1].textContent).toBe('')
  })

  it('presses, and an AI item is a small circle without text that can report work', () => {
    const onPress = vi.fn()
    const ai: FloatingToolItem = {
      id: 'ai',
      label: 'AI assistant',
      icon,
      showLabel: true,
      tone: 'ai',
      onPress,
      testId: 'phone-view-ai-btn',
    }
    draw(<FloatingTools label="View tools" items={[ai]} />)
    const button = byId('phone-view-ai-btn') as HTMLButtonElement
    expect(button.textContent).toBe('')
    expect(button.className).toContain('ds-floating-tool-ai')
    expect(button.getAttribute('aria-label')).toBe('AI assistant')
    act(() => button.click())
    expect(onPress).toHaveBeenCalledTimes(1)
    draw(<FloatingTools label="View tools" items={[{ ...ai, busy: true, busyLabel: 'Working' }]} />)
    expect(byId('phone-view-ai-btn')?.getAttribute('aria-busy')).toBe('true')
    expect(byId('phone-view-ai-btn')?.getAttribute('aria-label')).toBe('AI assistant')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Working')
  })

  it('draws no toolbar when every tool is absent', () => {
    draw(<FloatingTools label="View tools" items={[]} sizingItems={[fit]} />)
    expect(host.querySelector('[role="toolbar"]')).toBeNull()
  })

  it('a tool without an icon keeps its text when labels are hidden', () => {
    Object.assign(widths, { 'ds-floating-row-track': 100, 'ds-floating-measure-full': 200 })
    draw(
      <FloatingRow>
        <FloatingTools label="View tools" items={[{ ...read, icon: null }]} />
      </FloatingRow>,
    )
    expect(byId('view-tool-read')?.textContent).toBe('Read')
  })
})

describe('PageIndicator', () => {
  it('is a button with exactly the visible text and a separate spoken name', () => {
    const onPress = vi.fn()
    draw(
      <PageIndicator text="1 / 6" label="Page 1 of 6" onPress={onPress} testId="pdf-page-chip" />,
    )
    const centre = byId('pdf-page-chip') as HTMLButtonElement
    expect(centre.tagName).toBe('BUTTON')
    expect(centre.textContent).toBe('1 / 6')
    expect(centre.getAttribute('aria-label')).toBe('Page 1 of 6')
    expect(host.textContent).toBe('1 / 6')
    act(() => centre.click())
    expect(onPress).toHaveBeenCalled()
  })

  it('the position keeps its own direction, so numbers read the same in every language', () => {
    draw(<PageIndicator text="1 / 2" label="Page 1 of 2" />)
    expect(host.querySelector('.ds-page-indicator-text')?.getAttribute('dir')).toBe('auto')
  })

  it('takes the detail out while its text does not fit on the one line', () => {
    let wrapped = true
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const top = wrapped && this.classList.contains('ds-page-indicator-detail-text') ? 17 : 0
      return { top, bottom: top + 17, height: 17, width: 40 } as DOMRect
    })
    const pill = (text: string) => <PageIndicator text={text} detail="Chapter" label="x" />
    draw(pill('10 / 200'))
    const detail = () => host.querySelector('.ds-page-indicator-detail')!
    expect(detail().hasAttribute('data-cut')).toBe(true)
    wrapped = false
    draw(pill('1 / 2'))
    expect(detail().hasAttribute('data-cut')).toBe(false)
  })

  it('is plain named text without onPress', () => {
    draw(<PageIndicator text="3 / 12" label="Page 3 of 12" testId="where" live />)
    const centre = byId('where')
    expect(centre?.tagName).toBe('SPAN')
    expect(centre?.getAttribute('role')).toBe('img')
    expect(centre?.getAttribute('aria-label')).toBe('Page 3 of 12')
    expect(centre?.getAttribute('aria-live')).toBe('polite')
    expect(host.querySelector('button')).toBeNull()
  })

  it('previous and next are sibling buttons of the centre, never inside it', () => {
    const go = vi.fn()
    draw(
      <PageIndicator
        text="3 / 12"
        label="Slide 3 of 12"
        detail="Chapter three"
        icon={icon}
        onPress={() => {}}
        testId="pptx-position"
        previous={{ label: 'Previous', onPress: go, disabled: true, testId: 'pptx-prev' }}
        next={{ label: 'Next', onPress: go, testId: 'pptx-next' }}
      />,
    )
    const centre = byId('pptx-position') as HTMLElement
    expect(centre.querySelector('button')).toBeNull()
    expect(byId('pptx-prev')?.parentElement).toBe(centre.parentElement)
    expect((byId('pptx-prev') as HTMLButtonElement).disabled).toBe(true)
    expect(byId('pptx-next')?.getAttribute('aria-label')).toBe('Next')
    expect(centre.querySelector('.ds-page-indicator-detail')?.textContent).toBe('Chapter three')
    expect(centre.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    act(() => byId('pptx-next')?.click())
    expect(go).toHaveBeenCalledTimes(1)
  })

  it('a physical pair keeps its sides in every language, an inline pair follows the language', () => {
    const steps = {
      previous: { label: 'Left', onPress: () => {} },
      next: { label: 'Right', onPress: () => {} },
    }
    draw(<PageIndicator text="1" label="1" {...steps} steps="physical" />)
    expect(host.querySelector('.ds-page-indicator-physical')).not.toBeNull()
    draw(<PageIndicator text="1" label="1" {...steps} />)
    expect(host.querySelector('.ds-page-indicator-physical')).toBeNull()
  })

  it('keeps its maximum width whatever the text is', () => {
    draw(<PageIndicator text="1" label="1" maxInlineSize="9rem" />)
    const style = () => host.querySelector<HTMLElement>('.ds-page-indicator')?.style.cssText
    const before = style()
    draw(<PageIndicator text="1234567 / 1234567" label="long" maxInlineSize="9rem" />)
    expect(style()).toBe(before)
    expect(before).toContain('9rem')
  })
})

function Probe() {
  const row = useFloatingRow()
  return <output data-testid="probe">{JSON.stringify(row)}</output>
}
const probe = () =>
  JSON.parse(byId('probe')?.textContent ?? '{}') as ReturnType<typeof useFloatingRow>

describe('FloatingRow', () => {
  const measure = (track: number, full: number, compact: number, pill: number) =>
    Object.assign(widths, {
      'ds-floating-row-track': track,
      'ds-floating-measure-full': full,
      'ds-floating-measure-compact': compact,
      'ds-page-indicator-sizer': pill,
    })
  const screen = (pill: React.ReactNode, props: { wide?: boolean } = {}) => (
    <FloatingRow {...props}>
      {pill}
      <Probe />
      <FloatingTools label="View tools" items={[read, fit]} />
    </FloatingRow>
  )
  const pill = (row?: 'shared' | 'own', text = '1 / 6') => (
    <PageIndicator text={text} label="x" row={row} />
  )
  const raised = () => host.querySelector('.ds-page-indicator-raised') !== null

  it('one row, raised pill, hidden labels', () => {
    measure(328, 200, 104, 120)
    draw(screen(pill()))
    expect(raised()).toBe(false)
    expect(probe()).toMatchObject({ reservedRows: 1, pillRaised: false })
    expect(byId('view-tool-read')?.textContent).toBe('Read')

    // no gap here: jsdom does not resolve the column-gap token
    measure(319, 200, 104, 120)
    draw(<div />)
    draw(screen(pill()))
    expect(raised()).toBe(true)
    expect(probe().reservedRows).toBe(2)
    expect(byId('view-tool-read')?.textContent).toBe('Read')

    measure(199, 200, 104, 120)
    draw(<div />)
    draw(screen(pill()))
    expect(raised()).toBe(true)
    expect(byId('view-tool-read')?.textContent).toBe('')
    expect(byId('view-tool-read')?.getAttribute('aria-label')).toBe('Reading view')
  })

  it('an own-row pill stays in its own line', () => {
    measure(200, 200, 104, 120)
    draw(screen(pill('own')))
    expect(raised()).toBe(false)
    expect(host.querySelector('.ds-page-indicator-own')).not.toBeNull()
    expect(probe().reservedRows).toBe(1)
  })

  it('the page text never changes the decision', () => {
    measure(328, 200, 104, 120)
    draw(screen(pill('shared')))
    const before = probe()
    draw(screen(pill('shared', 'A very long chapter name that goes on 12345 / 67890')))
    expect(probe()).toEqual(before)
    expect(raised()).toBe(false)
  })

  it('measures the largest set of tools, so a temporary tool moves nothing', () => {
    const tools = (items: FloatingToolItem[]) => (
      <FloatingRow>
        {pill()}
        <Probe />
        <FloatingTools label="View tools" items={items} sizingItems={[read, fit]} />
      </FloatingRow>
    )
    measure(300, 200, 104, 120)
    draw(tools([read]))
    const strips = () =>
      [...host.querySelectorAll('.ds-floating-measure-full > *')].map((el) =>
        el.getAttribute('data-text'),
      )
    const before = strips()
    const decided = probe()
    expect(before).toHaveLength(2)
    draw(tools([read, fit]))
    expect(strips()).toEqual(before)
    expect(probe()).toEqual(decided)
    draw(tools([]))
    expect(probe()).toEqual(decided)
  })

  it('the measuring copies hold no text, buttons, icons or test ids', () => {
    draw(screen(pill()))
    const strips = host.querySelectorAll('.ds-floating-measure')
    expect(strips.length).toBeGreaterThan(0)
    for (const strip of strips) {
      expect(strip.getAttribute('aria-hidden')).toBe('true')
      expect(strip.textContent).toBe('')
      expect(strip.querySelector('button, [data-testid], svg')).toBeNull()
    }
  })

  it('reserves nothing once the parts are gone, and only the pill row on a wide window', () => {
    measure(328, 200, 104, 120)
    draw(screen(pill()))
    draw(
      <FloatingRow>
        <Probe />
      </FloatingRow>,
    )
    expect(probe().reservedRows).toBe(0)
    draw(screen(pill(), { wide: true }))
    expect(host.querySelector('[role="toolbar"]')).toBeNull()
    expect(probe().reservedRows).toBe(1)
    draw(screen(null, { wide: true }))
    expect(probe().reservedRows).toBe(0)
  })

  it('counts unmeasured parts as present', () => {
    draw(screen(pill()))
    expect(probe().reservedRows).toBe(1)
  })

  it('takes a visibility state: hidden parts stay in the tree and stay focusable', () => {
    draw(
      <FloatingRow visibility="hidden" testId="row">
        {pill()}
        <FloatingTools label="View tools" items={[read]} />
      </FloatingRow>,
    )
    expect(byId('row')?.dataset.visibility).toBe('hidden')
    const button = byId('view-tool-read') as HTMLButtonElement
    expect(button.closest('[aria-hidden="true"], [hidden], [inert]')).toBeNull()
    expect(button.tabIndex).toBe(0)
    button.focus()
    expect(document.activeElement).toBe(button)
    // a wide window never hides
    draw(
      <FloatingRow visibility="hidden" wide testId="row">
        {null}
      </FloatingRow>,
    )
    expect(byId('row')?.dataset.visibility).toBe('shown')
  })

  it('outside a row the hook says nothing is reserved', () => {
    draw(<Probe />)
    expect(probe()).toMatchObject({ reservedRows: 0, reservedBlockSize: '0px' })
  })
})

describe('floating row stylesheet', () => {
  const css = dsCss.replace(/\/\*[\s\S]*?\*\//g, '')
  // the body of every rule whose selector list names exactly this selector
  const rule = (selector: string) =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1].split(',').some((part) => part.trim() === selector))
      .map((m) => m[2])
      .join('')

  it('uses logical sides with the physical safe area of that side', () => {
    expect(css).toMatch(/html\[dir='rtl'\] \.ds-floating-row/)
    expect(rule('.ds-page-indicator')).toContain('inset-inline-start')
    expect(rule('.ds-floating-tools')).toContain('inset-inline-end')
    expect(rule('.ds-floating-tools')).not.toMatch(/\n\s*(?:left|right):/)
  })

  it('stays under sheets and hides by fading only', () => {
    expect(rule('.ds-floating-tools')).toContain('var(--m-z-floating)')
    expect(rule('.ds-page-indicator')).toContain('var(--m-z-floating)')
    const hidden = /\[data-visibility='hidden'\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(hidden).toContain('opacity: 0')
    expect(hidden).not.toMatch(/display|visibility/)
    expect(css).toMatch(/\[data-visibility='hidden'\][^{]*:focus-visible/)
  })
})
