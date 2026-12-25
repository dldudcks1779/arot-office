import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Dropdown, useModalKeys } from '@genoffice/ui'
import type { ImageFile, SaveFormat } from '@genoffice/image-engine'
import type { SaveChoice } from '../engine/protocol'
import { fileSizeText } from '../file-size'
import { failureKey } from '../failures'
import { useI18n, type StringKey } from '../i18n/locale'
import { PanelActions, Slider } from './controls'
import { Dimensions } from './Dimensions'
import { DetailsField, LimitField } from './SaveFields'

/** Waits for a pause in typing or dragging before a file is made to show its size. */
const PAUSE_MS = 200
type Result = { of: string; file: ImageFile } | { of: string; failure: StringKey }

/** What `choice` comes to. While one file is being made only the latest wish waits behind it. */
function useResult(
  choice: SaveChoice | null,
  make: (choice: SaveChoice) => Promise<ImageFile>,
): Result | null {
  const [result, setResult] = useState<Result | null>(null)
  const running = useRef<Promise<void>>(Promise.resolve())
  const of = JSON.stringify(choice)
  useEffect(() => {
    if (!choice) return
    let stale = false
    const show = (next: Result) => {
      if (!stale) setResult(next)
    }
    const timer = setTimeout(async () => {
      await running.current
      if (stale) return
      running.current = make(choice).then(
        (file) => show({ of, file }),
        (err: unknown) => show({ of, failure: failureKey(err) }),
      )
    }, PAUSE_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `of` stands for the choice
  }, [of])
  return result?.of === of ? result : null
}

export function SaveDialog({
  initial,
  make,
  onAnswer,
}: {
  initial: SaveChoice
  /** The file a choice comes to. Asked again for the same choice it has the same file ready. */
  make(choice: SaveChoice): Promise<ImageFile>
  /** null when the dialog was closed */
  onAnswer(choice: SaveChoice | null): void
}): ReactElement {
  const { lang, t } = useI18n()
  const [format, setFormat] = useState(initial.format)
  const [quality, setQuality] = useState(initial.quality)
  const [maxBytes, setMaxBytes] = useState(initial.maxBytes)
  const [keepMetadata, setKeepMetadata] = useState(initial.keepMetadata)
  const modal = useModalKeys(() => onAnswer(null), { restoreFocus: true })

  const choice: SaveChoice = { format, quality, maxBytes, keepMetadata }
  const typing = maxBytes === 0
  const result = useResult(typing ? null : choice, make)
  const file = result && 'file' in result ? result.file : null

  return (
    <div className="im-scrim">
      <div
        {...modal}
        className="im-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('saveAs')}
        tabIndex={-1}
      >
        <h2>{t('saveAs')}</h2>
        <div className="im-field">
          <span>{t('infoFormat')}</span>
          <Dropdown<SaveFormat>
            value={format}
            ariaLabel={t('infoFormat')}
            options={[
              { value: 'png', label: t('formatPng') },
              { value: 'jpeg', label: t('formatJpeg') },
              { value: 'webp', label: t('formatWebp') },
            ]}
            onPick={setFormat}
          />
        </div>
        {format === 'jpeg' && maxBytes === null && (
          <Slider label={t('quality')} value={quality} min={10} max={100} onChange={setQuality} />
        )}
        <LimitField initial={initial.maxBytes} lossy={format === 'jpeg'} onChange={setMaxBytes} />
        <DetailsField keep={keepMetadata} onChange={setKeepMetadata} />
        <dl className="im-facts" aria-live="polite">
          <div>
            <dt>{t('infoFileSize')}</dt>
            <dd data-fact="bytes">
              {file
                ? fileSizeText(file.bytes.length, lang)
                : result && 'failure' in result
                  ? t(result.failure)
                  : typing
                    ? ''
                    : t('sizeMeasuring')}
            </dd>
          </div>
          <div>
            <dt>{t('infoSize')}</dt>
            <dd data-fact="side">{file && <Dimensions {...file} />}</dd>
          </div>
        </dl>
        <PanelActions>
          <button type="button" className="im-btn large" onClick={() => onAnswer(null)}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="im-btn large primary"
            disabled={typing || (result !== null && 'failure' in result)}
            onClick={() => onAnswer(choice)}
          >
            {t('save')}
          </button>
        </PanelActions>
      </div>
    </div>
  )
}
