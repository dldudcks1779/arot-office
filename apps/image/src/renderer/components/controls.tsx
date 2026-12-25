import { useId, useState, type ReactElement, type ReactNode } from 'react'
import { Icon, type IconName } from './icons'

export function IconButton({
  icon,
  label,
  kbd,
  active,
  disabled,
  showLabel,
  onClick,
}: {
  icon: IconName
  label: string
  kbd?: string
  active?: boolean
  disabled?: boolean
  showLabel?: boolean
  onClick(): void
}): ReactElement {
  return (
    <button
      type="button"
      className={`im-tool${showLabel ? ' labelled' : ''}${active ? ' active' : ''}`}
      data-action={icon}
      data-tip={showLabel ? undefined : kbd ? `${label} (${kbd})` : label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
      {showLabel && <span>{label}</span>}
    </button>
  )
}

/** A slider that reports every move, and once more when it is let go. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  onDone,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange(value: number): void
  onDone?(value: number): void
}): ReactElement {
  const id = useId()
  const done = (target: EventTarget) => onDone?.(Number((target as HTMLInputElement).value))
  return (
    <div className="im-slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{`${value}${unit}`}</output>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => done(e.target)}
        onKeyUp={(e) => done(e.target)}
      />
    </div>
  )
}

/** A whole number typed by hand: takes effect on Enter or when the field is left. */
export function NumberField({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: number
  max: number
  onChange(value: number): void
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null)
  const finish = () => {
    const number = Number(typed)
    if (number >= 1) onChange(Math.min(number, max))
    setTyped(null)
  }
  return (
    <label className="im-number">
      <span>{label}</span>
      <input
        type="text"
        inputMode="numeric"
        value={typed ?? String(value)}
        onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish()
        }}
      />
    </label>
  )
}

export function PanelActions({ children }: { children: ReactNode }): ReactElement {
  return <div className="im-actions">{children}</div>
}
