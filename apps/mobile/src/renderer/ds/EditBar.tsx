import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react'

interface EditBarAction {
  readonly id: string
  /** Spoken name, and the shown text when there is no icon. */
  readonly label: string
  readonly icon?: ReactNode
  /** Show the text (`text`, else the label) beside the icon. */
  readonly showLabel?: boolean
  readonly text?: string
  readonly onPress: () => void
  readonly disabled?: boolean
  readonly tone?: 'default' | 'ai'
  readonly testId?: string
}

export type EditBarItem =
  | (EditBarAction & { readonly kind?: 'button' })
  | (EditBarAction & { readonly kind: 'toggle'; readonly pressed: boolean })
  | (EditBarAction & {
      readonly kind: 'disclosure'
      readonly expanded: boolean
      /** Id of the opened element, when it is in the document. */
      readonly controls?: string
    })
  | { readonly id: string; readonly kind: 'separator' }
  /** A slot for the caller's own control (an input, a color button). */
  | { readonly id: string; readonly kind: 'custom'; readonly content: ReactNode }

export type EditBarButtonItem = Extract<EditBarItem, EditBarAction>

/** One bar button, for bars that place their own inputs between the shared buttons. */
export function EditBarButton({ item }: { readonly item: EditBarButtonItem }) {
  const { id, label, icon, showLabel = false, text, onPress, disabled, tone, testId } = item
  const shown = showLabel || !icon
  // Android exposes a name from button contents through its text field.
  const nameFromContents = item.kind === 'toggle' && !shown
  const classes = ['ds-edit-bar-btn']
  if (shown) classes.push('ds-edit-bar-btn-text')
  if (tone === 'ai') classes.push('ds-edit-bar-btn-ai')
  return (
    <button
      type="button"
      className={classes.join(' ')}
      aria-label={nameFromContents ? undefined : label}
      title={label}
      aria-pressed={item.kind === 'toggle' ? item.pressed : undefined}
      aria-expanded={item.kind === 'disclosure' ? item.expanded : undefined}
      aria-controls={item.kind === 'disclosure' ? item.controls : undefined}
      disabled={disabled}
      onClick={onPress}
      data-item={id}
      data-testid={testId}
    >
      {icon}
      {shown ? (
        <span className="ds-edit-bar-label">{text ?? label}</span>
      ) : nameFromContents ? (
        <span className="mobile-sr-only">{label}</span>
      ) : null}
    </button>
  )
}

function Items({ items }: { readonly items: readonly EditBarItem[] }) {
  return items.map((item) =>
    item.kind === 'separator' ? (
      <span
        key={item.id}
        className="ds-edit-bar-separator"
        role="separator"
        aria-orientation="vertical"
      />
    ) : item.kind === 'custom' ? (
      <span key={item.id} className="ds-edit-bar-slot">
        {item.content}
      </span>
    ) : (
      <EditBarButton key={item.id} item={item} />
    ),
  )
}

// The press must not move the focus (and the composing text) out of the document; inputs in
// a slot still take it.
function keepTextFocus(event: PointerEvent<HTMLElement>): void {
  if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
}

export interface EditBarProps {
  /** Spoken name of the bar. */
  readonly label: string
  /** The part that scrolls sideways. */
  readonly items: readonly EditBarItem[]
  /** Keeps its place at the end (insert, format, hide keyboard, AI). */
  readonly trailing?: readonly EditBarItem[]
  /** Keeps its place before the scrolling part (a formula input). */
  readonly leading?: ReactNode
  /** Sit above the on-screen keyboard (`--m-kb`). */
  readonly aboveKeyboard?: boolean
  /** 'top': under the header, with its line below (wide windows). */
  readonly edge?: 'bottom' | 'top'
  readonly testId?: string
}

export interface ActionTile {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly onPress: () => void
  readonly pressed?: boolean
  readonly expanded?: boolean
  readonly disabled?: boolean
  readonly testId?: string
}

/** Icon-over-name tiles of the format and insert sheets; a press keeps the text focus. */
export function ActionTiles({ items }: { readonly items: readonly ActionTile[] }) {
  return (
    <div className="ds-action-tiles" onPointerDown={keepTextFocus}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="ds-action-tile"
          aria-pressed={item.pressed}
          aria-expanded={item.expanded}
          disabled={item.disabled}
          onClick={item.onPress}
          data-testid={item.testId}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Editing bar at the bottom of the screen (or above the keyboard), or under the header. */
export function EditBar({
  label,
  items,
  trailing,
  leading,
  aboveKeyboard = false,
  edge = 'bottom',
  testId,
}: EditBarProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const hasTrailing = Boolean(trailing?.length)

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll || !hasTrailing) return

    const updateFade = () => {
      const rtl = getComputedStyle(scroll).direction === 'rtl'
      const offset = rtl ? -scroll.scrollLeft : scroll.scrollLeft
      // The widths are rounded to whole pixels, while scrollLeft can be fractional.
      const remaining = scroll.scrollWidth - scroll.clientWidth - Math.max(0, offset)
      if (remaining <= 1) {
        scroll.removeAttribute('data-scroll-fade')
      } else {
        const edge = rtl ? 'left' : 'right'
        if (scroll.dataset.scrollFade !== edge) scroll.dataset.scrollFade = edge
      }
    }

    updateFade()
    scroll.addEventListener('scroll', updateFade)
    const resize =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(updateFade)
    resize?.observe(scroll)
    for (const item of scroll.children) resize?.observe(item)

    const itemChanges = new MutationObserver((records) => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of removedNodes) {
          if (node instanceof Element) resize?.unobserve(node)
        }
        for (const node of addedNodes) {
          if (node instanceof Element) resize?.observe(node)
        }
      }
      updateFade()
    })
    itemChanges.observe(scroll, { childList: true })

    return () => {
      itemChanges.disconnect()
      resize?.disconnect()
      scroll.removeEventListener('scroll', updateFade)
      scroll.removeAttribute('data-scroll-fade')
    }
  }, [hasTrailing])

  const classes = ['ds-edit-bar']
  if (aboveKeyboard) classes.push('ds-edit-bar-above-keyboard')
  if (edge === 'top') classes.push('ds-edit-bar-top')
  return (
    <div
      className={classes.join(' ')}
      role="toolbar"
      aria-label={label}
      onPointerDownCapture={keepTextFocus}
      data-testid={testId}
    >
      {leading}
      <div className="ds-edit-bar-scroll" ref={scrollRef}>
        <Items items={items} />
      </div>
      {trailing && <Items items={trailing} />}
    </div>
  )
}
