/** The image tab: opens the file, holds the tool in hand, and saves. */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react'
import { aiVisible, printLayoutText, useAppChoice, useSplitPaneFocusPing } from '@genoffice/ui'
import { createDefaultOptions } from '@genoffice/print-layout/plan'
import type { ImageCommand } from '@genoffice/image-engine'
import { saveFormatOfPath } from '../shared/formats'
import { isPastedPicture } from '@genoffice/electron-utils/pasted-picture'
import type { ImageMenuCommand, LoadResult, Neighbors, SaveMode } from '../shared/ipc'
import type { ImagePrintJob } from '../shared/print-api'
import { AiDock, useAiDock } from './ai/AiDock'
import type { ImageAiHost } from './ai/host'
import { PanelActions, Slider } from './components/controls'
import { NotePanel } from './components/NotePanel'
import { PrintDialog } from './components/PrintDialog'
import { isDrawTool, Ribbon, TOOL_LABEL, type DrawTool, type Tool } from './components/Ribbon'
import { SaveDialog } from './components/SaveDialog'
import { Stage, type StageMode } from './components/Stage'
import { StatusBar } from './components/StatusBar'
import {
  AdjustPanel,
  CropPanel,
  CutoutPanel,
  InfoPanel,
  MosaicPanel,
  ratioOf,
  ResizePanel,
  TurnPanel,
  type EditActions,
  type RatioChoice,
} from './components/ToolPanel'
import { nextNumber, noteOfLayer, type Box, type Note, type Point } from './draw/annotation'
import { fitRatio, wholePixels } from './draw/crop'
import { packed } from './draw/pack'
import { firstMarkerStyle, firstStyle, styleOf, withStyle, type NoteStyle } from './draw/note-style'
import { BRUSH_MARK, MARKER_OPACITY, pathOf, strokeCommand, type Stroke } from './draw/stroke'
import { EngineCallError, EngineClient } from './engine/client'
import { ImageDocument, loadedImage, LoadError } from './engine/image-document'
import { PLAIN_SAVE, type SaveChoice } from './engine/protocol'
import {
  coverEdit,
  marksOf,
  toggled,
  withMark,
  type Cover,
  type FaceMark,
} from './faces/face-marks'
import { FaceBatch } from './faces/FaceBatch'
import { CoverChoice, FaceSummary } from './faces/FaceControls'
import { failureKey } from './failures'
import { useI18n, type StringKey } from './i18n/locale'
import { ConvertPhotos } from './photos/ConvertPhotos'
import { StitchPhotos } from './photos/StitchPhotos'
import { useNotes } from './use-notes'
import { useViewport } from './use-viewport'

const RECOVERY_INTERVAL_MS = 20_000
const TOAST_MS = 4_000
/** A4 at 600 dots per inch: no printer shows more, and a poster of several sheets stays sharp. */
const PRINT_SIDE = 7000
const PRINT_QUALITY = 0.95

const MANY_PHOTOS = [
  ['faces', 'batchTitle'],
  ['stitch', 'stitchTitle'],
  ['convert', 'convertTitle'],
] as const satisfies readonly (readonly [string, StringKey])[]
type ManyPhotos = (typeof MANY_PHOTOS)[number][0]

const DRAW_HINT = {
  text: 'textHint',
  arrow: 'lineHint',
  box: 'lineHint',
  number: 'numberHint',
  pen: 'strokeHint',
  marker: 'strokeHint',
} as const satisfies Record<DrawTool, StringKey>

/** Runs whichever `run` the last render made: listeners set up once stay current. */
function useLatest<A extends unknown[], R>(run: (...args: A) => R): (...args: A) => R {
  const latest = useRef(run)
  latest.current = run
  return useCallback((...args: A) => latest.current(...args), [])
}

export default function App(): ReactElement {
  const { lang, t } = useI18n()
  const engine = useMemo(() => EngineClient.start(), [])
  const doc = useMemo(() => new ImageDocument(engine), [engine])
  const view = useSyncExternalStore(doc.subscribe, doc.getView)
  const notes = useNotes(doc)
  const selectedNote = useRef(notes.selected)
  selectedNote.current = notes.selected

  const [openError, setOpenError] = useState<string | null>(null)
  const [notice, setNotice] = useState<StringKey | null>(null)
  const [toast, setToast] = useState<{ text: string; detail?: string } | null>(null)
  const [printing, setPrinting] = useState<{ job: ImagePrintJob; destination?: string } | null>(
    null,
  )
  const [saving, setSaving] = useState(false)
  const [neighbors, setNeighbors] = useState<Neighbors | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [crop, setCrop] = useState<Box>({ x: 0, y: 0, width: 1, height: 1 })
  const [ratio, setRatio] = useState<RatioChoice>('free')
  const [inkStyle, setInkStyle] = useState<NoteStyle | null>(null)
  const [markerStyle, setMarkerStyle] = useState<NoteStyle | null>(null)
  /** shown by the stage until the picture has them */
  const [strokes, setStrokes] = useState<readonly Stroke[]>([])
  const strokesDone = useRef(Promise.resolve())
  const [blockSize, setBlockSize] = useState(16)
  const [mosaicBrush, setMosaicBrush] = useState(false)
  const [brushWidth, setBrushWidth] = useState(40)
  /** the faces while their tool is in hand; null while they are looked for */
  const [faces, setFaces] = useState<FaceMark[] | null>(null)
  const [cover, setCover] = useState<Cover>({ kind: 'mosaic' })
  const [manyPhotos, setManyPhotos] = useState<ManyPhotos | null>(null)
  const pendingFaces = useRef<{ marks: FaceMark[]; cover: Cover } | null>(null)
  pendingFaces.current = tool === 'faces' && faces ? { marks: faces, cover } : null
  /** counts thrown-away trials, so that their panel starts over */
  const [trialRound, setTrialRound] = useState(0)
  const trial = useRef<ImageCommand[]>([])
  const askedSave = useRef<((choice: SaveChoice | null) => void) | null>(null)
  const [saveDialog, setSaveDialog] = useState<SaveChoice | null>(null)
  /** how this picture was last saved: saving again must not bring back its size or its place */
  const lastSave = useRef<SaveChoice | null>(null)
  const { viewport, stageSize, setStageSize, setZoom, zoomTo, zoomBy } = useViewport(
    view?.shown ?? { width: 1, height: 1 },
  )
  useSplitPaneFocusPing()
  const aiOn = aiVisible(useAppChoice(window.aiOfficeEditorChoice))
  const aiDock = useAiDock()

  const fail = (err: unknown) => {
    console.error('[image]', err)
    const detail = err instanceof EngineCallError ? undefined : String((err as Error).message)
    setToast({ text: t(failureKey(err)), detail })
  }

  const open = async (result: LoadResult): Promise<void> => {
    try {
      await doc.open(loadedImage(result))
    } catch (err) {
      setOpenError(err instanceof LoadError ? err.message : t(failureKey(err)))
      return
    }
    const { info, source } = doc.getView()!
    setOpenError(null)
    setNotice(
      result.ok && result.image.restored && !result.image.pasted
        ? 'noticeRestored'
        : source.animated
          ? 'noticeMoving'
          : source.deep
            ? 'noticeDeep'
            : null,
    )
    trial.current = []
    lastSave.current = null
    setTool(null)
    setZoom(null)
    setInkStyle(firstStyle(info))
    setMarkerStyle(firstMarkerStyle(info))
    setBlockSize(Math.max(8, Math.round(Math.max(info.width, info.height) / 60)))
    setBrushWidth(Math.max(6, Math.round(Math.max(info.width, info.height) / 50)))
    notes.select(null)
    setNeighbors(await window.imageApi.neighbors())
  }

  const putFacesAway = () => {
    pendingFaces.current = null
    setFaces(null)
    setTool(null)
  }

  const dropTrial = () => {
    if (pendingFaces.current?.marks.length) {
      putFacesAway()
      return true
    }
    if (trial.current.length === 0) return false
    trial.current = []
    doc.tryOut([])
    setTrialRound((round) => round + 1)
    return true
  }

  /** Runs a change to the picture; when that gave it another size, it is shown whole again. */
  const change = async (run: () => Promise<void>): Promise<void> => {
    const { width, height } = doc.getView()!.info
    notes.select(null)
    await run()
    const { info } = doc.getView()!
    if (info.width === width && info.height === height) return
    setZoom(null)
    setRatio('free')
    setCrop({ x: 0, y: 0, width: info.width, height: info.height })
  }

  const apply = async (...commands: ImageCommand[]): Promise<void> => {
    trial.current = []
    await change(() => doc.apply(commands[0].op, commands)).catch(fail)
  }

  /** The next line may start before this one is in the picture: handwriting does not wait. */
  const addStroke = (stroke: Stroke): void => {
    const command: ImageCommand =
      tool === 'erase'
        ? { op: 'erase', path: pathOf(stroke) }
        : tool === 'mosaic'
          ? { op: 'mosaic', blockSize, path: pathOf(stroke) }
          : strokeCommand(stroke)
    setStrokes((now) => [...now, stroke])
    strokesDone.current = change(() => doc.apply(command.op, [command]))
      .catch(fail)
      .then(() => setStrokes((now) => now.filter((s) => s !== stroke)))
  }

  const coverFaces = async (): Promise<void> => {
    const pending = pendingFaces.current
    putFacesAway()
    const { commands, drawn } = coverEdit(pending?.marks ?? [], pending?.cover ?? cover)
    if (commands.length === 0) return
    await change(() => doc.apply('faces', commands, drawn)).catch(fail)
  }

  const findFaces = async (): Promise<void> => {
    const { head, width, height } = doc.getView()!.info
    setFaces(null)
    const found = await engine.call('faces')
    if (doc.getView()!.info.head === head) setFaces(marksOf(found, { width, height }))
  }

  /** What was tried out is kept when the user goes on to something else: it is what the window shows. */
  const settleEdits = async (): Promise<void> => {
    await strokesDone.current
    if (pendingFaces.current?.marks.some((mark) => mark.covered)) await coverFaces()
    if (trial.current.length > 0) await apply(...trial.current)
    if (notes.live) await notes.keep(notes.live)
  }

  const pickTool = async (next: Tool | null): Promise<void> => {
    await settleEdits()
    const { width, height } = doc.getView()!.info
    if (next === 'crop') {
      setRatio('free')
      setCrop({ x: 0, y: 0, width, height })
    }
    if (next) notes.select(null)
    setTool(next)
    if (next === 'faces') await findFaces().catch(fail)
  }

  const edit: EditActions = {
    tryOut: (commands) => {
      trial.current = commands
      doc.tryOut(commands)
    },
    applyTrial: () => void apply(...trial.current),
    apply: (...commands) => void apply(...commands),
    close: () => void pickTool(null),
  }

  const undo = async (by: 'undo' | 'redo'): Promise<void> => {
    if (!dropTrial()) await change(() => doc[by]()).catch(fail)
  }

  const askHowToSave = (initial: SaveChoice): Promise<SaveChoice | null> =>
    new Promise((resolve) => {
      askedSave.current = resolve
      setSaveDialog(initial)
    })

  const save = async (mode: SaveMode): Promise<boolean> => {
    if (saving || !doc.getView()) return false
    setSaving(true)
    try {
      await settleEdits()
      const { filePath, source, dirty, info } = doc.getView()!
      const own = filePath ? saveFormatOfPath(filePath) : null
      const inPlace = mode === 'save' && own !== null && !source.animated
      if (inPlace && !dirty) return true

      const usual = { ...(lastSave.current ?? PLAIN_SAVE), format: own ?? 'png' }
      const choice = inPlace ? usual : await askHowToSave(usual)
      if (!choice) return false
      if (choice.format === 'jpeg' && !(await doc.isOpaque())) {
        if (!(await window.imageApi.confirmFlatten())) return false
      }
      const target = await window.imageApi.saveTarget({
        mode: inPlace ? 'save' : 'save-as',
        format: choice.format,
        keepOriginal: source.animated,
      })
      if (!target.ok) {
        if (!target.canceled) setToast({ text: t('failSave'), detail: target.error })
        return false
      }
      const { bytes } = await doc.encode({ ...choice, format: target.format })
      const saved = await window.imageApi.save(target.token, bytes)
      if (!saved.ok) {
        if (!saved.canceled) setToast({ text: t('failSave'), detail: saved.error })
        return false
      }
      lastSave.current = choice
      doc.markSaved(saved.filePath, saved.sizeBytes, info.head)
      setNeighbors(await window.imageApi.neighbors())
      return true
    } catch (err) {
      console.error('[image]', err)
      const key = failureKey(err, 'failSave')
      const detail = key === 'failSave' ? (err as Error).message : t(key)
      setToast({ text: t('failSave'), detail })
      return false
    } finally {
      doc.dropEncoded()
      setSaving(false)
    }
  }

  const step = async (by: -1 | 1): Promise<void> => {
    if (saving) return
    await settleEdits()
    const result = await window.imageApi.step(by)
    if (result) await open(result)
  }

  const copy = async (): Promise<void> => {
    await settleEdits()
    const copied = await window.imageApi.copyImage(await doc.toPng()).catch(() => false)
    setToast({ text: t(copied ? 'copied' : 'failCopy') })
  }

  const pasteNew = async (): Promise<void> => {
    if (!(await window.imageApi.openClipboard())) setToast({ text: t('pasteNothing') })
  }

  const onPaste = (e: ClipboardEvent): void => {
    if (saveDialog || printing || manyPhotos || e.defaultPrevented) return
    if (e.target instanceof Element && e.target.closest('input, textarea, .ai-dock')) return
    if (isPastedPicture(e.clipboardData)) void pasteNew()
  }

  const latestSettle = useLatest(settleEdits)
  const latestChange = useLatest(change)
  const aiHost = useMemo(
    (): ImageAiHost => ({
      view: doc.getView,
      selected: () => selectedNote.current,
      settle: latestSettle,
      edit: (commands, drawn) => latestChange(() => doc.apply('ai', commands, drawn)),
      faces: () => engine.call('faces'),
      takeBack: async (steps, { source, head }) => {
        await latestSettle()
        const view = doc.getView()
        if (view?.source !== source || view.info.head !== head) return false
        for (let i = 0; i < steps; i++) await latestChange(() => doc.undo())
        return true
      },
      shrunk: (width, height) => doc.shrunk(width, height),
      preview: (commands, maxSide) => doc.preview(commands, maxSide),
    }),
    [doc, engine, latestSettle, latestChange],
  )

  const printJob = async (): Promise<ImagePrintJob> => {
    await settleEdits()
    const { info, filePath } = doc.getView()!
    const { width, height } = info
    const shrink = Math.min(1, PRINT_SIDE / Math.max(width, height))
    const bitmap = await doc.shrunk(Math.round(width * shrink), Math.round(height * shrink))
    const title = filePath?.split(/[\\/]/).at(-1) ?? t('appName')
    return { title, width, height, ...(await packed(bitmap, PRINT_QUALITY)) }
  }

  const askPrint = async (destination?: string): Promise<void> => {
    if (printing || saving) return
    await printJob().then((job) => setPrinting({ job, destination }), fail)
  }

  const printNow = async (printer: string): Promise<void> => {
    setToast({ text: printLayoutText(lang, 'quickPrintSending', { printer }) })
    try {
      const done = await window.imageApi.print.layout.print({
        options: createDefaultOptions(),
        editor: await printJob(),
        job: { deviceName: '', copies: 1, collate: true, duplex: 'simplex' },
      })
      if (done.ok) setToast({ text: printLayoutText(lang, 'quickPrintSent', { printer }) })
      else if (!('aborted' in done)) setToast({ text: t('failPrint', { error: done.error }) })
    } catch (err) {
      fail(err)
    }
  }

  const runMenu = (command: ImageMenuCommand): void => {
    if (!view) return
    if (command === 'undo' || command === 'redo') void undo(command)
    else if (command === 'copy') void copy()
    else if (command === 'print') void askPrint()
    else if (command === 'zoom-fit') setZoom(null)
    else zoomBy(command === 'zoom-in' ? 1 : -1)
  }

  const escape = (): void => {
    if (dropTrial()) return
    if (notes.selected !== null) notes.select(null)
    else void pickTool(null)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!view || saveDialog || printing || manyPhotos || e.defaultPrevented) return
    if (e.target instanceof Element && e.target.closest('.ai-dock')) return
    const field = e.target instanceof HTMLElement && e.target.closest('input, textarea')
    if (e.ctrlKey || e.metaKey) {
      const command = (
        {
          z: e.shiftKey ? 'redo' : 'undo',
          y: 'redo',
          c: 'copy',
          '=': 'zoom-in',
          '+': 'zoom-in',
          '-': 'zoom-out',
          '0': 'zoom-fit',
        } as Record<string, ImageMenuCommand | undefined>
      )[e.key.toLowerCase()]
      const typing = field && (field as HTMLInputElement).type !== 'range'
      if (!command || typing) return
      e.preventDefault()
      runMenu(command)
      return
    }
    if (e.altKey || field) return
    if (e.key === 'Escape') escape()
    else if (e.key === 'Enter' && tool === 'crop') void cropNow()
    else if ((e.key === 'Delete' || e.key === 'Backspace') && notes.selected !== null) {
      void notes.remove(notes.selected).catch(fail)
    } else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !tool)) void step(-1)
    else if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !tool)) void step(1)
    else return
    e.preventDefault()
  }

  const cropNow = async (): Promise<void> => {
    const { width, height } = doc.getView()!.info
    const frame = wholePixels(crop, { width, height })
    setTool(null)
    if (frame.width !== width || frame.height !== height) await apply({ op: 'crop', ...frame })
  }

  const writeCopy = async (): Promise<void> => {
    const png = await doc.recoveryCopy()
    if (png) await window.imageApi.writeRecoveryCopy(png)
  }

  const latestOpen = useLatest(open)
  const latestSave = useLatest(save)
  const latestMenu = useLatest(runMenu)
  const latestKey = useLatest(onKeyDown)
  const latestPaste = useLatest(onPaste)
  useEffect(() => {
    const api = window.imageApi
    void api.load().then(latestOpen)
    const copyTimer = window.setInterval(() => void writeCopy(), RECOVERY_INTERVAL_MS)
    window.addEventListener('keydown', latestKey)
    window.addEventListener('paste', latestPaste)
    const stops = [
      api.onSaveRequest((mode) => void latestSave(mode).then(api.sendSaveRequestAck)),
      api.onMenuCommand(latestMenu),
      api.onFileRenamed((path) => doc.setFilePath(path)),
      api.onRecoveryCopyNow(() => void writeCopy().finally(api.sendRecoveryCopyNowDone)),
    ]
    return () => {
      window.clearInterval(copyTimer)
      window.removeEventListener('keydown', latestKey)
      window.removeEventListener('paste', latestPaste)
      stops.forEach((stop) => stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // covers in sight look done: leaving without them would give the faces away
  const coversPending = tool === 'faces' && !!faces?.some((mark) => mark.covered)
  const dirty = coversPending || (view?.dirty ?? false)
  useEffect(() => window.imageApi.setDirty(dirty), [dirty])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (openError) {
    return (
      <div className="im-empty" role="alert">
        <h1>{t('failOpen')}</h1>
        <p>{openError}</p>
      </div>
    )
  }
  if (!view || !inkStyle || !markerStyle) return <div className="im-empty">{t('loading')}</div>

  const { info } = view
  const ready = !view.busy && !saving
  const editable = view.moving === null
  const noteLayer = info.layers.find((layer) => layer.id === notes.selected)
  const note = notes.live?.note ?? (noteLayer ? noteOfLayer(noteLayer) : null)
  const noteKind: DrawTool | null = note?.kind ?? (isDrawTool(tool) ? tool : null)
  const [style, setStyle] =
    noteKind === 'marker' ? [markerStyle, setMarkerStyle] : [inkStyle, setInkStyle]

  const restyle = (next: NoteStyle, done: boolean): void => {
    setStyle(next)
    if (note) changeNote(withStyle(note, next), done)
  }

  const changeNote = (changed: Note, done: boolean): void => {
    const live = {
      note: changed,
      layer: notes.live ? notes.live.layer : noteLayer!.id,
      typing: notes.live?.typing ?? false,
    }
    if (done && !live.typing) void notes.keep(live).catch(fail)
    else notes.show(live)
  }

  const editFirstFrame = (): void => {
    doc.editFirstFrame()
    setNotice(null)
  }

  const newNote = (kind: Note['kind'], at: Point): Note => {
    const blank: Note =
      kind === 'text'
        ? { kind, at, text: '', size: 0, color: '', bold: false, plate: null }
        : kind === 'number'
          ? { kind, at, value: nextNumber(info.layers), size: 0, color: '' }
          : { kind, from: at, to: at, color: '', width: 0 }
    return withStyle(blank, style)
  }

  const stageMode: StageMode =
    tool === 'crop'
      ? { kind: 'crop', frame: crop, ratio: ratioOf(ratio, info) }
      : tool === 'faces' && faces
        ? {
            kind: 'faces',
            marks: faces,
            cover,
            onToggle: (id) => setFaces(toggled(faces, id)),
          }
        : tool === 'pen' || tool === 'marker'
          ? {
              kind: 'stroke',
              color: style.color,
              width: style.width,
              opacity: tool === 'marker' ? MARKER_OPACITY : 1,
            }
          : tool === 'erase' || (tool === 'mosaic' && mosaicBrush)
            ? { kind: 'stroke', width: brushWidth, ...BRUSH_MARK }
            : tool === 'mosaic' || isDrawTool(tool)
              ? { kind: tool }
              : { kind: 'look' }

  const brushSize = (
    <Slider
      label={t('brushSize')}
      value={brushWidth}
      min={4}
      max={Math.max(brushWidth, Math.round(Math.max(info.width, info.height) / 8))}
      unit="px"
      onChange={setBrushWidth}
    />
  )
  const trialKey = `${info.head}:${trialRound}`
  const panel = noteKind ? (
    <NotePanel
      kind={noteKind}
      hint={t(note ? 'noteHint' : DRAW_HINT[noteKind])}
      style={note ? styleOf(note, style) : style}
      longestSide={Math.max(info.width, info.height)}
      number={
        note?.kind === 'number'
          ? { value: note.value, onChange: (value) => changeNote({ ...note, value }, true) }
          : undefined
      }
      onChange={(next) => restyle(next, false)}
      onDone={(next) => restyle(next, true)}
      onDelete={noteLayer && (() => void notes.remove(noteLayer.id).catch(fail))}
    />
  ) : tool === 'crop' ? (
    <CropPanel
      frame={wholePixels(crop, info)}
      ratio={ratio}
      onRatio={(next) => {
        setRatio(next)
        setCrop(
          fitRatio({ x: 0, y: 0, width: info.width, height: info.height }, ratioOf(next, info)),
        )
      }}
      onApply={() => void cropNow()}
      onCancel={() => setTool(null)}
    />
  ) : tool === 'mosaic' ? (
    <MosaicPanel
      blockSize={blockSize}
      onBlockSize={setBlockSize}
      brush={mosaicBrush}
      onBrush={setMosaicBrush}
      brushSize={brushSize}
    />
  ) : tool === 'erase' ? (
    <>
      <p className="im-hint">{t('eraseHint')}</p>
      {brushSize}
    </>
  ) : tool === 'faces' ? (
    <>
      <CoverChoice cover={cover} onCover={setCover} />
      <FaceSummary marks={faces} onMarks={setFaces} />
      <PanelActions>
        <button type="button" className="im-btn" onClick={putFacesAway}>
          {t('cancel')}
        </button>
        <button
          type="button"
          className="im-btn primary"
          disabled={!faces?.some((mark) => mark.covered)}
          onClick={() => void coverFaces()}
        >
          {t('apply')}
        </button>
      </PanelActions>
      <div className="im-batch-entry">
        <p className="im-hint">{t('facesLocal')}</p>
        <button type="button" className="im-btn" onClick={() => setManyPhotos('faces')}>
          {t('batchOpen')}
        </button>
      </div>
    </>
  ) : tool === 'many' ? (
    <>
      <p className="im-hint">{t('manyHint')}</p>
      {MANY_PHOTOS.map(([which, title]) => (
        <button
          key={which}
          type="button"
          className="im-btn large"
          onClick={() => setManyPhotos(which)}
        >
          {t(title)}
        </button>
      ))}
    </>
  ) : tool === 'info' ? (
    <InfoPanel view={view} />
  ) : tool === 'turn' ? (
    <TurnPanel key={trialKey} edit={edit} />
  ) : tool === 'resize' ? (
    <ResizePanel key={trialKey} view={view} edit={edit} />
  ) : tool === 'adjust' ? (
    <AdjustPanel key={trialKey} edit={edit} />
  ) : tool === 'cutout' ? (
    <CutoutPanel key={trialKey} edit={edit} />
  ) : null

  return (
    <div className="im-app">
      <Ribbon
        ai={aiOn ? aiDock : null}
        tool={tool}
        ready={ready}
        editable={editable}
        canUndo={ready && info.position > 0}
        canRedo={ready && info.position < info.history.length}
        status={t(saving && !saveDialog ? 'statusSaving' : dirty ? 'statusUnsaved' : 'statusSaved')}
        onTool={(next) => void pickTool(next)}
        onSave={() => void save('save')}
        onSaveAs={() => void save('save-as')}
        onUndo={() => void undo('undo')}
        onRedo={() => void undo('redo')}
        onCopy={() => void copy()}
        onPaste={() => void pasteNew()}
        onAskPrint={(destination) => void askPrint(destination)}
        onPrintNow={printNow}
        onNotice={(text) => setToast({ text })}
      />
      {notice && (
        <div className="im-notice" role="status">
          <span>{t(notice)}</span>
          {!editable && (
            <button type="button" className="im-btn" onClick={editFirstFrame}>
              {t('editFirstFrame')}
            </button>
          )}
          <button type="button" className="im-btn" onClick={() => setNotice(null)}>
            {t('close')}
          </button>
        </div>
      )}
      <div className="im-main">
        {aiOn && <AiDock dock={aiDock} host={aiHost} filePath={view.filePath} />}
        <div className="im-body">
          <Stage
            view={view}
            viewport={viewport}
            size={stageSize}
            mode={stageMode}
            waiting={saving || (view.busy && stageMode.kind !== 'stroke')}
            live={notes.live}
            strokes={strokes}
            selected={notes.selected}
            newNote={newNote}
            onSize={setStageSize}
            onPan={setZoom}
            onWheelZoom={zoomBy}
            onCropFrame={setCrop}
            onRegion={(region) =>
              faces && tool === 'faces'
                ? setFaces(withMark(faces, region, info))
                : void apply({ op: 'mosaic', blockSize, region })
            }
            onStroke={addStroke}
            onSelect={notes.select}
            onLive={notes.show}
            onKeep={(live) => void notes.keep(live).catch(fail)}
          />
          {panel && (
            <aside className="im-panel" aria-label={t(TOOL_LABEL[noteKind ?? tool!])}>
              <h2>{t(TOOL_LABEL[noteKind ?? tool!])}</h2>
              {panel}
            </aside>
          )}
          {(view.busy || saving) && (
            <div className="im-busy" role="status" aria-label={t('working')} />
          )}
        </div>
      </div>
      <StatusBar
        size={view.shown}
        scale={viewport.scale}
        neighbors={neighbors}
        onStep={(by) => void step(by)}
        onZoom={zoomBy}
        onActualSize={() => zoomTo(1)}
        onFit={() => setZoom(null)}
      />
      {saveDialog && (
        <SaveDialog
          initial={saveDialog}
          make={(choice) => doc.encode(choice)}
          onAnswer={(choice) => {
            setSaveDialog(null)
            askedSave.current?.(choice)
            askedSave.current = null
          }}
        />
      )}
      {printing && (
        <PrintDialog
          {...printing}
          onClose={() => setPrinting(null)}
          onMessage={(text) => setToast({ text })}
        />
      )}
      {manyPhotos === 'faces' && (
        <FaceBatch cover={cover} onCover={setCover} onClose={() => setManyPhotos(null)} />
      )}
      {manyPhotos === 'stitch' && <StitchPhotos onClose={() => setManyPhotos(null)} />}
      {manyPhotos === 'convert' && <ConvertPhotos onClose={() => setManyPhotos(null)} />}
      {toast && (
        <div className="im-toast" role="status">
          {toast.text}
          {toast.detail && <small>{toast.detail}</small>}
        </div>
      )}
    </div>
  )
}
