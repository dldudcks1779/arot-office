/**
 * Export, print and the preview picture, as the editor runs them.
 *
 * - Picture (PNG or SVG) and PDF: the sheet on screen, as it is drawn (folded
 *   branches folded), the whole sheet and not only the part in view.
 * - Markdown outline: every sheet of the file, from the map as it stands now
 *   (unsaved edits included, folding ignored): the engine's `sheetsToOutline`.
 * - Print: the sheet on screen on one landscape A4 page. Print (File menu,
 *   Ctrl/Cmd+P, the tab menu) makes that page, then opens the print dialog
 *   (`PrintDialog.tsx`): with nothing changed there the page goes to the
 *   system's print dialog as before, with a page layout option on it goes to
 *   the shared print layout. The toolbar has the four exports.
 * - Save As lists the same four types after .xmind. Picking one writes that
 *   export, as here, to the path the Save As dialog returned (no second
 *   dialog); the map keeps its file and its unsaved state.
 * - The preview picture a save writes into the file: the first sheet, made
 *   only for a save that changes the file. When it cannot be made, or takes
 *   too long, the save goes ahead without one and the file keeps its old one.
 *
 * All of them come out in the map's own colours, the same whether the app is
 * light or dark (`render.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createDefaultOptions } from '@genoffice/print-layout/plan'
import { t as translate, type StringKey } from '../i18n/locale'
import type { DocumentSession } from '../document/session'
import { setThumbnailProvider } from '../document/thumbnail'
import type { MapController } from '../map/controller'
import type { ExportFormat, ExportResult, MindmapPrintJob } from '../../shared/ipc'
import { documentName, sheetExportName } from './names'
import { pictureScale, snapshotPage, snapshotPng, snapshotSvg, thumbnailScale } from './render'
import { type MapSnapshot, snapshotSheet, type SnapshotOptions } from './snapshot'

export interface MapExportHost {
  session: DocumentSession | null
  /** the drawn sheets, by sheet key */
  controllers: { readonly current: ReadonlyMap<string, MapController> }
  /** the sheet on screen */
  activeKey: string | null
  /** the file the map is saved in, if any */
  path: string | null
  /** takes what is being typed and what the screen shows into the map */
  flushAll(): void
  /** a short message in the status line */
  say(key: StringKey): void
}

/** A preview picture not made by then is left out of the save. */
export const THUMBNAIL_TIMEOUT_MS = 4000

/** The still copy of a drawn sheet, pictures read from the map's own file. */
export function snapshotOf(
  session: DocumentSession,
  controller: MapController,
  options?: SnapshotOptions,
): Promise<MapSnapshot | null> {
  return snapshotSheet(
    { mind: controller.mind, readEntry: (name) => session.document.readEntry(name) },
    options,
  )
}

/**
 * The preview picture for a save: the first sheet as a small PNG. Null, and
 * so no new picture, when the save changes nothing, when the first sheet has
 * not been drawn, and when it fails or does not finish in time.
 */
export async function thumbnailFor(
  session: DocumentSession | null,
  controllers: ReadonlyMap<string, MapController>,
  timeoutMs = THUMBNAIL_TIMEOUT_MS,
): Promise<Uint8Array | null> {
  if (!session || !session.document.changed) return null
  const first = session.tabs()[0]
  const controller = first ? controllers.get(first.key) : undefined
  if (!controller) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  const made = (async () => {
    const snapshot = await snapshotOf(session, controller, { pictureWaitMs: timeoutMs / 2 })
    if (!snapshot) return null
    return snapshotPng(snapshot, thumbnailScale(snapshot.width, snapshot.height))
  })()
  try {
    return await Promise.race([made, late])
  } finally {
    clearTimeout(timer)
  }
}

/** The name of the map, as the save dialog of an export offers it. */
function mapNameOf(session: DocumentSession, path: string | null): string {
  const first = session.tabs()[0]
  return documentName({
    path,
    firstRootTitle: first ? session.view(first.key).root.title : '',
    defaultRootTitle: translate('centralTopic'),
    untitled: translate('untitled'),
  })
}

function report(say: (key: StringKey) => void, result: ExportResult): void {
  if (!result.ok) {
    console.error('[mindmap] export failed:', result.error)
    say('exportFailed')
  } else if ('path' in result) {
    say('exportDone')
  }
}

const nextTurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export interface MapExport {
  /** `path`: the file Save As picked for this export; the export then asks nothing */
  exportAs(format: ExportFormat, path?: string): void
  copyImage(): void
  /** makes the page of the sheet on screen and opens the print dialog with it */
  print(initialDestination?: string): void
  /** prints the active sheet immediately to the OS default printer (1 copy, default layout) */
  quickPrint(): Promise<{ ok: true } | { ok: false; error: string }>
}

/** The print dialog, while it is open. */
export interface MapPrintState {
  /** the page made when Print was asked for; null while no dialog is open */
  job: MindmapPrintJob | null
  /** optional destination pre-selected when opened from Quick Print menu */
  initialDestination?: string
  /** nothing changed in the dialog: the page goes to the print as before */
  printPlain(html: string): void
  close(): void
}

/**
 * Wires export, print and the preview picture to the editor. Exports and
 * print run one after the other: one asked for while another runs waits for
 * it, so a menu command is never lost.
 */
export function useMapExport(host: MapExportHost): MapExport & { printing: MapPrintState } {
  const hostRef = useRef(host)
  hostRef.current = host
  /** the page of an open print dialog */
  const [printJob, setPrintJob] = useState<{
    job: MindmapPrintJob
    initialDestination?: string
  } | null>(null)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const copyRevision = useRef(0)
  const inTurn = useCallback((task: () => Promise<void>): void => {
    queue.current = queue.current.then(task, task)
  }, [])

  /** The sheet on screen as a still copy, after what is being typed went in. */
  const activeSnapshot = useCallback(async (): Promise<{
    snapshot: MapSnapshot
    name: string
  } | null> => {
    const current = hostRef.current
    const session = current.session
    const key = current.activeKey
    const controller = key ? current.controllers.current.get(key) : undefined
    if (!session || !key || !controller) return null
    current.flushAll()
    await nextTurn()
    const snapshot = await snapshotOf(session, controller)
    if (!snapshot) return null
    const tabs = session.tabs()
    const title = tabs.find((tab) => tab.key === key)?.title ?? ''
    return {
      snapshot,
      name: sheetExportName(mapNameOf(session, current.path), title, tabs.length),
    }
  }, [])

  const exportAs = useCallback(
    async (format: ExportFormat, path?: string): Promise<void> => {
      const current = hostRef.current
      const session = current.session
      if (!session) return
      const api = window.mindmapApi
      const to = path === undefined ? {} : { path }
      try {
        if (format === 'markdown') {
          current.flushAll()
          const text = session.outline()
          report(
            current.say,
            await api.exportMarkdown({
              text,
              suggestedName: mapNameOf(session, current.path),
              ...to,
            }),
          )
          return
        }
        const taken = await activeSnapshot()
        if (!taken) throw new Error('the sheet is not drawn')
        if (format === 'png') {
          const { snapshot } = taken
          const bytes = await snapshotPng(snapshot, pictureScale(snapshot.width, snapshot.height))
          report(current.say, await api.exportPng({ bytes, suggestedName: taken.name, ...to }))
        } else if (format === 'svg') {
          // drawn at its own size: an SVG scales without loss
          const svg = snapshotSvg(taken.snapshot, 1)
          report(current.say, await api.exportSvg({ svg, suggestedName: taken.name, ...to }))
        } else {
          const html = snapshotPage(taken.snapshot)
          report(current.say, await api.exportPdf({ html, suggestedName: taken.name, ...to }))
        }
      } catch (error) {
        console.error('[mindmap] export failed:', error)
        hostRef.current.say('exportFailed')
      }
    },
    [activeSnapshot],
  )

  const copyImage = useCallback(async () => {
    const current = hostRef.current
    const key = current.activeKey
    const controller = key ? current.controllers.current.get(key) : undefined
    if (!current.session || !controller) return
    const revision = ++copyRevision.current
    const selection = controller.selection()
    try {
      current.flushAll()
      const snapshot = await snapshotOf(current.session, controller, { selection })
      if (!snapshot) throw new Error('the selection is not drawn')
      const bytes = await snapshotPng(snapshot, pictureScale(snapshot.width, snapshot.height))
      if (revision !== copyRevision.current) return
      if (!(await window.mindmapApi.copyImage(bytes))) throw new Error('clipboard write failed')
      if (revision === copyRevision.current) current.say('copyImageDone')
    } catch (error) {
      if (revision !== copyRevision.current) return
      console.error('[mindmap] image copy failed:', error)
      current.say('copyImageFailed')
    }
  }, [])

  /** Print: the page is made now, from the sheet as it is; the dialog then decides the route. */
  const print = useCallback(
    async (initialDestination?: string): Promise<void> => {
      if (!hostRef.current.session) return
      try {
        const taken = await activeSnapshot()
        if (!taken) throw new Error('the sheet is not drawn')
        setPrintJob({
          job: { html: snapshotPage(taken.snapshot), suggestedName: taken.name },
          initialDestination,
        })
      } catch (error) {
        console.error('[mindmap] print failed:', error)
        hostRef.current.say('printFailed')
      }
    },
    [activeSnapshot],
  )

  const quickPrint = useCallback(async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!hostRef.current.session) return { ok: false, error: 'no document' }
    try {
      const taken = await activeSnapshot()
      if (!taken) return { ok: false, error: 'the sheet is not drawn' }
      const result = await window.mindmapApi.printLayout.print({
        options: createDefaultOptions(),
        editor: { html: snapshotPage(taken.snapshot), suggestedName: taken.name },
        job: { deviceName: '', copies: 1, collate: true, duplex: 'simplex' },
      })
      if (result.ok) return { ok: true }
      if ('aborted' in result) return { ok: true }
      return { ok: false, error: result.error }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }, [activeSnapshot])

  /** The print as it was before the dialog: the page to the system's print dialog. */
  const printPlain = useCallback(async (html: string): Promise<void> => {
    try {
      const result = await window.mindmapApi.print({ html })
      if (!result.ok) throw new Error(result.error)
    } catch (error) {
      console.error('[mindmap] print failed:', error)
      hostRef.current.say('printFailed')
    }
  }, [])

  const printing = useMemo<MapPrintState>(
    () => ({
      job: printJob?.job ?? null,
      initialDestination: printJob?.initialDestination,
      printPlain: (html) => {
        setPrintJob(null)
        inTurn(() => printPlain(html))
      },
      close: () => setPrintJob(null),
    }),
    [printJob, printPlain, inTurn],
  )

  useEffect(() => {
    const api = window.mindmapApi
    const offExport = api.onExportRequest((format) => inTurn(() => exportAs(format)))
    const offPrint = api.onPrintRequest(() => inTurn(() => print()))
    setThumbnailProvider(() =>
      thumbnailFor(hostRef.current.session, hostRef.current.controllers.current),
    )
    return () => {
      offExport()
      offPrint()
      setThumbnailProvider(null)
    }
  }, [exportAs, print, inTurn])

  // stable across renders: a save hands its Save As export pick to `exportAs`
  const commands = useMemo<MapExport>(
    () => ({
      exportAs: (format, path) => inTurn(() => exportAs(format, path)),
      copyImage,
      print: (initialDestination) => inTurn(() => print(initialDestination)),
      quickPrint,
    }),
    [exportAs, copyImage, print, quickPrint, inTurn],
  )
  return { ...commands, printing }
}
