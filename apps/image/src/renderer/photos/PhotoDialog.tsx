/** What the windows for many photos share: adding them, the list, and saving all of them anew. */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { useModalKeys } from '@genoffice/ui'
import type { SavedKind } from '../../shared/photos-api'
import { IconButton, PanelActions } from '../components/controls'
import { EngineClient } from '../engine/client'
import { useI18n, type StringKey } from '../i18n/locale'
import type { OnStep, Photo, PhotoList, SaveOutcome } from './photo-list'

/** A list with an engine of its own, so that the open picture is not kept waiting. */
export function usePhotoList<L extends PhotoList>(make: (engine: EngineClient) => L) {
  const engine = useMemo(() => EngineClient.start(), [])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one list for as long as the window is open
  const list = useMemo(() => make(engine), [engine])
  const photos = useSyncExternalStore(list.subscribe, list.getPhotos)
  useEffect(() => {
    void window.imageApi.photos.current().then((file) => file && list.add([file]))
    return () => {
      list.stop()
      engine.stop()
    }
  }, [list, engine])
  return {
    list,
    photos,
    ready: photos.filter((photo) => photo.state === 'ready'),
    /** how many are still to be looked through */
    left: photos.filter((photo) => photo.state === 'waiting' || photo.state === 'reading').length,
  }
}

export interface Saving {
  progress: { done: number; total: number } | null
  outcome: SaveOutcome | null
  /** A choice changed: what was saved is no longer what the window says. */
  forget(): void
  run(save: (onStep: OnStep) => Promise<SaveOutcome>): Promise<void>
}

/** Writes into a new folder, in a place the user picks. */
export function useSaving(kind: SavedKind): Saving {
  const [progress, setProgress] = useState<Saving['progress']>(null)
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null)
  const closed = useRef(false)
  useEffect(
    () => () => {
      closed.current = true
    },
    [],
  )
  return {
    progress,
    outcome,
    forget: () => setOutcome(null),
    async run(save) {
      if (!(await window.imageApi.photos.startSaving(kind))) return
      setOutcome(null)
      const result = await save((done, total) => {
        if (!closed.current) setProgress({ done, total })
        return !closed.current
      })
      if (closed.current) return
      setProgress(null)
      setOutcome(result)
    },
  }
}

export function PhotoDialog({
  title,
  list,
  busy,
  status,
  onAdd,
  onClose,
  onEscape = onClose,
  children,
}: {
  title: string
  list: PhotoList
  busy: boolean
  /** how far looking through the photos is */
  status: string
  onAdd?: () => void
  onClose(): void
  onEscape?: () => void
  children: ReactNode
}): ReactElement {
  const { t } = useI18n()
  const modal = useModalKeys(onEscape, { restoreFocus: true })
  const add = async (from: 'files' | 'folder') => {
    const picked = await window.imageApi.photos.pick(from)
    if (picked.length > 0) onAdd?.()
    list.add(picked)
  }
  return (
    <section
      {...modal}
      className="im-batch"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
    >
      <header className="im-batch-head">
        <h1>{title}</h1>
        <button type="button" className="im-btn" disabled={busy} onClick={() => void add('files')}>
          {t('batchAddFiles')}
        </button>
        <button type="button" className="im-btn" disabled={busy} onClick={() => void add('folder')}>
          {t('batchAddFolder')}
        </button>
        <span className="im-hint" role="status">
          {status}
        </span>
        <IconButton icon="close" label={t('close')} onClick={onClose} />
      </header>
      {children}
    </section>
  )
}

export const STATE_NOTE = {
  waiting: 'batchWaiting',
  reading: 'batchReadingOne',
  unreadable: 'batchUnreadable',
  moving: 'batchMoving',
} as const satisfies Record<Exclude<Photo['state'], 'ready'>, StringKey>

/** The photos by name, to pick one. With `onMove` they can be put in another order. */
export function PhotoNames({
  photos,
  selected,
  noteOf,
  onSelect,
  onMove,
}: {
  photos: readonly Photo[]
  selected: Photo | null
  noteOf(photo: Photo): ReactNode
  onSelect(id: string): void
  onMove?: (id: string, to: number) => void
}): ReactElement {
  const { t } = useI18n()
  const dragged = useRef<string | null>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    const next = by && selected ? photos[photos.indexOf(selected) + by] : undefined
    if (!next) return
    e.preventDefault()
    onSelect(next.id)
    document.getElementById(`photo-${next.id}`)?.focus()
  }
  return (
    <ul className="im-photos" aria-label={t('batchPhotos')} onKeyDown={onKeyDown}>
      {photos.map((photo, place) => (
        <li
          key={photo.id}
          onDragOver={(e) => {
            if (!dragged.current) return
            e.preventDefault()
            // the list shows the new order while the photo is still held
            if (dragged.current !== photo.id) onMove?.(dragged.current, place)
          }}
        >
          <button
            type="button"
            id={`photo-${photo.id}`}
            className="im-photo"
            data-state={photo.state}
            aria-current={photo === selected}
            draggable={!!onMove}
            onDragStart={(e) => {
              dragged.current = photo.id
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragEnd={() => {
              dragged.current = null
            }}
            onClick={() => onSelect(photo.id)}
          >
            <Thumb bitmap={photo.thumb} />
            <span className="im-photo-name">{photo.name}</span>
            <small>{noteOf(photo)}</small>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function Thumb({ bitmap }: { bitmap: ImageBitmap | null }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    if (!bitmap || bitmap.width === 0) return
    element.width = bitmap.width
    element.height = bitmap.height
    element.getContext('2d')!.drawImage(bitmap, 0, 0)
  }, [bitmap])
  return <canvas ref={canvas} aria-hidden="true" />
}

/** Where the results go, what came of it, and the button. */
export function SaveAll({
  saving: { progress, outcome },
  disabled,
  onSave,
}: {
  saving: Saving
  disabled: boolean
  onSave(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <>
      <p className="im-hint">{t('batchSaveHint')}</p>
      {outcome && (
        <p role="status">
          {t('batchSaved', { count: outcome.saved })}
          {outcome.failed.length > 0 && (
            <small className="im-failed">
              {t('batchSaveFailed', { names: outcome.failed.join(', ') })}
            </small>
          )}
        </p>
      )}
      <PanelActions>
        {outcome && outcome.saved > 0 && (
          <button
            type="button"
            className="im-btn large"
            onClick={() => window.imageApi.photos.openSaved()}
          >
            {t('batchOpenFolder')}
          </button>
        )}
        <button
          type="button"
          className="im-btn large primary"
          disabled={disabled || !!progress}
          onClick={onSave}
        >
          {progress ? t('batchSaving', { ...progress }) : t('batchSave')}
        </button>
      </PanelActions>
    </>
  )
}
