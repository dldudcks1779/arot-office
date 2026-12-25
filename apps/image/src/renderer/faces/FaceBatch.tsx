/** Covering the faces in many photos: the list, the photo in view, and saving all of them anew. */
import { useEffect, useState, type ReactElement } from 'react'
import { PanelActions } from '../components/controls'
import { DetailsField } from '../components/SaveFields'
import { Stage } from '../components/Stage'
import type { ImageView } from '../engine/image-document'
import { useI18n } from '../i18n/locale'
import {
  PhotoDialog,
  PhotoNames,
  SaveAll,
  STATE_NOTE,
  usePhotoList,
  useSaving,
} from '../photos/PhotoDialog'
import type { Photo } from '../photos/photo-list'
import { useViewport } from '../use-viewport'
import { CoverChoice, FaceSummary } from './FaceControls'
import { toggled, withMark, type Cover, type FaceMark } from './face-marks'
import { FacePhotos } from './face-photos'

/** the same list every time, or the stage would paint again for nothing */
const NO_STROKES: readonly never[] = []

const STILL = { layers: [], history: [], position: 0, head: 0 }

export function FaceBatch({
  cover,
  onCover,
  onClose,
}: {
  cover: Cover
  onCover(cover: Cover): void
  onClose(): void
}): ReactElement {
  const { t } = useI18n()
  const {
    list: batch,
    photos,
    ready,
    left,
  } = usePhotoList((engine) => new FacePhotos(engine, window.imageApi.photos))
  const [selectedId, select] = useState<string | null>(null)
  const [keepMetadata, setKeepMetadata] = useState(false)
  const [question, setQuestion] = useState<'leave' | 'unseen' | null>(null)
  const saving = useSaving('covered')
  const busy = saving.progress !== null

  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0] ?? null
  const view = usePhotoView(selected)
  useEffect(() => {
    if (view && selected?.state === 'ready' && !selected.seen) batch.markSeen(selected.id)
  }, [batch, view, selected])

  const unseen = ready.filter((photo) => !photo.seen).length

  const setMarks = (marks: FaceMark[]) => {
    saving.forget()
    if (selected) batch.setMarks(selected.id, marks)
  }
  const leave = () => {
    if (busy || (ready.length > 0 && !saving.outcome)) setQuestion('leave')
    else onClose()
  }
  const save = () => {
    setQuestion(null)
    void saving.run((onStep) => batch.save(cover, keepMetadata, onStep))
  }
  const noteOf = ({ state, marks, seen }: Photo): string => {
    if (state !== 'ready') return t(state === 'reading' ? 'facesFinding' : STATE_NOTE[state])
    const unsure = marks.some((mark) => !mark.sure)
    const found =
      marks.length === 0
        ? t('batchNoFaces')
        : t(unsure ? 'batchFacesUnsure' : 'batchFaces', { count: marks.length })
    return seen ? found : `${found} · ${t('batchNotSeen')}`
  }

  return (
    <PhotoDialog
      title={t('batchTitle')}
      list={batch}
      busy={busy}
      status={
        left > 0 ? t('batchFinding', { done: photos.length - left, total: photos.length }) : ''
      }
      onAdd={saving.forget}
      onClose={leave}
      onEscape={() => (question ? setQuestion(null) : leave())}
    >
      <div className="im-main">
        <PhotoNames photos={photos} selected={selected} noteOf={noteOf} onSelect={select} />
        {selected ? (
          <PhotoStage
            key={selected.id}
            photo={selected}
            view={view}
            cover={cover}
            onMarks={setMarks}
          />
        ) : (
          <div className="im-empty im-body">
            <h1>{t('batchEmpty')}</h1>
            <p>{t('facesLocal')}</p>
          </div>
        )}
        <aside className="im-panel" aria-label={t('toolFaces')}>
          <CoverChoice cover={cover} onCover={(next) => (saving.forget(), onCover(next))} />
          {selected?.state === 'ready' && <FaceSummary marks={selected.marks} onMarks={setMarks} />}
          {selected && (
            <div className="im-row">
              <button
                type="button"
                className="im-btn"
                disabled={busy}
                onClick={() => batch.remove(selected.id)}
              >
                {t('batchRemove')}
              </button>
            </div>
          )}
          <div className="im-batch-save">
            <DetailsField
              keep={keepMetadata}
              onChange={(keep) => {
                saving.forget()
                setKeepMetadata(keep)
              }}
            />
            <SaveAll
              saving={saving}
              disabled={left > 0 || ready.length === 0}
              onSave={() => (unseen > 0 ? setQuestion('unseen') : save())}
            />
          </div>
        </aside>
      </div>
      {question && (
        <div className="im-scrim">
          <div className="im-dialog" role="alertdialog" aria-label={t('batchTitle')}>
            <h2>{t('batchTitle')}</h2>
            <p>{question === 'leave' ? t('batchLeave') : t('batchUnseen', { count: unseen })}</p>
            <PanelActions>
              <button
                type="button"
                className="im-btn large"
                autoFocus
                onClick={() => setQuestion(null)}
              >
                {t('batchGoOn')}
              </button>
              <button
                type="button"
                className="im-btn large primary"
                onClick={question === 'leave' ? onClose : save}
              >
                {t(question === 'leave' ? 'close' : 'batchSaveAnyway')}
              </button>
            </PanelActions>
          </div>
        </div>
      )}
    </PhotoDialog>
  )
}

/** The photo in full, read again each time: a hundred of them would not fit in memory. */
function usePhotoView(photo: Photo | null): ImageView | null {
  const [loaded, setLoaded] = useState<{ id: string; view: ImageView } | null>(null)
  const id = photo && photo.state !== 'unreadable' ? photo.id : null
  useEffect(() => {
    if (!id) return
    let bitmap: ImageBitmap | null = null
    let gone = false
    void window.imageApi.photos
      .read(id)
      .then((file) => file && createImageBitmap(new Blob([file.bytes as Uint8Array<ArrayBuffer>])))
      .then((made) => {
        bitmap = made
        if (!made) return
        if (gone) {
          made.close()
          return
        }
        const { width, height } = made
        const view: ImageView = {
          filePath: null,
          sizeBytes: 0,
          source: { format: null, animated: false, deep: false },
          info: { ...STILL, width, height },
          shown: { bitmap: made, width, height },
          dirty: false,
          busy: false,
          moving: null,
        }
        setLoaded({ id, view })
      })
      .catch((err) => console.error('[image]', err))
    return () => {
      gone = true
      bitmap?.close()
    }
  }, [id])
  return loaded && loaded.id === id ? loaded.view : null
}

function PhotoStage({
  photo,
  view,
  cover,
  onMarks,
}: {
  photo: Photo
  view: ImageView | null
  cover: Cover
  onMarks(marks: FaceMark[]): void
}): ReactElement {
  const { t } = useI18n()
  const { viewport, stageSize, setStageSize, setZoom, zoomBy } = useViewport(
    view?.shown ?? { width: 1, height: 1 },
  )
  if (!view) {
    return (
      <div className="im-empty im-body">
        {t(photo.state === 'unreadable' ? 'batchUnreadable' : 'loading')}
      </div>
    )
  }
  const { marks } = photo
  return (
    <div className="im-body">
      <Stage
        view={view}
        viewport={viewport}
        size={stageSize}
        mode={
          photo.state === 'ready'
            ? { kind: 'faces', marks, cover, onToggle: (id) => onMarks(toggled(marks, id)) }
            : { kind: 'look' }
        }
        waiting={false}
        live={null}
        strokes={NO_STROKES}
        selected={null}
        newNote={() => {
          throw new Error('no notes here')
        }}
        onSize={setStageSize}
        onPan={setZoom}
        onWheelZoom={zoomBy}
        onCropFrame={() => {}}
        onRegion={(region) => onMarks(withMark(marks, region, view.info))}
        onStroke={() => {}}
        onSelect={() => {}}
        onLive={() => {}}
        onKeep={() => {}}
      />
    </div>
  )
}
