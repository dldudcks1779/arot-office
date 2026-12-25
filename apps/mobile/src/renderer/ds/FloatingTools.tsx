import { useRef, type ReactNode } from 'react'
import { useFloatingRow, useToolsRegistration } from './FloatingRow'
import { Spinner } from './Progress'

export interface FloatingToolItem {
  readonly id: string
  /** Full spoken name; it stays the name when the text is short or hidden. */
  readonly label: string
  /** Text on the pill when it is shorter than the spoken name. */
  readonly shortLabel?: string
  /** An <Icon>; an item without one always shows its text. */
  readonly icon: ReactNode
  /** Text pill instead of a circle while the row has room. */
  readonly showLabel?: boolean
  readonly onPress: () => void
  readonly testId?: string
  /** 'ai': the small AI circle, never with text. */
  readonly tone?: 'default' | 'ai'
  /** Working: a turning circle replaces the icon; stays seen in the 'busy-only' state. */
  readonly busy?: boolean
  /** Spoken name of the work. */
  readonly busyLabel?: string
}

export interface FloatingToolsProps {
  /** Spoken name of the group ("View tools"). */
  readonly label: string
  readonly items?: readonly FloatingToolItem[]
  /**
   * The largest set that can appear (tools that come and go included); the row is judged by
   * it, so it must not change with the document position. Defaults to `items`.
   */
  readonly sizingItems?: readonly FloatingToolItem[]
  /** Round IconButtons of the caller, after the items. */
  readonly children?: ReactNode
  /** Faded while the document scrolls (tunable). */
  readonly dimmed?: boolean
  readonly testId?: string
}

/** The text an item shows, or null for a circle. */
function shownText(item: FloatingToolItem, labelsHidden: boolean): string | null {
  const text = item.shortLabel ?? item.label
  if (!item.icon) return text
  return item.showLabel && item.tone !== 'ai' && !labelsHidden ? text : null
}

const toolClass = (text: string | null) =>
  text === null ? 'ds-floating-tool' : 'ds-floating-tool ds-floating-tool-pill'

/** A copy of the set with the same boxes, as generated content: no text, buttons or icons. */
function MeasureStrip({
  items,
  labelsHidden,
}: {
  readonly items: readonly FloatingToolItem[]
  readonly labelsHidden: boolean
}) {
  return items.map((item) => {
    const text = shownText(item, labelsHidden)
    return (
      <span key={item.id} className={toolClass(text)} data-text={text ?? undefined}>
        {item.icon && <span className="ds-floating-tool-icon" />}
      </span>
    )
  })
}

/** Floating view tools at the end side of a document's bottom edge (circles and text pills). */
export function FloatingTools({
  label,
  items = [],
  sizingItems = items,
  children,
  dimmed = false,
  testId,
}: FloatingToolsProps) {
  const bar = useRef<HTMLDivElement | null>(null)
  const full = useRef<HTMLDivElement | null>(null)
  const compact = useRef<HTMLDivElement | null>(null)
  const { labelsHidden, toolsScroll } = useFloatingRow()
  const custom = children !== undefined && children !== null
  const setKey = custom
    ? 'custom'
    : sizingItems
        .map((item) => `${item.id}:${shownText(item, false)}:${Boolean(item.icon)}`)
        .join('|')
  const wide = useToolsRegistration(custom ? bar : full, custom ? bar : compact, setKey)
  if (wide) return null

  const classes = ['ds-floating-tools']
  if (dimmed) classes.push('ds-floating-dimmed')
  if (toolsScroll) classes.push('ds-floating-tools-scroll')
  return (
    <>
      {!custom && (
        <div className="ds-floating-measure" aria-hidden="true">
          <div ref={full} className="ds-floating-measure-full">
            <MeasureStrip items={sizingItems} labelsHidden={false} />
          </div>
          <div ref={compact} className="ds-floating-measure-compact">
            <MeasureStrip items={sizingItems} labelsHidden />
          </div>
        </div>
      )}
      {(items.length > 0 || custom) && (
        <div
          ref={bar}
          className={classes.join(' ')}
          role="toolbar"
          aria-label={label}
          data-testid={testId}
        >
          {items.map((item) => {
            const text = shownText(item, labelsHidden)
            return (
              <button
                key={item.id}
                type="button"
                className={
                  item.tone === 'ai' ? `${toolClass(text)} ds-floating-tool-ai` : toolClass(text)
                }
                onClick={item.onPress}
                aria-label={item.label}
                title={item.label}
                aria-busy={item.busy || undefined}
                data-testid={item.testId}
              >
                {item.busy ? (
                  <span className="ds-floating-tool-icon">
                    <Spinner label={item.busyLabel ?? item.label} immediate size="s" />
                  </span>
                ) : (
                  item.icon && <span className="ds-floating-tool-icon">{item.icon}</span>
                )}
                {text !== null && <span className="ds-floating-tool-text">{text}</span>}
              </button>
            )
          })}
          {children}
        </div>
      )}
    </>
  )
}
