/** How faces are covered, and what that means for the photo in view. Used for one photo and for many. */
import { useEffect, useRef, type ReactElement } from 'react'
import { useI18n, type StringKey } from '../i18n/locale'
import { allCovered, type Cover, type FaceMark, type StickerPick } from './face-marks'
import { drawSticker, STICKERS } from './stickers'

const KINDS = [
  ['mosaic', 'toolMosaic'],
  ['blur', 'blur'],
  ['sticker', 'coverSticker'],
] as const satisfies readonly (readonly [Cover['kind'], StringKey])[]

const STICKER_LABEL = {
  mixed: 'stickerMixed',
  smile: 'stickerSmile',
  laugh: 'stickerLaugh',
  bear: 'stickerBear',
  cat: 'stickerCat',
  rabbit: 'stickerRabbit',
  flower: 'stickerFlower',
} as const satisfies Record<StickerPick, StringKey>

const STICKER_PX = 40

function StickerPicture({ pick }: { pick: StickerPick }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    const side = canvas.current!.width
    ctx.clearRect(0, 0, side, side)
    if (pick !== 'mixed') {
      drawSticker(ctx, pick, { x: 0, y: 0, width: side, height: side })
      return
    }
    const half = side / 2
    STICKERS.slice(0, 4).forEach((sticker, i) =>
      drawSticker(ctx, sticker, {
        x: (i % 2) * half,
        y: Math.floor(i / 2) * half,
        width: half,
        height: half,
      }),
    )
  }, [pick])
  const side = Math.round(STICKER_PX * Math.max(1, window.devicePixelRatio))
  return <canvas ref={canvas} width={side} height={side} aria-hidden="true" />
}

export function CoverChoice({
  cover,
  onCover,
}: {
  cover: Cover
  onCover(cover: Cover): void
}): ReactElement {
  const { t } = useI18n()
  const picked = cover.kind === 'sticker' ? cover.sticker : null
  return (
    <>
      <div className="im-field">
        <span>{t('coverWith')}</span>
        <div className="im-choice" role="radiogroup" aria-label={t('coverWith')}>
          {KINDS.map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={cover.kind === kind}
              data-cover={kind}
              onClick={() => onCover(kind === 'sticker' ? { kind, sticker: 'mixed' } : { kind })}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {picked && (
        <div className="im-stickers" role="radiogroup" aria-label={t('coverSticker')}>
          {(['mixed', ...STICKERS] as const).map((sticker) => (
            <button
              key={sticker}
              type="button"
              role="radio"
              aria-checked={picked === sticker}
              aria-label={t(STICKER_LABEL[sticker])}
              data-tip={t(STICKER_LABEL[sticker])}
              onClick={() => onCover({ kind: 'sticker', sticker })}
            >
              <StickerPicture pick={sticker} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

/** `marks` is null while the faces are still being looked for. */
export function FaceSummary({
  marks,
  onMarks,
}: {
  marks: readonly FaceMark[] | null
  onMarks(marks: FaceMark[]): void
}): ReactElement {
  const { t } = useI18n()
  if (!marks) {
    return (
      <p className="im-hint" role="status">
        {t('facesFinding')}
      </p>
    )
  }
  const covered = marks.filter((mark) => mark.covered).length
  const unsure = marks.filter((mark) => !mark.sure).length
  return (
    <>
      <div className="im-facts-text">
        <p className="im-hint" role="status">
          {marks.length === 0
            ? t('facesNone')
            : t('facesCount', { covered, open: marks.length - covered })}
        </p>
        {unsure > 0 && <p className="im-hint">{t('facesUnsure', { count: unsure })}</p>}
        {marks.length > 0 && <p className="im-hint">{t('facesHint')}</p>}
      </div>
      {marks.length > 0 && (
        <>
          <div className="im-row">
            <button
              type="button"
              className="im-btn"
              disabled={covered === marks.length}
              onClick={() => onMarks(allCovered(marks, true))}
            >
              {t('coverAll')}
            </button>
            <button
              type="button"
              className="im-btn"
              disabled={covered === 0}
              onClick={() => onMarks(allCovered(marks, false))}
            >
              {t('coverNone')}
            </button>
          </div>
        </>
      )}
      <p className="im-hint">{t('facesCheck')}</p>
    </>
  )
}
