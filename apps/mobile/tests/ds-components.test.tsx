// Design system parts (src/renderer/ds): states, accessibility attributes, the icon size
// table against the tokens, and what ds/ may import (docs/plans/mobile-v1/DSN.md).
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ActionList,
  ActionTiles,
  Button,
  canShowTip,
  Chip,
  ChoiceGroup,
  DocSkeleton,
  EditBar,
  EmptyState,
  FloatingTools,
  Icon,
  ICON_SIZE,
  IconButton,
  iconPx,
  InlineNotice,
  LinearProgress,
  ListRow,
  PageIndicator,
  PageThumbGrid,
  pickTipBox,
  ScreenHeader,
  SelectionHandles,
  SelectionLayer,
  SelectionMenu,
  SettingsGroup,
  Spinner,
  Stepper,
  StickyActions,
  Swatch,
  SwitchRow,
} from '../src/renderer/ds'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const here = dirname(fileURLToPath(import.meta.url))
const dsDir = resolve(here, '../src/renderer/ds')

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function draw(node: React.ReactNode): void {
  act(() => root.render(node))
}

const dot = <circle cx="12" cy="12" r="4" />

describe('icon sizes', () => {
  it('maps size names to the table and never takes a number', () => {
    draw(<Icon size="xl">{dot}</Icon>)
    const svg = host.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe(String(ICON_SIZE.xl))
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    draw(<Icon>{dot}</Icon>)
    expect(host.querySelector('svg')?.getAttribute('width')).toBe('20')
    expect(iconPx('s')).toBe(16)
  })

  it('(f) the size table equals the --m-icon-* tokens', () => {
    const css = readFileSync(resolve(here, '../src/renderer/styles/m-tokens.css'), 'utf8')
    for (const name of ['s', 'm', 'l', 'xl'] as const) {
      const m = new RegExp(`--m-icon-${name}:\\s*(\\d+)px`).exec(css)
      expect(m, `--m-icon-${name}`).not.toBeNull()
      expect(Number(m?.[1])).toBe(ICON_SIZE[name])
    }
  })
})

describe('buttons', () => {
  it('draws the shared variants and keeps the label while busy', () => {
    draw(
      <Button variant="primary" busy busyLabel="Working">
        Save
      </Button>,
    )
    const button = host.querySelector('button')
    expect(button?.className).toContain('mobile-btn-primary')
    // busy keeps focus: aria-disabled, not disabled
    expect(button?.disabled).toBe(false)
    expect(button?.getAttribute('aria-disabled')).toBe('true')
    expect(button?.getAttribute('aria-busy')).toBe('true')
    expect(host.querySelector('.ds-btn-label')?.textContent).toBe('Save')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Working')
  })

  it('a danger button speaks its own label and a disabled one cannot be pressed', () => {
    const onClick = vi.fn()
    draw(
      <Button variant="danger" disabled onClick={onClick}>
        Delete
      </Button>,
    )
    const button = host.querySelector('button')
    expect(button?.className).toContain('mobile-btn-danger-text')
    act(() => button?.click())
    expect(onClick).not.toHaveBeenCalled()
  })

  it('an icon button needs a name and shows its toggle state', () => {
    draw(<IconButton label="Bold" icon={<Icon>{dot}</Icon>} pressed />)
    const button = host.querySelector('button')
    expect(button?.hasAttribute('aria-label')).toBe(false)
    expect(button?.getAttribute('aria-pressed')).toBe('true')
    expect(button?.querySelector('.mobile-sr-only')?.textContent).toBe('Bold')
    draw(<IconButton label="Share" icon={<Icon>{dot}</Icon>} />)
    expect(host.querySelector('button')?.hasAttribute('aria-pressed')).toBe(false)
    // a plain icon button keeps aria-label and adds no text (notices read their text alone)
    expect(host.querySelector('button')?.getAttribute('aria-label')).toBe('Share')
    expect(host.querySelector('button')?.querySelector('.mobile-sr-only')).toBeNull()
  })

  it('a chip draws the home chip look with its pressed state', () => {
    draw(<Chip selected>All</Chip>)
    const chip = host.querySelector('button')
    expect(chip?.className).toContain('home-frame-chip')
    expect(chip?.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('button states', () => {
  it('a text toggle says whether it is on, and a plain button says nothing', () => {
    draw(
      <>
        <Button pressed>On</Button>
        <Button pressed={false}>Off</Button>
        <Button>Plain</Button>
      </>,
    )
    expect(
      [...host.querySelectorAll('button')].map((button) => button.getAttribute('aria-pressed')),
    ).toEqual(['true', 'false', null])
  })

  it('hands out its element, so a dialog can focus it', () => {
    const ref = { current: null as HTMLButtonElement | null }
    draw(<Button ref={ref}>Cancel</Button>)
    act(() => ref.current?.focus())
    expect(document.activeElement).toBe(host.querySelector('button'))
  })
})

describe('choices', () => {
  it('the grid takes a tile width, the other layouts keep theirs', () => {
    const group = (props: object) => (
      <ChoiceGroup
        label="Size"
        options={[{ value: 'a', label: 'A' }]}
        value="a"
        onChange={() => {}}
        testId="g"
        {...props}
      />
    )
    const classes = () => host.querySelector('[data-testid="g"]')?.className
    draw(group({}))
    expect(classes()).toBe('ds-choice-group ds-choice-group-grid')
    draw(group({ tiles: 'list' }))
    expect(classes()).toBe('ds-choice-group ds-choice-group-grid ds-choice-group-list')
    draw(group({ tiles: 'list', layout: 'row' }))
    expect(classes()).toBe('ds-choice-group ds-choice-group-row')
  })

  it('a swatch can write its name and takes a test id', () => {
    draw(<Swatch label="Black" color="black" selected={false} onSelect={() => {}} testId="s" />)
    expect(host.querySelector('[data-testid="s"]')?.textContent).toBe('')
    draw(
      <Swatch
        label="Black"
        color="black"
        selected={false}
        onSelect={() => {}}
        showLabel
        testId="s"
      />,
    )
    const swatch = host.querySelector('[data-testid="s"]')
    expect(swatch?.textContent).toBe('Black')
    expect(swatch?.getAttribute('aria-label')).toBe('Black')
  })

  it('is a radio group whose arrow keys move the choice and skip disabled tiles', () => {
    const onChange = vi.fn()
    draw(
      <ChoiceGroup
        label="Line spacing"
        value="a"
        onChange={onChange}
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B', disabled: true },
          { value: 'c', label: 'C' },
        ]}
      />,
    )
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe(
      'Line spacing',
    )
    const radios = host.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    expect(radios[0].getAttribute('aria-checked')).toBe('true')
    expect(radios[0].className).toContain('mobile-choice-btn')
    expect(radios[0].tabIndex).toBe(0)
    expect(radios[2].tabIndex).toBe(-1)
    act(() => {
      radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(onChange).toHaveBeenLastCalledWith('c')
    act(() => radios[1].click())
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('a manual choice moves only the focus with the arrow keys, and is chosen by a press', () => {
    const onChange = vi.fn()
    draw(
      <ChoiceGroup
        label="Size"
        activation="manual"
        value="a"
        onChange={onChange}
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B', disabled: true },
          { value: 'c', label: 'C' },
          { value: 'd', label: 'D' },
        ]}
      />,
    )
    const radios = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    const stops = () => radios.map((radio) => radio.tabIndex)
    const arrow = (key: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      })
    expect(stops()).toEqual([0, -1, -1, -1])
    act(() => radios[0].focus())
    arrow('ArrowRight')
    arrow('ArrowDown')
    expect(document.activeElement).toBe(radios[3])
    // the tab stop is where the focus is, the checked one is still the value
    expect(stops()).toEqual([-1, -1, -1, 0])
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ])
    arrow('ArrowLeft')
    expect(document.activeElement).toBe(radios[2])
    expect(onChange).not.toHaveBeenCalled()
    act(() => radios[2].click())
    expect(onChange).toHaveBeenCalledExactlyOnceWith('c')
    // leaving the group puts the tab stop back on the value
    act(() => radios[2].blur())
    expect(stops()).toEqual([0, -1, -1, -1])
  })

  it('a pair is two toggle buttons that can be pressed again', () => {
    const onChange = vi.fn()
    draw(
      <ChoiceGroup
        label="View"
        layout="pair"
        value="page"
        onChange={onChange}
        testId="pair"
        options={[
          { value: 'page', label: 'Page', testId: 'pair-page' },
          { value: 'flow', label: 'Read', testId: 'pair-flow' },
        ]}
      />,
    )
    const group = host.querySelector('[data-testid="pair"]')
    expect(group?.getAttribute('role')).toBe('group')
    expect(group?.className).toContain('ds-choice-group-pair')
    const page = host.querySelector<HTMLButtonElement>('[data-testid="pair-page"]')
    const flow = host.querySelector<HTMLButtonElement>('[data-testid="pair-flow"]')
    expect(page?.getAttribute('aria-pressed')).toBe('true')
    expect(flow?.getAttribute('aria-pressed')).toBe('false')
    expect(flow?.hasAttribute('role')).toBe(false)
    // plain toggle buttons: both in the tab order, arrow keys move nothing
    expect([page?.tabIndex, flow?.tabIndex]).toEqual([0, 0])
    act(() => {
      page?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(onChange).not.toHaveBeenCalled()
    act(() => page?.click())
    expect(onChange).toHaveBeenCalledWith('page')
  })

  it('a swatch is named and pressed, and keeps the document color as its face', () => {
    const onSelect = vi.fn()
    draw(<Swatch label="Black" color="black" selected onSelect={onSelect} />)
    const swatch = host.querySelector('button')
    expect(swatch?.getAttribute('aria-label')).toBe('Black')
    expect(swatch?.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector<HTMLElement>('.ds-swatch-face')?.style.background).toBe('black')
    act(() => swatch?.click())
    expect(onSelect).toHaveBeenCalled()
  })
})

describe('rows and groups', () => {
  it('a switch row is a whole-row label around a switch', () => {
    const onChange = vi.fn()
    draw(
      <SwitchRow
        title="Keep screen on"
        hint="While reading"
        checked={false}
        onChange={onChange}
        testId="sw"
      />,
    )
    const row = host.querySelector('label.mobile-set-row')
    const input = host.querySelector<HTMLInputElement>('[data-testid="sw"]')
    expect(row).not.toBeNull()
    expect(input?.type).toBe('checkbox')
    expect(input?.getAttribute('role')).toBe('switch')
    expect(input?.className).toBe('mobile-switch')
    act(() => (row as HTMLLabelElement).click())
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('a disabled switch cannot be turned', () => {
    const onChange = vi.fn()
    draw(<SwitchRow title="X" checked={false} onChange={onChange} disabled testId="sw" />)
    // newer Android WebViews do not take the name from the surrounding label
    expect(document.querySelector('[data-testid="sw"]')?.getAttribute('aria-label')).toBe('X')
    act(() => host.querySelector<HTMLInputElement>('[data-testid="sw"]')?.click())
    expect(onChange).not.toHaveBeenCalled()
  })

  it('a settings group keeps the markup the settings tests read', () => {
    draw(
      <SettingsGroup title="Storage" note="Kept on this device">
        <SwitchRow title="A" checked onChange={() => {}} />
        <SwitchRow title="B" checked={false} onChange={() => {}} />
      </SettingsGroup>,
    )
    expect(host.querySelector('h2.mobile-section-heading')?.textContent).toBe('Storage')
    expect(
      host.querySelector('.mobile-set-card')?.querySelectorAll(':scope > .mobile-set-row'),
    ).toHaveLength(2)
    expect(host.querySelector('.ds-settings-note')?.textContent).toBe('Kept on this device')
  })

  it('a settings list row keeps the settings card markup', () => {
    draw(
      <SettingsGroup title="Help">
        <ListRow title="Open files" variant="settings" onPress={() => {}} />
      </SettingsGroup>,
    )
    expect(
      host.querySelector('.mobile-set-card')?.querySelectorAll(':scope > .mobile-set-row'),
    ).toHaveLength(1)
  })

  it('a busy button ignores presses', () => {
    const onClick = vi.fn()
    draw(
      <Button busy onClick={onClick}>
        Save
      </Button>,
    )
    act(() => host.querySelector('button')?.click())
    expect(onClick).not.toHaveBeenCalled()
  })

  it('list rows take the two heights and mark selected, current and danger', () => {
    const onPress = vi.fn()
    draw(
      <>
        <ListRow title="One" onPress={onPress} selected testId="one" />
        <ListRow title="Two" subtitle="PDF · today" current testId="two" />
        <ListRow title="Delete" danger onPress={() => {}} disabled testId="three" />
      </>,
    )
    const one = host.querySelector('[data-testid="one"]') as HTMLButtonElement
    expect(one.className).toContain('ds-list-row-one')
    expect(one.getAttribute('aria-pressed')).toBe('true')
    act(() => one.click())
    expect(onPress).toHaveBeenCalled()
    const two = host.querySelector('[data-testid="two"]')
    expect(two?.tagName).toBe('DIV')
    expect(two?.className).toContain('ds-list-row-two')
    expect(two?.getAttribute('aria-current')).toBe('true')
    const three = host.querySelector('[data-testid="three"]') as HTMLButtonElement
    expect(three.className).toContain('ds-list-row-danger')
    expect(three.disabled).toBe(true)
  })

  it('(d) an action list draws menu items and never a row without an icon', () => {
    const onSelect = vi.fn()
    draw(
      <ActionList
        items={[
          { id: 'share', label: 'Share', icon: <Icon>{dot}</Icon>, onSelect },
          { id: 'check', label: 'Check', icon: null, onSelect },
          { id: 'del', label: 'Delete', icon: <Icon>{dot}</Icon>, onSelect, danger: true },
        ]}
      />,
    )
    const items = host.querySelectorAll('.mobile-menu-row-btn')
    expect(items).toHaveLength(2)
    expect(host.querySelector('[data-testid="ds-action-check"]')).toBeNull()
    expect(items[0].className).toContain('mobile-menu-row-btn')
    expect(items[1].className).toContain('ds-action-danger')
    act(() => (items[0] as HTMLButtonElement).click())
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

describe('row details', () => {
  it('an indented row starts further in, a first-level row does not', () => {
    draw(
      <>
        <ListRow title="Part" indent={0} testId="part" onPress={() => {}} />
        <ListRow title="Chapter" indent={2} testId="chapter" onPress={() => {}} />
      </>,
    )
    const row = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
    expect(row('part').className).not.toContain('ds-list-row-indented')
    expect(row('chapter').className).toContain('ds-list-row-indented')
    expect(row('chapter').style.getPropertyValue('--ds-row-indent')).toBe('2')
  })

  it('an action takes its own test id, and an empty list draws nothing', () => {
    const icon = <Icon>{dot}</Icon>
    draw(
      <ActionList
        items={[
          { id: 'a', label: 'A', icon, onSelect: () => {}, testId: 'own' },
          { id: 'b', label: 'B', icon, onSelect: () => {} },
        ]}
      />,
    )
    expect([...host.querySelectorAll('button')].map((b) => b.dataset.testid)).toEqual([
      'own',
      'ds-action-b',
    ])
    draw(<ActionList items={[]} />)
    expect(host.childElementCount).toBe(0)
  })

  it('tiles say on/off and open/closed, and a press keeps the text focus', () => {
    const onPress = vi.fn()
    draw(
      <ActionTiles
        items={[
          { id: 'bold', label: 'Bold', icon: <Icon>{dot}</Icon>, onPress, pressed: true },
          { id: 'table', label: 'Table', onPress, expanded: false, testId: 'table' },
        ]}
      />,
    )
    const [bold, table] = [...host.querySelectorAll('button')]
    expect(bold.getAttribute('aria-pressed')).toBe('true')
    expect(bold.hasAttribute('aria-expanded')).toBe(false)
    expect(table.getAttribute('aria-expanded')).toBe('false')
    expect(table.dataset.testid).toBe('table')
    const press = new Event('pointerdown', { bubbles: true, cancelable: true })
    act(() => void bold.dispatchEvent(press))
    expect(press.defaultPrevented).toBe(true)
    act(() => bold.click())
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})

describe('screen parts', () => {
  it('screen header, empty state and sticky actions', () => {
    draw(
      <>
        <ScreenHeader
          title="Tools"
          description="Pick a tool"
          actions={<button type="button">x</button>}
        />
        <EmptyState
          icon={<Icon size="xl">{dot}</Icon>}
          title="No folders"
          body="Link one"
          action={<Button variant="primary">Link</Button>}
          testId="empty"
        />
        <EmptyState icon={<Icon size="xl">{dot}</Icon>} title="Nothing" plain testId="plain" />
        <StickyActions testId="sticky">
          <Button variant="primary" wide>
            Next
          </Button>
        </StickyActions>
      </>,
    )
    expect(host.querySelector('h1.ds-screen-title')?.textContent).toBe('Tools')
    expect(host.querySelector('[data-testid="empty"]')?.className).toBe('mobile-empty-state')
    expect(host.querySelector('[data-testid="empty"] h2')?.textContent).toBe('No folders')
    expect(host.querySelector('[data-testid="plain"]')?.className).toContain('ds-empty-plain')
    expect(host.querySelector('[data-testid="sticky"] .ds-btn-wide')).not.toBeNull()
  })

  it('notice, floating tools and page indicator', () => {
    draw(
      <>
        <InlineNotice
          message="Read only"
          action={<button type="button">Copy</button>}
          tone="warning"
        />
        <FloatingTools label="View tools" dimmed>
          <IconButton label="Fit" icon={<Icon>{dot}</Icon>} round />
        </FloatingTools>
        <PageIndicator text="3 / 12" label="Page 3 of 12" />
      </>,
    )
    expect(host.querySelector('.ds-inline-notice')?.getAttribute('role')).toBe('status')
    const tools = host.querySelector('[role="toolbar"]')
    expect(tools?.getAttribute('aria-label')).toBe('View tools')
    expect(tools?.className).toContain('ds-floating-dimmed')
    expect(host.querySelector('.ds-icon-btn-round')).not.toBeNull()
    const centre = host.querySelector('.ds-page-indicator-centre')
    expect(centre?.textContent).toBe('3 / 12')
    expect(centre?.getAttribute('aria-label')).toBe('Page 3 of 12')
  })
})

const barIcon = <Icon>{dot}</Icon>

describe('edit bar', () => {
  const press = (el: Element): boolean => {
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    act(() => {
      el.dispatchEvent(event)
    })
    return event.defaultPrevented
  }

  it('draws buttons, toggles, disclosures, separators and custom slots', () => {
    const onPress = vi.fn()
    draw(
      <EditBar
        label="Editing tools"
        testId="bar"
        items={[
          { id: 'undo', label: 'Undo', icon: barIcon, onPress, disabled: true },
          { id: 'sep', kind: 'separator' },
          { id: 'bold', kind: 'toggle', label: 'Bold', icon: barIcon, pressed: true, onPress },
          { id: 'size', kind: 'custom', content: <input aria-label="Formula" /> },
          { id: 'plain', label: 'Plain', icon: null, onPress, testId: 'plain' },
        ]}
        trailing={[
          {
            id: 'fmt',
            kind: 'disclosure',
            label: 'Format',
            icon: barIcon,
            expanded: false,
            onPress,
          },
          { id: 'ai', label: 'AI', icon: barIcon, tone: 'ai', onPress },
        ]}
      />,
    )
    const bar = host.querySelector('[data-testid="bar"]') as HTMLElement
    expect(bar.getAttribute('role')).toBe('toolbar')
    expect(bar.getAttribute('aria-label')).toBe('Editing tools')
    const named = (name: string) => bar.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)
    expect(named('Undo')?.disabled).toBe(true)
    expect(named('Undo')?.hasAttribute('aria-pressed')).toBe(false)
    const bold = bar.querySelector<HTMLButtonElement>('[data-item="bold"]')
    expect(bold?.hasAttribute('aria-label')).toBe(false)
    expect(bold?.getAttribute('aria-pressed')).toBe('true')
    expect(bold?.querySelector('.mobile-sr-only')?.textContent).toBe('Bold')
    expect(named('Format')?.getAttribute('aria-expanded')).toBe('false')
    expect(named('Format')?.hasAttribute('aria-pressed')).toBe(false)
    expect(bar.querySelector('[role="separator"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="plain"]')?.textContent).toBe('Plain')
    // the moving part holds the items, the end keeps its place
    expect(bold?.closest('.ds-edit-bar-scroll')).not.toBeNull()
    expect(named('Format')?.closest('.ds-edit-bar-scroll')).toBeNull()
    act(() => bold?.click())
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('uses the visible label once when an edit bar toggle shows text', () => {
    draw(
      <EditBar
        label="Editing tools"
        items={[
          {
            id: 'bold',
            kind: 'toggle',
            label: 'Bold',
            text: 'B',
            icon: barIcon,
            showLabel: true,
            pressed: false,
            onPress: () => {},
          },
        ]}
      />,
    )
    const button = host.querySelector('button')
    expect(button?.getAttribute('aria-label')).toBe('Bold')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
    expect(button?.querySelector('.ds-edit-bar-label')?.textContent).toBe('B')
    expect(button?.querySelector('.mobile-sr-only')).toBeNull()
  })

  it.each([
    ['ltr', 1, 'right'],
    ['rtl', -1, 'left'],
  ] as const)('fades only with more content toward the fixed buttons in %s', (dir, sign, edge) => {
    const items = [{ id: 'bold', label: 'Bold', icon: barIcon, onPress: () => {} }]
    const fixed = [{ id: 'format', label: 'Format', icon: barIcon, onPress: () => {} }]
    draw(<EditBar label="Editing tools" items={items} trailing={fixed} />)
    const scroll = host.querySelector<HTMLDivElement>('.ds-edit-bar-scroll')!
    scroll.style.direction = dir
    Object.defineProperties(scroll, {
      scrollWidth: { value: 200, writable: true },
      clientWidth: { value: 100 },
    })

    const scrollTo = (offset: number) => {
      scroll.scrollLeft = sign * offset
      scroll.dispatchEvent(new Event('scroll'))
    }
    scrollTo(0)
    expect(scroll.dataset.scrollFade).toBe(edge)
    scrollTo(99.5)
    expect(scroll.dataset.scrollFade).toBeUndefined()
    scrollTo(50)
    expect(scroll.dataset.scrollFade).toBe(edge)
    Object.defineProperty(scroll, 'scrollWidth', { value: 100 })
    scrollTo(0)
    expect(scroll.dataset.scrollFade).toBeUndefined()
    Object.defineProperty(scroll, 'scrollWidth', { value: 200 })
    scrollTo(0)
    draw(<EditBar label="Editing tools" items={items} />)
    expect(scroll.dataset.scrollFade).toBeUndefined()
  })

  it('keeps its scroll observers across renders and tracks added and removed items', async () => {
    const observe = vi.fn()
    const unobserve = vi.fn()
    const disconnect = vi.fn()
    const resizeObserver = vi.fn(
      class {
        observe = observe
        unobserve = unobserve
        disconnect = disconnect
      },
    )
    vi.stubGlobal('ResizeObserver', resizeObserver)

    const bold = { id: 'bold', label: 'Bold', icon: barIcon, onPress: () => {} }
    const italic = { id: 'italic', label: 'Italic', icon: barIcon, onPress: () => {} }
    const fixed = [{ id: 'format', label: 'Format', icon: barIcon, onPress: () => {} }]
    const bar = (...items: (typeof bold)[]) => (
      <EditBar label="Editing tools" items={items} trailing={fixed} />
    )

    draw(bar(bold))
    const scroll = host.querySelector<HTMLDivElement>('.ds-edit-bar-scroll')!
    Object.defineProperties(scroll, {
      scrollWidth: { get: () => scroll.children.length * 60 },
      clientWidth: { value: 100 },
    })
    expect(observe.mock.calls).toEqual([[scroll], [scroll.firstElementChild]])
    expect(scroll.dataset.scrollFade).toBeUndefined()

    draw(bar({ ...bold, label: 'Bolder' }))
    expect(resizeObserver).toHaveBeenCalledTimes(1)
    expect(disconnect).not.toHaveBeenCalled()
    expect(observe).toHaveBeenCalledTimes(2)

    await act(async () => root.render(bar(bold, italic)))
    const added = scroll.lastElementChild!
    expect(observe).toHaveBeenLastCalledWith(added)
    expect(scroll.dataset.scrollFade).toBe('right')

    await act(async () => root.render(bar(bold)))
    expect(unobserve).toHaveBeenCalledWith(added)
    expect(scroll.dataset.scrollFade).toBeUndefined()
    expect(resizeObserver).toHaveBeenCalledTimes(1)
  })

  it('pressing a button keeps the text focus, pressing an input in a slot does not block it', () => {
    draw(
      <EditBar
        label="Editing tools"
        items={[
          { id: 'b', label: 'Bold', icon: barIcon, onPress: () => {} },
          { id: 'f', kind: 'custom', content: <input aria-label="Formula" /> },
        ]}
      />,
    )
    expect(press(host.querySelector('button svg') as Element)).toBe(true)
    expect(press(host.querySelector('input') as Element)).toBe(false)
  })
})

describe('edit bar under the header', () => {
  it('is the same toolbar with its line below', () => {
    draw(<EditBar label="Tools" items={[]} edge="top" testId="bar" />)
    expect(host.querySelector('[data-testid="bar"]')?.className).toBe('ds-edit-bar ds-edit-bar-top')
    draw(<EditBar label="Tools" items={[]} testId="bar" />)
    expect(host.querySelector('[data-testid="bar"]')?.className).toBe('ds-edit-bar')
  })
})

describe('selection parts', () => {
  it('handles pass the grab, drag and release events with their edge', () => {
    const log: string[] = []
    draw(
      <SelectionLayer testId="layer">
        <SelectionHandles
          handles={[
            { edge: 'start', x: 10, y: 20, label: 'Start', testId: 'h-start' },
            { edge: 'end', x: 90, y: 40, label: 'End', testId: 'h-end' },
          ]}
          onGrab={(_, edge) => log.push(`grab ${edge}`)}
          onDrag={(_, edge) => log.push(`drag ${edge}`)}
          onRelease={(event, edge) => log.push(`${event.type} ${edge}`)}
        />
      </SelectionLayer>,
    )
    const start = host.querySelector<HTMLElement>('[data-testid="h-start"]') as HTMLElement
    expect(start.parentElement).toBe(host.querySelector('[data-testid="layer"]'))
    expect(start.getAttribute('aria-label')).toBe('Start')
    expect(start.tabIndex).toBe(-1)
    expect([start.style.left, start.style.top]).toEqual(['10px', '20px'])
    expect(start.className).toContain('ds-selection-handle-start')
    act(() => {
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        start.dispatchEvent(new MouseEvent(type, { bubbles: true }))
      }
      start.dispatchEvent(new MouseEvent('lostpointercapture', { bubbles: true }))
    })
    expect(log).toEqual([
      'grab start',
      'drag start',
      'pointerup start',
      'pointercancel start',
      'lostpointercapture start',
    ])
  })

  it('the menu is a named toolbar at the given place and keeps the selection on press', () => {
    const onPress = vi.fn()
    const ref: { current: HTMLDivElement | null } = { current: null }
    draw(
      <SelectionMenu
        ref={ref}
        label="Selection"
        x={120}
        y={30}
        testId="menu"
        actions={[{ id: 'copy', label: 'Copy', onPress, testId: 'menu-copy' }]}
      />,
    )
    const menu = host.querySelector<HTMLElement>('[data-testid="menu"]') as HTMLElement
    expect(ref.current).toBe(menu)
    expect(menu.getAttribute('role')).toBe('toolbar')
    expect(menu.getAttribute('aria-label')).toBe('Selection')
    expect([menu.style.left, menu.style.top]).toEqual(['120px', '30px'])
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    const copy = host.querySelector<HTMLButtonElement>('[data-testid="menu-copy"]')
    act(() => {
      copy?.dispatchEvent(event)
      copy?.click()
    })
    expect(event.defaultPrevented).toBe(true)
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})

describe('stepper', () => {
  const stepper = (value: number, onChange: (next: number) => void, step = 1) => (
    <Stepper
      label="Text size"
      value={value}
      min={1}
      max={3}
      step={step}
      onChange={onChange}
      decreaseLabel="Smaller"
      increaseLabel="Bigger"
      formatValue={(n) => `${n} pt`}
      testId="step"
    />
  )
  const named = (name: string) =>
    host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`) as HTMLButtonElement

  it('names the value, steps inside its limits and turns off at them', () => {
    const onChange = vi.fn()
    draw(stepper(2, onChange))
    const group = host.querySelector('[data-testid="step"]')
    expect(group?.getAttribute('role')).toBe('group')
    expect(group?.getAttribute('aria-label')).toBe('Text size')
    expect(host.querySelector('output')?.textContent).toBe('2 pt')
    act(() => named('Smaller').click())
    act(() => named('Bigger').click())
    expect(onChange.mock.calls).toEqual([[1], [3]])
    draw(stepper(1, onChange))
    expect(named('Smaller').disabled).toBe(true)
    expect(named('Bigger').disabled).toBe(false)
    draw(stepper(3, onChange))
    expect(named('Bigger').disabled).toBe(true)
  })

  it('has no upper limit without a maximum', () => {
    const onChange = vi.fn()
    draw(
      <Stepper
        label="Rows"
        value={500}
        min={1}
        onChange={onChange}
        decreaseLabel="Smaller"
        increaseLabel="Bigger"
      />,
    )
    act(() => named('Bigger').click())
    expect(onChange).toHaveBeenCalledWith(501)
  })

  it('clamps an uneven step and keeps decimals clean', () => {
    const onChange = vi.fn()
    draw(stepper(2.5, onChange))
    act(() => named('Bigger').click())
    draw(stepper(1.1, onChange, 0.1))
    act(() => named('Bigger').click())
    expect(onChange.mock.calls).toEqual([[3], [1.2]])
  })
})

describe('page thumb grid', () => {
  it('marks only the current page and lets the caller draw the pictures', () => {
    const onPick = vi.fn()
    const onCell = vi.fn()
    const grid = (current: number | null) => (
      <PageThumbGrid
        count={3}
        current={current}
        currentValue="page"
        onPick={onPick}
        renderThumb={(index) => <img alt="" data-index={index} />}
        caption={(index) => `${index + 1}`}
        cellLabel={(index) => `Page ${index + 1}`}
        cellTestId={(index) => `thumb-${index}`}
        dimmed={(index) => index === 2}
        onCell={onCell}
        testId="grid"
      />
    )
    draw(grid(1))
    const cells = [...host.querySelectorAll<HTMLButtonElement>('button')]
    expect(cells.map((cell) => cell.getAttribute('aria-current'))).toEqual([null, 'page', null])
    expect(cells[0].getAttribute('aria-label')).toBe('Page 1')
    expect(cells[0].textContent).toBe('1')
    expect(cells[2].dataset.hidden).toBe('true')
    expect(cells[2].dataset.testid).toBe('thumb-2')
    expect(cells[1].querySelector('img')?.dataset.index).toBe('1')
    expect(onCell).toHaveBeenCalledWith(0, cells[0])
    act(() => cells[2].click())
    expect(onPick).toHaveBeenCalledWith(2)
    const calls = onCell.mock.calls.length
    draw(grid(null))
    expect(host.querySelector('[aria-current]')).toBeNull()
    expect(onCell).toHaveBeenCalledTimes(calls)
  })
})

describe('progress', () => {
  it('spinner and document placeholder wait 300 ms before showing', () => {
    vi.useFakeTimers()
    draw(
      <>
        <Spinner label="Loading" />
        <DocSkeleton label="Opening" active />
      </>,
    )
    expect(host.querySelector('[data-testid="ds-spinner"]')).toBeNull()
    expect(host.querySelector('[data-testid="ds-doc-skeleton"]')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(host.querySelector('[data-testid="ds-spinner"]')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(host.querySelector('[data-testid="ds-spinner"]')?.getAttribute('role')).toBe(
      'progressbar',
    )
    expect(host.querySelector('[data-testid="ds-doc-skeleton"]')?.getAttribute('role')).toBe(
      'status',
    )
    draw(<DocSkeleton label="Opening" active={false} />)
    expect(host.querySelector('[data-testid="ds-doc-skeleton"]')).toBeNull()
  })

  it('placeholders drawn one after another wait once, from when opening began', () => {
    vi.useFakeTimers()
    const since = Date.now()
    draw(<DocSkeleton key="code" label="Opening" active since={since} />)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    const shown = () => host.querySelector('[data-testid="ds-doc-skeleton"]') !== null
    draw(<DocSkeleton key="pages" label="Opening" active since={since} />)
    expect(shown()).toBe(false)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(shown()).toBe(true)
    // a later one is there at once: nothing blinks
    draw(<DocSkeleton key="layout" label="Opening" active since={since} />)
    expect(shown()).toBe(true)
  })

  it('a progress bar reports a known amount and flows when unknown', () => {
    draw(<LinearProgress label="Merging" value={0.42} />)
    const bar = host.querySelector('[role="progressbar"]')
    expect(bar?.getAttribute('aria-valuenow')).toBe('42')
    draw(<LinearProgress label="Merging" />)
    const flowing = host.querySelector('[role="progressbar"]')
    expect(flowing?.className).toContain('ds-progress-flowing')
    expect(flowing?.hasAttribute('aria-valuenow')).toBe(false)
  })
})

describe('tips', () => {
  const calm = {
    sheetOpen: false,
    dialogOpen: false,
    aiPanelOpen: false,
    keyboardOpen: false,
    tipShowing: false,
  }

  it('shows only when nothing else is open', () => {
    expect(canShowTip(calm)).toBe(true)
    for (const key of Object.keys(calm) as Array<keyof typeof calm>) {
      expect(canShowTip({ ...calm, [key]: true }), key).toBe(false)
    }
  })

  it('picks the first place that covers no bar, input or main button', () => {
    const bar = { left: 0, top: 780, right: 390, bottom: 844 }
    const below = { left: 100, top: 790, right: 300, bottom: 830 }
    const above = { left: 100, top: 700, right: 300, bottom: 770 }
    expect(pickTipBox([below, above], [bar])).toEqual(above)
    expect(pickTipBox([below], [bar])).toBeNull()
  })
})

describe('ds stylesheet and imports', () => {
  it('ds.css only styles ds-* classes and handles reduced motion and wrapping', () => {
    const css = readFileSync(join(dsDir, 'ds.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !/^(from|to|\d+%)$/.test(s) && !s.startsWith('@'))
    for (const selector of selectors) {
      for (const part of selector.split(',')) {
        const classes = [...part.matchAll(/\.([\w-]+)/g)].map((m) => m[1])
        const own = classes.filter((c) => c.startsWith('ds-'))
        expect(own.length, `selector "${part.trim()}" must target a ds-* class`).toBeGreaterThan(0)
      }
    }
    expect(css).toContain('prefers-reduced-motion')
    // a sheet already ends above the keyboard and the safe area
    expect(css).toMatch(/\.mobile-sheet-body \.ds-sticky-actions\s*\{[^}]*bottom:\s*0/)
    expect(css).toMatch(/button\.ds-btn\s*\{[^}]*white-space:\s*normal/)
    expect(css).toMatch(/html\[dir='rtl'\] \.ds-progress\s*\{[^}]*scaleX\(-1\)/)
    expect(css).toMatch(/\.ds-choice-group-row\s*\{[^}]*flex-wrap:\s*wrap/)
    expect(css).toMatch(/\.ds-sticky-actions\s*\{[^}]*flex-wrap:\s*wrap/)
  })

  it('(g) ds/ imports only React, its own files and the icon frame', () => {
    const allowed = [/^react(\/|$)/, /^\.\/[\w.-]+$/, /^\.\.\/components\/icons\/svgIcon$/]
    for (const name of readdirSync(dsDir)) {
      if (!/\.(ts|tsx)$/.test(name)) continue
      const source = readFileSync(join(dsDir, name), 'utf8')
      for (const m of source.matchAll(
        /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g,
      )) {
        const spec = m[1] ?? m[2]
        expect(
          allowed.some((re) => re.test(spec)),
          `${name} imports ${spec}`,
        ).toBe(true)
      }
    }
  })
})
