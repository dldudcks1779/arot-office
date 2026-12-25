/** The side panels. One that tries values out starts over when the picture changes (its `key` does that). */
import { useState, type ReactElement, type ReactNode } from 'react'
import { Dropdown } from '@genoffice/ui'
import type { ImageCommand } from '@genoffice/image-engine'
import type { Box } from '../draw/annotation'
import { lookCommands, PLAIN_LOOK, type Look } from '../draw/look'
import type { Ratio } from '../draw/crop'
import type { ImageView } from '../engine/image-document'
import { fileSizeText } from '../file-size'
import { useI18n, type StringKey } from '../i18n/locale'
import { IconButton, NumberField, PanelActions, Slider } from './controls'
import { Dimensions } from './Dimensions'

/** The longest side a canvas can draw without falling back to slow software. */
const MAX_SIDE = 16384
/** The engine's own first guess, so the panel starts where the AI and the other editors do. */
const CUTOUT_TOLERANCE = 30

export interface EditActions {
  /** shows the commands without keeping them */
  tryOut(commands: ImageCommand[]): void
  /** keeps what is being tried out */
  applyTrial(): void
  apply(...commands: ImageCommand[]): void
  close(): void
}

function ApplyRow({
  edit,
  changed,
  onReset,
}: {
  edit: EditActions
  changed: boolean
  onReset(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <PanelActions>
      <button type="button" className="im-btn" disabled={!changed} onClick={onReset}>
        {t('reset')}
      </button>
      <button
        type="button"
        className="im-btn primary"
        disabled={!changed}
        onClick={edit.applyTrial}
      >
        {t('apply')}
      </button>
    </PanelActions>
  )
}

const RATIOS = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16'] as const
export type RatioChoice = 'free' | 'original' | (typeof RATIOS)[number]

export function ratioOf(choice: RatioChoice, picture: { width: number; height: number }): Ratio {
  if (choice === 'free') return null
  if (choice === 'original') return picture.width / picture.height
  const [width, height] = choice.split(':').map(Number)
  return width / height
}

export function CropPanel({
  frame,
  ratio,
  onRatio,
  onApply,
  onCancel,
}: {
  frame: Box
  ratio: RatioChoice
  onRatio(ratio: RatioChoice): void
  onApply(): void
  onCancel(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <>
      <div className="im-field">
        <span>{t('cropRatio')}</span>
        <Dropdown<RatioChoice>
          value={ratio}
          ariaLabel={t('cropRatio')}
          options={[
            { value: 'free', label: t('cropFree') },
            { value: 'original', label: t('cropOriginal') },
            ...RATIOS.map((value) => ({ value, label: value })),
          ]}
          onPick={onRatio}
        />
      </div>
      <p className="im-value">
        <Dimensions {...frame} />
      </p>
      <PanelActions>
        <button type="button" className="im-btn" onClick={onCancel}>
          {t('cancel')}
        </button>
        <button type="button" className="im-btn primary" onClick={onApply}>
          {t('toolCrop')}
        </button>
      </PanelActions>
    </>
  )
}

export function TurnPanel({ edit }: { edit: EditActions }): ReactElement {
  const { t } = useI18n()
  const [degrees, setDegrees] = useState(0)
  const turn = (value: number) => {
    setDegrees(value)
    edit.tryOut(value === 0 ? [] : [{ op: 'straighten', degrees: value }])
  }
  return (
    <>
      <div className="im-row">
        <IconButton
          icon="turnLeft"
          label={t('turnLeft')}
          onClick={() => edit.apply({ op: 'rotate', degrees: -90 })}
        />
        <IconButton
          icon="turnRight"
          label={t('turnRight')}
          onClick={() => edit.apply({ op: 'rotate', degrees: 90 })}
        />
        <IconButton
          icon="flipAcross"
          label={t('flipHorizontal')}
          onClick={() => edit.apply({ op: 'flip', axis: 'horizontal' })}
        />
        <IconButton
          icon="flipDown"
          label={t('flipVertical')}
          onClick={() => edit.apply({ op: 'flip', axis: 'vertical' })}
        />
      </div>
      <Slider
        label={t('straighten')}
        value={degrees}
        min={-45}
        max={45}
        step={0.5}
        unit="°"
        onChange={turn}
      />
      <ApplyRow edit={edit} changed={degrees !== 0} onReset={() => turn(0)} />
    </>
  )
}

export function ResizePanel({ view, edit }: { view: ImageView; edit: EditActions }): ReactElement {
  const { t } = useI18n()
  const { width, height } = view.info
  const [size, setSize] = useState({ width, height })
  const [locked, setLocked] = useState(true)
  const side = (length: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(length)))
  const scaled = (by: number) => ({ width: side(width * by), height: side(height * by) })
  return (
    <>
      <div className="im-row">
        <NumberField
          label={t('width')}
          value={size.width}
          max={MAX_SIDE}
          onChange={(w) =>
            setSize({ width: w, height: locked ? side((w * height) / width) : size.height })
          }
        />
        <NumberField
          label={t('height')}
          value={size.height}
          max={MAX_SIDE}
          onChange={(h) =>
            setSize({ width: locked ? side((h * width) / height) : size.width, height: h })
          }
        />
      </div>
      <label className="im-check">
        <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
        {t('keepRatio')}
      </label>
      <div className="im-row">
        {[25, 50, 75, 200].map((percent) => (
          <button
            key={percent}
            type="button"
            className="im-btn"
            onClick={() => setSize(scaled(percent / 100))}
          >
            {`${percent}%`}
          </button>
        ))}
      </div>
      <PanelActions>
        <button type="button" className="im-btn" onClick={edit.close}>
          {t('cancel')}
        </button>
        <button
          type="button"
          className="im-btn primary"
          disabled={size.width === width && size.height === height}
          onClick={() => edit.apply({ op: 'resize', ...size })}
        >
          {t('apply')}
        </button>
      </PanelActions>
    </>
  )
}

const LOOK_SLIDERS: readonly { key: keyof Look; min: number; max: number; step?: number }[] = [
  { key: 'brightness', min: -100, max: 100 },
  { key: 'contrast', min: -100, max: 100 },
  { key: 'saturation', min: -100, max: 100 },
  { key: 'temperature', min: -100, max: 100 },
  { key: 'hue', min: -180, max: 180 },
  { key: 'gamma', min: 0.2, max: 3, step: 0.05 },
  { key: 'sharpen', min: 0, max: 5, step: 0.1 },
  { key: 'blur', min: 0, max: 50 },
]

const ONE_CLICK = [
  'autoLevels',
  'grayscale',
  'sepia',
  'invert',
] as const satisfies readonly StringKey[]

export function AdjustPanel({ edit }: { edit: EditActions }): ReactElement {
  const { t } = useI18n()
  const [look, setLook] = useState(PLAIN_LOOK)
  const change = (next: Look) => {
    setLook(next)
    edit.tryOut(lookCommands(next))
  }
  return (
    <>
      <div className="im-row">
        {ONE_CLICK.map((op) => (
          <button key={op} type="button" className="im-btn" onClick={() => edit.apply({ op })}>
            {t(op)}
          </button>
        ))}
      </div>
      {LOOK_SLIDERS.map(({ key, ...range }) => (
        <Slider
          key={key}
          label={t(key)}
          value={look[key]}
          {...range}
          onChange={(value) => change({ ...look, [key]: value })}
        />
      ))}
      <ApplyRow
        edit={edit}
        changed={lookCommands(look).length > 0}
        onReset={() => change(PLAIN_LOOK)}
      />
    </>
  )
}

export function CutoutPanel({ edit }: { edit: EditActions }): ReactElement {
  const { t } = useI18n()
  /** null until the user asks to see it: opening the panel changes nothing */
  const [tolerance, setTolerance] = useState<number | null>(null)
  const show = (value: number | null) => {
    setTolerance(value)
    edit.tryOut(value === null ? [] : [{ op: 'removeBackground', tolerance: value }])
  }
  return (
    <>
      <p className="im-hint">{t('cutoutHint')}</p>
      <Slider
        label={t('cutoutTolerance')}
        value={tolerance ?? CUTOUT_TOLERANCE}
        min={0}
        max={100}
        onChange={show}
      />
      {tolerance === null ? (
        <PanelActions>
          <button type="button" className="im-btn primary" onClick={() => show(CUTOUT_TOLERANCE)}>
            {t('preview')}
          </button>
        </PanelActions>
      ) : (
        <ApplyRow edit={edit} changed onReset={() => show(null)} />
      )}
    </>
  )
}

export function MosaicPanel({
  blockSize,
  onBlockSize,
  brush,
  onBrush,
  brushSize,
}: {
  blockSize: number
  onBlockSize(size: number): void
  /** rubbing over what is to be covered, instead of a frame around it */
  brush: boolean
  onBrush(brush: boolean): void
  brushSize: ReactElement
}): ReactElement {
  const { t } = useI18n()
  return (
    <>
      <p className="im-hint">{t('mosaicHint')}</p>
      <div className="im-field">
        <span>{t('mosaicWith')}</span>
        <Dropdown<'frame' | 'brush'>
          value={brush ? 'brush' : 'frame'}
          ariaLabel={t('mosaicWith')}
          options={[
            { value: 'frame', label: t('mosaicFrame') },
            { value: 'brush', label: t('mosaicBrush') },
          ]}
          onPick={(how) => onBrush(how === 'brush')}
        />
      </div>
      <Slider
        label={t('mosaicSize')}
        value={blockSize}
        min={4}
        max={Math.max(200, blockSize)}
        unit="px"
        onChange={onBlockSize}
      />
      {brush && brushSize}
    </>
  )
}

const FORMAT_NAME = { png: 'PNG', jpeg: 'JPEG', webp: 'WebP', gif: 'GIF', bmp: 'BMP' }

export function InfoPanel({ view }: { view: ImageView }): ReactElement {
  const { lang, t } = useI18n()
  const { filePath, info, source, sizeBytes } = view
  const rows: [name: string, value: ReactNode][] = [
    [t('infoSize'), <Dimensions {...info} />],
    [t('infoFormat'), source.format ? FORMAT_NAME[source.format] : ''],
    [t('infoFileSize'), fileSizeText(sizeBytes, lang)],
  ]
  return (
    <>
      {filePath && <p className="im-path">{filePath}</p>}
      <dl className="im-facts">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {filePath && (
        <div className="im-row">
          <button type="button" className="im-btn" onClick={() => window.imageApi.showInFolder()}>
            {t('showInFolder')}
          </button>
        </div>
      )}
    </>
  )
}
