/** Several photos put together into one new picture. */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import { PanelActions, Slider } from '../components/controls'
import { Dimensions } from '../components/Dimensions'
import { Swatches } from '../components/NotePanel'
import { useI18n } from '../i18n/locale'
import { PhotoDialog, PhotoNames, STATE_NOTE, usePhotoList } from './PhotoDialog'
import { PhotoList, type Photo } from './photo-list'
import { stitch, stitchLayout, type StitchPlan } from './stitch'

/** The preview is put together from small copies of this size. */
const COPY_SIDE = 640
const PREVIEW_SIDE = 1600

export function StitchPhotos({ onClose }: { onClose(): void }): ReactElement {
  const { t } = useI18n()
  const { list, photos, ready, left } = usePhotoList(
    (engine) => new PhotoList(engine, window.imageApi.photos, COPY_SIDE),
  )
  const [plan, setPlan] = useState<StitchPlan>({ down: true, gap: 0, gapColor: '#ffffff' })
  const [selectedId, select] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)
  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0] ?? null
  const place = selected ? photos.indexOf(selected) : -1
  const change = (next: Partial<StitchPlan>) => setPlan({ ...plan, ...next })

  const make = async () => {
    setWorking(true)
    setFailed(false)
    try {
      const png = await stitch(ready, plan, async (i) => {
        const bytes = await list.bytesOf(ready[i])
        if (!bytes) throw new Error(`${ready[i].name} changed or is gone`)
        return bytes
      })
      await window.imageApi.openNew(png)
      onClose()
    } catch (err) {
      console.error('[image]', err)
      setFailed(true)
      setWorking(false)
    }
  }

  const button = (label: string, disabled: boolean, run: () => void) => (
    <button type="button" className="im-btn" disabled={working || disabled} onClick={run}>
      {label}
    </button>
  )

  return (
    <PhotoDialog
      title={t('stitchTitle')}
      list={list}
      busy={working}
      status={
        left > 0 ? t('batchReading', { done: photos.length - left, total: photos.length }) : ''
      }
      onClose={onClose}
    >
      <div className="im-main">
        <PhotoNames
          photos={photos}
          selected={selected}
          noteOf={({ state, width, height }) =>
            state === 'ready' ? <Dimensions width={width} height={height} /> : t(STATE_NOTE[state])
          }
          onSelect={select}
          onMove={working ? undefined : (id, to) => list.move(id, to)}
        />
        {ready.length > 0 ? (
          <Preview photos={ready} plan={plan} />
        ) : (
          <div className="im-empty im-body">
            <h1>{t('stitchEmpty')}</h1>
          </div>
        )}
        <aside className="im-panel" aria-label={t('stitchTitle')}>
          {selected && (
            <div className="im-row">
              {button(t('stitchEarlier'), place === 0, () => list.move(selected.id, place - 1))}
              {button(t('stitchLater'), place === photos.length - 1, () =>
                list.move(selected.id, place + 1),
              )}
              {button(t('batchRemove'), false, () => list.remove(selected.id))}
            </div>
          )}
          <div className="im-field">
            <span>{t('stitchDirection')}</span>
            <Dropdown<'down' | 'across'>
              value={plan.down ? 'down' : 'across'}
              ariaLabel={t('stitchDirection')}
              options={[
                { value: 'down', label: t('stitchDown') },
                { value: 'across', label: t('stitchAcross') },
              ]}
              onPick={(direction) => change({ down: direction === 'down' })}
            />
          </div>
          <Slider
            label={t('stitchGap')}
            value={plan.gap}
            min={0}
            max={200}
            unit="px"
            onChange={(gap) => change({ gap })}
          />
          {plan.gap > 0 && (
            <Swatches
              label={t('stitchGapColor')}
              value={plan.gapColor}
              onPick={(color) => change({ gapColor: color! })}
            />
          )}
          <div className="im-batch-save">
            <p className="im-hint">{t('stitchHint')}</p>
            {failed && <p role="alert">{t('failEdit')}</p>}
            <PanelActions>
              <button
                type="button"
                className="im-btn large primary"
                disabled={working || left > 0 || ready.length < 2}
                onClick={() => void make()}
              >
                {t(working ? 'working' : 'stitchTitle')}
              </button>
            </PanelActions>
          </div>
        </aside>
      </div>
    </PhotoDialog>
  )
}

function Preview({ photos, plan }: { photos: readonly Photo[]; plan: StitchPlan }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = stitchLayout(photos, plan)
  useEffect(() => {
    const element = canvas.current!
    const layout = stitchLayout(photos, plan)
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(layout.width, layout.height))
    element.width = Math.max(1, Math.round(layout.width * scale))
    element.height = Math.max(1, Math.round(layout.height * scale))
    const ctx = element.getContext('2d')!
    ctx.fillStyle = plan.gapColor
    ctx.fillRect(0, 0, element.width, element.height)
    ctx.scale(scale, scale)
    layout.places.forEach((box, i) => {
      const { thumb } = photos[i]
      if (thumb?.width) ctx.drawImage(thumb, box.x, box.y, box.width, box.height)
    })
  }, [photos, plan])
  return (
    <figure className="im-stitched im-body">
      <canvas ref={canvas} aria-hidden="true" />
      <figcaption>
        <Dimensions width={width} height={height} />
      </figcaption>
    </figure>
  )
}
