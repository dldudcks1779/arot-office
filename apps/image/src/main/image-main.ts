/**
 * Main-process host of the image editor (`@genoffice/image`): the tab's view,
 * reading and writing the picture file, the neighbours in its folder, and the
 * crash-recovery copy. Pixels are the page's business; nothing here decodes.
 */
import { randomUUID } from 'node:crypto'
import { openSync, closeSync, readSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  BrowserWindow,
  WebContentsView,
  app,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  shell,
  type WebContents,
} from 'electron'
import {
  confirmOverwriteIfConflicted,
  createRecoveryStore,
  configuredDefaultSaveDir,
  isUntitledIdentity,
  newUntitledRecoveryId,
  recordDiskState,
  registerRecoveryEditor,
  resolveRecoveryOnOpen,
  showSaveDialogWithMemory,
  type RecoveryIdentity,
  type RecoveryStore,
  type SaveDiskState,
} from '@genoffice/electron-utils'
import { atomicWriteFile } from '@genoffice/electron-utils/atomic-write'
import { rendererUrl } from '@genoffice/electron-utils/renderer-scheme'
import { getUiLang } from '@genoffice/i18n'
import type { SaveFormat } from '@genoffice/image-engine'
import {
  SAVE_EXT,
  baseNameOf,
  saveFormatOfPath,
  sniffFormat,
  withFormatExt,
} from '../shared/formats'
import {
  IMAGE_CHANNELS,
  type ImageMenuCommand,
  type LoadResult,
  type Neighbors,
  type SaveMode,
  type SaveResult,
  type SaveTargetRequest,
  type SaveTargetResult,
} from '../shared/ipc'
import { registerAttachmentIpc } from './ai-attachments'
import { registerGenerateImageIpc } from './ai-image'
import { tm } from './i18n-main'
import { picturesIn, registerPhotosIpc } from './photos-main'
import { registerPrintIpc } from './print-main'

let preloadPath = ''

export function configureImageRuntime(options: { preloadPath: string }): void {
  preloadPath = options.preloadPath
}

interface ViewState {
  contents: WebContents
  filePath: string | null
  /** suggested place of the first save when the file of a restored copy is gone */
  saveBeside: string | null
  identity: RecoveryIdentity | null
  /** what to show instead of the file, when that was settled before the load */
  decided: Promise<Uint8Array | null> | null
  /** `decided` is a picture from the clipboard, not a copy kept from before a crash */
  pasted: boolean
  dirty: boolean
  disk: SaveDiskState | null
  saveTargets: Map<string, { filePath: string; format: SaveFormat }>
  saveWaiter: ((ok: boolean) => void) | null
  copyWaiter: (() => void) | null
}

const views = new Map<number, ViewState>()

/** How long an ending OS session waits for a page to hand over its copy. */
const COPY_NOW_MS = 5_000

let recoveryStore: RecoveryStore | null = null

function store(): RecoveryStore {
  recoveryStore ??= createRecoveryStore({ userDataDir: () => app.getPath('userData') })
  return recoveryStore
}

function ownerOf(contents: WebContents): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow() ?? undefined
}

function ask(contents: WebContents, options: Electron.MessageBoxOptions): Promise<number> {
  const owner = ownerOf(contents)
  const asked = owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options)
  return asked.then((answer) => answer.response)
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Why the file cannot open, in the user's language; null when it looks like a picture. */
export function imageOpenRefusal(filePath: string): string | null {
  const head = new Uint8Array(16)
  try {
    const file = openSync(filePath, 'r')
    try {
      readSync(file, head, 0, head.length, 0)
    } finally {
      closeSync(file)
    }
  } catch {
    return tm('failUnreadable')
  }
  return sniffFormat(head) ? null : tm('failNotPicture')
}

/** An edit a crash left behind: brought back when the user wants it, asking if that is still open. */
async function keptCopy(view: ViewState): Promise<Uint8Array | null> {
  if (!view.identity) return null
  const answer = await resolveRecoveryOnOpen({
    store: store(),
    identity: view.identity,
    dialog,
    parent: ownerOf(view.contents),
    lang: getUiLang(),
  })
  return answer.action === 'restore' ? new Uint8Array(answer.bytes) : null
}

async function load(view: ViewState): Promise<LoadResult> {
  const restored = await (view.decided ?? keptCopy(view))
  view.decided = null
  if (!view.filePath) {
    if (!restored) return { ok: false, error: tm('failUnreadable') }
    return {
      ok: true,
      image: {
        filePath: null,
        bytes: restored,
        sizeBytes: restored.length,
        restored: true,
        pasted: view.pasted,
      },
    }
  }
  try {
    const onDisk = await readFile(view.filePath)
    view.disk = await recordDiskState(view.filePath, onDisk)
    return {
      ok: true,
      image: {
        filePath: view.filePath,
        bytes: restored ?? onDisk,
        sizeBytes: onDisk.length,
        restored: restored !== null,
      },
    }
  } catch {
    return { ok: false, error: tm('failUnreadable') }
  }
}

async function neighbors(filePath: string): Promise<(Neighbors & { names: string[] }) | null> {
  const names = await picturesIn(dirname(filePath))
  const index = names.indexOf(basename(filePath))
  return index < 0 ? null : { index, total: names.length, names }
}

function showFile(view: ViewState, filePath: string): void {
  view.filePath = filePath
  view.saveBeside = null
  view.identity = { kind: 'image', filePath }
  fileShownHook?.(view.contents, filePath)
}

async function step(view: ViewState, by: -1 | 1): Promise<LoadResult | null> {
  if (!view.filePath) return null
  const around = await neighbors(view.filePath)
  const next = around?.names[around.index + by]
  if (!next || !(await settleUnsaved(view))) return null
  view.dirty = false
  if (view.identity) store().deleteCopy(view.identity, 'closedClean')
  showFile(view, join(dirname(view.filePath), next))
  return load(view)
}

async function saveTarget(view: ViewState, request: SaveTargetRequest): Promise<SaveTargetResult> {
  const own = view.filePath && saveFormatOfPath(view.filePath)
  const format = request.format ?? own
  if (!format) return { ok: false, error: 'no format to save in' }

  let filePath = view.filePath
  if (!filePath || request.mode === 'save-as' || request.keepOriginal || !own) {
    const beside = view.filePath ?? view.saveBeside
    const name = beside ? baseNameOf(beside) : tm('untitled')
    const picked = await showSaveDialogWithMemory(dialog, ownerOf(view.contents), {
      title: tm('dlgSaveTitle'),
      defaultPath: join(
        beside ? dirname(beside) : configuredDefaultSaveDir(app),
        `${name}.${SAVE_EXT[format]}`,
      ),
      filters: [{ name: format.toUpperCase(), extensions: [SAVE_EXT[format]] }],
    })
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true }
    filePath = withFormatExt(picked.filePath, format)
  }
  const token = randomUUID()
  view.saveTargets.set(token, { filePath, format })
  return { ok: true, token, filePath, format }
}

async function save(view: ViewState, token: unknown, bytes: unknown): Promise<SaveResult> {
  const target = view.saveTargets.get(String(token))
  view.saveTargets.delete(String(token))
  if (!target) return { ok: false, error: 'unknown save target' }
  if (!(bytes instanceof Uint8Array) || sniffFormat(bytes) !== target.format) {
    return { ok: false, error: `refused to write bytes that are not ${target.format}` }
  }
  const { filePath } = target
  try {
    if (filePath === view.filePath && view.disk) {
      const answer = await confirmOverwriteIfConflicted({
        path: filePath,
        recorded: view.disk,
        parent: ownerOf(view.contents) ?? null,
        lang: getUiLang(),
      })
      if (answer !== 'proceed') return { ok: false, canceled: true }
    }
    await atomicWriteFile(filePath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    view.disk = await recordDiskState(filePath, bytes)
  } catch (err) {
    return { ok: false, error: errorText(err) }
  }
  if (view.identity) store().deleteCopy(view.identity, 'saved')
  view.dirty = false
  showFile(view, filePath)
  fileSavedHook?.(view.contents, filePath)
  return { ok: true, filePath, sizeBytes: bytes.length }
}

/** Asks about unsaved changes. True when the picture may be left. */
async function settleUnsaved(view: ViewState): Promise<boolean> {
  if (!view.dirty) return true
  const answer = await ask(view.contents, {
    type: 'question',
    buttons: [tm('btnSave'), tm('btnDontSave'), tm('btnCancel')],
    defaultId: 0,
    cancelId: 2,
    message: tm('closeUnsavedMsg'),
    detail: tm('closeUnsavedDetail'),
  })
  if (answer === 2) return false
  if (answer === 0) return imageTriggerSave(view.contents, 'save')
  imageMarkDontSave(view.contents)
  return true
}

async function writeCopy(view: ViewState, png: unknown): Promise<void> {
  if (!(png instanceof Uint8Array) || !view.identity || !view.dirty) return
  const shown = view.filePath ?? view.saveBeside
  await store().writeCopy(view.identity, Buffer.from(png), {
    title: shown ? basename(shown) : tm('untitled'),
    ...(isUntitledIdentity(view.identity) && shown ? { originalPath: shown } : {}),
  })
}

function copyNow(view: ViewState): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, COPY_NOW_MS)
    view.copyWaiter = () => {
      clearTimeout(timer)
      resolve()
    }
    view.contents.send(IMAGE_CHANNELS.recoveryCopyNow)
  })
}

let registered = false

export function registerImageIpc(): void {
  if (registered) return
  registered = true

  registerAttachmentIpc((id) => views.get(id)?.filePath ?? undefined)
  registerGenerateImageIpc()
  registerPrintIpc(
    (id) => views.get(id)?.filePath ?? undefined,
    (id) => views.has(id),
  )
  registerPhotosIpc((id) => views.get(id), ownerOf)

  const handle = (channel: string, run: (view: ViewState, ...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      const view = views.get(event.sender.id)
      if (!view) throw new Error('not an image tab')
      return run(view, ...args)
    })
  }
  const on = (channel: string, run: (view: ViewState, ...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args) => {
      const view = views.get(event.sender.id)
      if (view) run(view, ...args)
    })
  }

  handle(IMAGE_CHANNELS.load, load)
  handle(IMAGE_CHANNELS.step, (view, by) => step(view, by === -1 ? -1 : 1))
  handle(IMAGE_CHANNELS.neighbors, async (view): Promise<Neighbors | null> => {
    const around = view.filePath ? await neighbors(view.filePath) : null
    return around && { index: around.index, total: around.total }
  })
  handle(IMAGE_CHANNELS.saveTarget, (view, request) =>
    saveTarget(view, request as SaveTargetRequest),
  )
  handle(IMAGE_CHANNELS.save, save)
  handle(IMAGE_CHANNELS.copyImage, (_view, png) => {
    const image = nativeImage.createFromBuffer(Buffer.from(png as Uint8Array))
    if (image.isEmpty()) return false
    clipboard.writeImage(image)
    return true
  })
  handle(IMAGE_CHANNELS.openClipboard, () => openClipboardHook?.() ?? false)
  handle(IMAGE_CHANNELS.openNew, (_view, png) => {
    if (!(png instanceof Uint8Array) || sniffFormat(png) !== 'png') throw new Error('not a PNG')
    openNewHook?.(png)
  })
  handle(IMAGE_CHANNELS.confirmFlatten, async (view) => {
    const answer = await ask(view.contents, {
      type: 'question',
      buttons: [tm('btnSave'), tm('btnCancel')],
      defaultId: 0,
      cancelId: 1,
      message: tm('flattenMsg'),
      detail: tm('flattenDetail'),
    })
    return answer === 0
  })
  handle(IMAGE_CHANNELS.recoveryCopy, writeCopy)
  on(IMAGE_CHANNELS.showInFolder, (view) => {
    if (view.filePath) shell.showItemInFolder(view.filePath)
  })
  on(IMAGE_CHANNELS.dirtyChanged, (view, dirty) => {
    const was = view.dirty
    view.dirty = dirty === true
    // undone back to what is on disk: nothing is left to bring back
    if (was && !view.dirty && view.identity) store().deleteCopy(view.identity, 'closedClean')
  })
  on(IMAGE_CHANNELS.saveRequestAck, (view, ok) => {
    view.saveWaiter?.(ok === true)
    view.saveWaiter = null
  })
  on(IMAGE_CHANNELS.recoveryCopyNowDone, (view) => {
    view.copyWaiter?.()
    view.copyWaiter = null
  })

  const readCopy = (identity: RecoveryIdentity) =>
    store()
      .readCopy(identity)
      .then((copy) => {
        if (copy) store().markCopyLoaded(identity)
        return copy && new Uint8Array(copy)
      })
  registerRecoveryEditor({
    kind: 'image',
    writeCopiesNow: async () => {
      const unsaved = [...views.values()].filter((v) => v.dirty && !v.contents.isDestroyed())
      await Promise.allSettled(unsaved.map(copyNow))
    },
    openFileWithDecision: (contents, request) => {
      const view = views.get(contents.id)
      if (!view) return
      view.filePath = request.filePath
      view.identity = { kind: 'image', filePath: request.filePath }
      view.decided =
        request.decision === 'restore' ? readCopy(view.identity) : Promise.resolve(null)
    },
    openUntitledCopy: (contents, request) => {
      const view = views.get(contents.id)
      if (!view) return
      view.identity = request.copy
      view.saveBeside = request.saveAsDefaultPath ?? null
      view.decided = readCopy(request.copy)
    },
    isUnprotectable: () => false,
  })
}

/**
 * `filePath` is absent for a picture from the clipboard (`pasted`), and for a kept copy whose file
 * is gone (`openUntitledCopy` follows).
 */
export function createImageView(filePath?: string, pasted?: Uint8Array): WebContentsView {
  registerImageIpc()
  const view = new WebContentsView({
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const contents = view.webContents
  const id = contents.id
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const state: ViewState = {
    contents,
    filePath: filePath ?? null,
    saveBeside: null,
    identity: filePath
      ? { kind: 'image', filePath }
      : pasted
        ? { kind: 'image', untitledId: newUntitledRecoveryId(), ext: '.png' }
        : null,
    decided: pasted ? Promise.resolve(pasted) : null,
    pasted: pasted !== undefined,
    dirty: false,
    disk: null,
    saveTargets: new Map(),
    saveWaiter: null,
    copyWaiter: null,
  }
  views.set(id, state)
  const pageGone = () => {
    state.saveWaiter?.(false)
    state.copyWaiter?.()
    state.saveWaiter = state.copyWaiter = null
  }
  contents.on('render-process-gone', pageGone)
  contents.once('destroyed', () => {
    pageGone()
    if (!state.dirty && state.identity) store().deleteCopy(state.identity, 'closedClean')
    views.delete(id)
  })
  void contents.loadURL(rendererUrl(process.env.IMAGE_RENDERER_URL, 'image'))
  return view
}

/** Resolves when the page has saved, or false when it did not or the user backed out. */
export function imageTriggerSave(contents: WebContents, mode: SaveMode): Promise<boolean> {
  const view = views.get(contents.id)
  if (!view || contents.isDestroyed()) return Promise.resolve(false)
  // the page may be showing its save dialog: there is no time limit to the answer
  view.saveWaiter?.(false)
  return new Promise((resolve) => {
    view.saveWaiter = resolve
    contents.send(IMAGE_CHANNELS.saveRequest, mode)
  })
}

export function imageSendMenuCommand(contents: WebContents, command: ImageMenuCommand): void {
  if (!contents.isDestroyed()) contents.send(IMAGE_CHANNELS.menuCommand, command)
}

export function imageIsDirty(webContentsId: number): boolean {
  return views.get(webContentsId)?.dirty === true
}

/** True when the tab may close. */
export function requestImageClose(contents: WebContents): Promise<boolean> {
  const view = views.get(contents.id)
  return view && !contents.isDestroyed() ? settleUnsaved(view) : Promise.resolve(true)
}

export function imageNotifyFileRenamed(contents: WebContents, filePath: string): void {
  const view = views.get(contents.id)
  if (!view) return
  if (view.identity) store().deleteCopy(view.identity, 'saved')
  view.filePath = filePath
  view.identity = { kind: 'image', filePath }
  void recordDiskState(filePath).then((disk) => {
    if (view.filePath === filePath) view.disk = disk
  })
  if (!contents.isDestroyed()) contents.send(IMAGE_CHANNELS.fileRenamed, filePath)
}

export function imageMarkDontSave(contents: WebContents): void {
  const identity = views.get(contents.id)?.identity
  if (identity) store().deleteCopy(identity, 'dontSave')
}

export function imageRecoveryIdentity(webContentsId: number): RecoveryIdentity | null {
  return views.get(webContentsId)?.identity ?? null
}

type FileHook = (contents: WebContents, filePath: string) => void

let fileSavedHook: FileHook | null = null
let fileShownHook: FileHook | null = null
let openClipboardHook: (() => boolean) | null = null
let openNewHook: ((png: Uint8Array) => void) | null = null

/** Opens the picture on the clipboard in a new tab; false when there is none. */
export function setImageOpenClipboardHook(hook: () => boolean): void {
  openClipboardHook = hook
}

/** Opens a picture without a file in a new tab. */
export function setImageOpenNewHook(hook: (png: Uint8Array) => void): void {
  openNewHook = hook
}

export function setImageFileSavedHook(hook: FileHook): void {
  fileSavedHook = hook
}

/** The tab now shows another file: the user went to the next picture, or saved under a new name. */
export function setImageFileShownHook(hook: FileHook): void {
  fileShownHook = hook
}
