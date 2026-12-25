import type { ReactNode } from 'react'
import { Icon } from './Icon'

export interface StepperProps {
  /** Spoken name of the value. */
  readonly label: string
  readonly value: number
  readonly min: number
  /** No upper limit when left out. */
  readonly max?: number
  readonly step?: number
  readonly onChange: (value: number) => void
  /** Spoken names of the two buttons. */
  readonly decreaseLabel: string
  readonly increaseLabel: string
  /** Shown value ("12 pt"); the number itself when left out. */
  readonly formatValue?: (value: number) => ReactNode
  readonly disabled?: boolean
  readonly testId?: string
  readonly decreaseTestId?: string
  readonly increaseTestId?: string
}

/** Minus, value, plus. Each button turns off at its limit. */
export function Stepper({
  label,
  value,
  min,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  onChange,
  decreaseLabel,
  increaseLabel,
  formatValue,
  disabled = false,
  testId,
  decreaseTestId,
  increaseTestId,
}: StepperProps) {
  // toFixed drops the binary tail of decimal steps (1.1 + 0.1)
  const move = (delta: number) =>
    onChange(Math.min(max, Math.max(min, Number((value + delta).toFixed(6)))))
  return (
    <div className="ds-stepper" role="group" aria-label={label} data-testid={testId}>
      <button
        type="button"
        className="ds-stepper-btn"
        aria-label={decreaseLabel}
        title={decreaseLabel}
        disabled={disabled || value <= min}
        onClick={() => move(-step)}
        data-testid={decreaseTestId}
      >
        <Icon size="m">
          <path d="M5 12h14" />
        </Icon>
      </button>
      <output className="ds-stepper-value" aria-live="polite">
        {formatValue ? formatValue(value) : value}
      </output>
      <button
        type="button"
        className="ds-stepper-btn"
        aria-label={increaseLabel}
        title={increaseLabel}
        disabled={disabled || value >= max}
        onClick={() => move(step)}
        data-testid={increaseTestId}
      >
        <Icon size="m">
          <path d="M12 5v14M5 12h14" />
        </Icon>
      </button>
    </div>
  )
}
