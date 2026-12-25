import type { ReactElement } from 'react'
import { MOST_NUMBER } from '../draw/annotation'
import type { NoteStyle } from '../draw/note-style'
import { useI18n } from '../i18n/locale'
import { IconButton, NumberField, Slider } from './controls'
import type { DrawTool } from './Ribbon'

/** Colours that go into the picture: they do not follow the app's theme. */
const NOTE_COLORS = [
  '#e03131',
  '#f08c00',
  '#ffd43b',
  '#2f9e44',
  '#1971c2',
  '#7048e8',
  '#000000',
  '#ffffff',
]

export function Swatches({
  label,
  value,
  noneLabel,
  onPick,
}: {
  label: string
  value: string | null
  /** given when "no colour" is a choice */
  noneLabel?: string
  onPick(color: string | null): void
}): ReactElement {
  return (
    <div className="im-field">
      <span>{label}</span>
      <div className="im-swatches" role="radiogroup" aria-label={label}>
        {noneLabel && (
          <button
            type="button"
            role="radio"
            className="im-swatch none"
            aria-checked={value === null}
            aria-label={noneLabel}
            data-tip={noneLabel}
            onClick={() => onPick(null)}
          />
        )}
        {NOTE_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            className="im-swatch"
            aria-checked={value === color}
            aria-label={color}
            style={{ background: color }}
            onClick={() => onPick(color)}
          />
        ))}
        <input
          type="color"
          aria-label={label}
          value={value ?? '#ffffff'}
          onChange={(e) => onPick(e.target.value)}
        />
      </div>
    </div>
  )
}

export function NotePanel({
  kind,
  hint,
  style,
  longestSide,
  number,
  onChange,
  onDone,
  onDelete,
}: {
  kind: DrawTool
  hint: string
  style: NoteStyle
  longestSide: number
  /** given when a number is selected */
  number?: { value: number; onChange(value: number): void }
  /** while a slider moves */
  onChange(style: NoteStyle): void
  onDone(style: NoteStyle): void
  /** given when a note is selected */
  onDelete?: () => void
}): ReactElement {
  const { t } = useI18n()
  const sizeSlider = (
    <Slider
      label={t('textSize')}
      value={style.size}
      min={8}
      max={Math.max(style.size, Math.round(longestSide / 4))}
      unit="px"
      onChange={(size) => onChange({ ...style, size })}
      onDone={(size) => onDone({ ...style, size })}
    />
  )
  return (
    <>
      <p className="im-hint">{hint}</p>
      <Swatches
        label={t('color')}
        value={style.color}
        onPick={(color) => onDone({ ...style, color: color! })}
      />
      {number && (
        <NumberField
          label={t('toolNumber')}
          value={number.value}
          max={MOST_NUMBER}
          onChange={number.onChange}
        />
      )}
      {kind === 'number' && sizeSlider}
      {kind === 'text' && (
        <>
          <Swatches
            label={t('plate')}
            value={style.plate}
            noneLabel={t('none')}
            onPick={(plate) => onDone({ ...style, plate })}
          />
          {sizeSlider}
          <label className="im-check">
            <input
              type="checkbox"
              checked={style.bold}
              onChange={(e) => onDone({ ...style, bold: e.target.checked })}
            />
            {t('bold')}
          </label>
        </>
      )}
      {kind !== 'text' && kind !== 'number' && (
        <Slider
          label={t('lineWidth')}
          value={style.width}
          min={1}
          max={Math.max(style.width, Math.round(longestSide / (kind === 'marker' ? 10 : 40)))}
          unit="px"
          onChange={(width) => onChange({ ...style, width })}
          onDone={(width) => onDone({ ...style, width })}
        />
      )}
      {onDelete && (
        <div className="im-row">
          <IconButton icon="trash" label={t('delete')} showLabel onClick={onDelete} />
        </div>
      )}
    </>
  )
}
