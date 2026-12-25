/** Many photos to another size or format in one go. */
import { useState, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import { IconButton, NumberField, Slider } from '../components/controls'
import { DetailsField, LimitField } from '../components/SaveFields'
import { PLAIN_SAVE } from '../engine/protocol'
import { useI18n } from '../i18n/locale'
import { conversionOf, sizeAfter, type Conversion, type NewSize } from './convert'
import { PhotoDialog, SaveAll, STATE_NOTE, Thumb, usePhotoList, useSaving } from './PhotoDialog'
import { PhotoList, type Photo } from './photo-list'

/** What JPEG can store on one side. */
const MOST_PIXELS = 65_535

const FIRST_SIZE = {
  longest: { kind: 'longest', pixels: 1920 },
  percent: { kind: 'percent', percent: 50 },
  keep: { kind: 'keep' },
} as const satisfies Record<NewSize['kind'], NewSize>

export function ConvertPhotos({ onClose }: { onClose(): void }): ReactElement {
  const { t } = useI18n()
  const { list, photos, ready, left } = usePhotoList(
    (engine) => new PhotoList(engine, window.imageApi.photos),
  )
  const saving = useSaving('converted')
  const [conversion, setConversion] = useState<Conversion>({
    ...PLAIN_SAVE,
    size: FIRST_SIZE.longest,
    format: 'own',
  })
  const { size, format, quality, maxBytes, keepMetadata } = conversion
  const change = (next: Partial<Conversion>) => {
    saving.forget()
    setConversion({ ...conversion, ...next })
  }
  const busy = saving.progress !== null

  return (
    <PhotoDialog
      title={t('convertTitle')}
      list={list}
      busy={busy}
      status={
        left > 0 ? t('batchReading', { done: photos.length - left, total: photos.length }) : ''
      }
      onAdd={saving.forget}
      onClose={onClose}
    >
      <div className="im-main">
        {photos.length === 0 ? (
          <div className="im-empty im-body">
            <h1>{t('convertEmpty')}</h1>
          </div>
        ) : (
          <ul className="im-cards im-body" aria-label={t('batchPhotos')}>
            {photos.map((photo) => (
              <li key={photo.id} data-state={photo.state}>
                <Thumb bitmap={photo.thumb} />
                <span className="im-photo-name">{photo.name}</span>
                {photo.state === 'ready' ? (
                  <Sizes photo={photo} size={size} />
                ) : (
                  <small>{t(STATE_NOTE[photo.state])}</small>
                )}
                <IconButton
                  icon="close"
                  label={t('batchRemove')}
                  disabled={busy}
                  onClick={() => {
                    saving.forget()
                    list.remove(photo.id)
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <aside className="im-panel" aria-label={t('convertTitle')}>
          <div className="im-field">
            <span>{t('infoSize')}</span>
            <Dropdown<NewSize['kind']>
              value={size.kind}
              ariaLabel={t('infoSize')}
              options={[
                { value: 'longest', label: t('sizeLongest') },
                { value: 'percent', label: t('sizePercent') },
                { value: 'keep', label: t('sizeKeep') },
              ]}
              onPick={(kind) => change({ size: FIRST_SIZE[kind] })}
            />
          </div>
          {size.kind === 'longest' && (
            <>
              <NumberField
                label={t('sizeLongestPixels')}
                value={size.pixels}
                max={MOST_PIXELS}
                onChange={(pixels) => change({ size: { kind: 'longest', pixels } })}
              />
              <p className="im-hint">{t('sizeLongestHint')}</p>
            </>
          )}
          {size.kind === 'percent' && (
            <Slider
              label={t('sizePercent')}
              value={size.percent}
              min={5}
              max={100}
              unit="%"
              onChange={(percent) => change({ size: { kind: 'percent', percent } })}
            />
          )}
          <div className="im-field">
            <span>{t('infoFormat')}</span>
            <Dropdown<Conversion['format']>
              value={format}
              ariaLabel={t('infoFormat')}
              options={[
                { value: 'own', label: t('formatKeep') },
                { value: 'png', label: t('formatPng') },
                { value: 'jpeg', label: t('formatJpeg') },
                { value: 'webp', label: t('formatWebp') },
              ]}
              onPick={(next) => change({ format: next })}
            />
          </div>
          {format === 'jpeg' && maxBytes === null && (
            <Slider
              label={t('quality')}
              value={quality}
              min={10}
              max={100}
              onChange={(next) => change({ quality: next })}
            />
          )}
          <LimitField
            initial={maxBytes}
            lossy={format === 'jpeg' || format === 'own'}
            onChange={(next) => change({ maxBytes: next })}
          />
          <DetailsField keep={keepMetadata} onChange={(keep) => change({ keepMetadata: keep })} />
          <div className="im-batch-save">
            <SaveAll
              saving={saving}
              disabled={left > 0 || ready.length === 0 || maxBytes === 0}
              onSave={() =>
                void saving.run((onStep) =>
                  list.saveAll((photo) => conversionOf(photo, conversion), onStep),
                )
              }
            />
          </div>
        </aside>
      </div>
    </PhotoDialog>
  )
}

function Sizes({ photo, size }: { photo: Photo; size: NewSize }): ReactElement {
  const { width, height } = sizeAfter(photo, size)
  const before = `${photo.width} × ${photo.height}`
  const after = `${width} × ${height}`
  return (
    <small>
      <bdi dir="ltr">{after === before ? before : `${before} → ${after}`}</bdi>
    </small>
  )
}
