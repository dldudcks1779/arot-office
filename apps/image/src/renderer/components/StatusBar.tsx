import type { ReactElement } from 'react'
import type { Neighbors } from '../../shared/ipc'
import { useI18n } from '../i18n/locale'
import { IconButton } from './controls'
import { Dimensions } from './Dimensions'

export function StatusBar({
  size,
  scale,
  neighbors,
  onStep,
  onZoom,
  onActualSize,
  onFit,
}: {
  size: { width: number; height: number }
  scale: number
  neighbors: Neighbors | null
  onStep(by: -1 | 1): void
  onZoom(direction: -1 | 1): void
  onActualSize(): void
  onFit(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <footer className="im-status">
      {neighbors && neighbors.total > 1 && (
        <div className="im-group">
          <IconButton
            icon="previous"
            label={t('previousPicture')}
            disabled={neighbors.index === 0}
            onClick={() => onStep(-1)}
          />
          <span className="im-count">{`${neighbors.index + 1} / ${neighbors.total}`}</span>
          <IconButton
            icon="next"
            label={t('nextPicture')}
            disabled={neighbors.index === neighbors.total - 1}
            onClick={() => onStep(1)}
          />
        </div>
      )}
      <span className="im-size">
        <Dimensions {...size} />
      </span>
      <div className="im-group">
        <IconButton icon="minus" label={t('zoomOut')} onClick={() => onZoom(-1)} />
        <button
          type="button"
          className="im-text-btn im-zoom"
          data-tip={t('actualSize')}
          onClick={onActualSize}
        >
          {`${Math.round(scale * 100)}%`}
        </button>
        <IconButton icon="plus" label={t('zoomIn')} onClick={() => onZoom(1)} />
        <IconButton icon="fit" label={t('zoomFit')} onClick={onFit} />
      </div>
    </footer>
  )
}
