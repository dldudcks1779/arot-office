import { useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'

export interface ChoiceOption<T extends string> {
  readonly value: T
  readonly label: ReactNode
  /** Spoken name when the label is not plain text (an icon, a line sample). */
  readonly ariaLabel?: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly testId?: string
}

export interface ChoiceGroupProps<T extends string> {
  /** Spoken name of the group. */
  readonly label: string
  readonly options: ReadonlyArray<ChoiceOption<T>>
  readonly value: T | null
  readonly onChange: (value: T) => void
  /**
   * Tiles in a grid (default), one row of segments, or a pair of cells in a menu row. A pair
   * acts at once when pressed, so it is a group of toggle buttons instead of radios.
   */
  readonly layout?: 'grid' | 'row' | 'pair'
  /**
   * Tile width of the grid: 'narrow' puts three short names in a phone row, 'compact' is for
   * numbers, 'thirds' is always three, 'quarters' is always four (format sheets, like their
   * action tiles), 'list' is one full row for each choice.
   */
  readonly tiles?: 'normal' | 'narrow' | 'compact' | 'thirds' | 'quarters' | 'list'
  /**
   * 'auto' (default): the arrow keys choose as they move. 'manual': they move only the focus,
   * and a press, Enter or Space chooses (for a choice that changes the document).
   */
  readonly activation?: 'auto' | 'manual'
  readonly testId?: string
}

/**
 * One choice out of several (line spacing, pen shape, page number place). The chosen tile
 * gets the ring of rule 4.1; arrow keys move the choice like a radio group (not in a pair, and
 * only the focus when `activation` is 'manual').
 */
export function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  layout = 'grid',
  tiles = 'normal',
  activation = 'auto',
  testId,
}: ChoiceGroupProps<T>) {
  const radio = layout !== 'pair'
  const manual = radio && activation === 'manual'
  const [focused, setFocused] = useState<T | null>(null)
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  const current = options.findIndex((o) => o.value === value)
  const atFocus = manual ? options.findIndex((o) => o.value === focused && !o.disabled) : -1
  const focusIndex =
    atFocus >= 0
      ? atFocus
      : current >= 0 && !options[current].disabled
        ? current
        : (enabled[0] ?? -1)

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    // right and left swap in right-to-left languages (ar, he)
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft'
    const step =
      event.key === forward || event.key === 'ArrowDown'
        ? 1
        : event.key === backward || event.key === 'ArrowUp'
          ? -1
          : 0
    if (step === 0 || enabled.length === 0) return
    event.preventDefault()
    const at = enabled.indexOf(index)
    const next = enabled[(at + step + enabled.length) % enabled.length]
    if (!manual) onChange(options[next].value)
    refs.current[next]?.focus()
  }

  return (
    <div
      className={
        layout === 'grid' && tiles !== 'normal'
          ? `ds-choice-group ds-choice-group-grid ds-choice-group-${tiles}`
          : `ds-choice-group ds-choice-group-${layout}`
      }
      role={radio ? 'radiogroup' : 'group'}
      aria-label={label}
      data-testid={testId}
      onBlur={
        manual
          ? (event: FocusEvent<HTMLElement>) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null)
            }
          : undefined
      }
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(el) => {
            refs.current[index] = el
          }}
          type="button"
          role={radio ? 'radio' : undefined}
          className="mobile-choice-btn ds-choice"
          aria-checked={radio ? option.value === value : undefined}
          aria-pressed={radio ? undefined : option.value === value}
          aria-label={option.ariaLabel}
          disabled={option.disabled}
          tabIndex={!radio || index === focusIndex ? 0 : -1}
          onClick={() => onChange(option.value)}
          onFocus={manual ? () => setFocused(option.value) : undefined}
          onKeyDown={radio ? (event) => onKeyDown(event, index) : undefined}
          data-testid={option.testId}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}

export interface SwatchProps {
  /** Color name to speak ("Red"). */
  readonly label: string
  /** The document color itself (pen, highlighter, signature). It is document data, not a theme color. */
  readonly color: string
  readonly selected: boolean
  readonly onSelect: () => void
  /** Also write the name beside the color. */
  readonly showLabel?: boolean
  readonly testId?: string
}

/**
 * Color sample: always has a thin outline so a black sample stays visible on a dark
 * sheet; the chosen one gets an outer ring (rule 4.1).
 */
export function Swatch({
  label,
  color,
  selected,
  onSelect,
  showLabel = false,
  testId,
}: SwatchProps) {
  return (
    <button
      type="button"
      className={showLabel ? 'ds-swatch ds-swatch-named' : 'ds-swatch'}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      onClick={onSelect}
      data-testid={testId}
    >
      <span className="ds-swatch-face" style={{ background: color }} aria-hidden="true" />
      {showLabel && <span className="ds-swatch-label">{label}</span>}
    </button>
  )
}
