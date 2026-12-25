/**
 * Many photo files at once: picking them, reading them, and writing the results into a new folder.
 * The page only ever holds ids, and nothing here writes over a file.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { dialog, ipcMain, shell, type BrowserWindow, type WebContents } from 'electron'
import { showOpenDialogWithMemory } from '@genoffice/electron-utils'
import { atomicWriteFile } from '@genoffice/electron-utils/atomic-write'
import { IMAGE_EXTS, SAVE_EXT, baseNameOf, formatOfPath, sniffFormat } from '../shared/formats'
import { IMAGE_CHANNELS } from '../shared/ipc'
import type { PhotoBytes, PhotoFile, PhotoWrite } from '../shared/photos-api'
import { tm } from './i18n-main'

interface PhotoJob {
  /** by id */
  files: Map<string, string>
  /** where the results go */
  folder: string | null
}

export interface PhotoTab {
  contents: WebContents
  filePath: string | null
  dirty: boolean
}

const jobs = new Map<number, PhotoJob>()

function jobOf({ contents }: PhotoTab): PhotoJob {
  let job = jobs.get(contents.id)
  if (!job) {
    job = { files: new Map(), folder: null }
    jobs.set(contents.id, job)
    contents.once('destroyed', () => jobs.delete(contents.id))
  }
  return job
}

/** The same file keeps its id, so that adding it twice shows it once. */
function enlist(job: PhotoJob, path: string): PhotoFile {
  const known = [...job.files].find(([, p]) => p === path)?.[0]
  const id = known ?? randomUUID()
  job.files.set(id, path)
  return { id, name: basename(path) }
}

/** The pictures of a folder, in the order a file window shows them. */
export async function picturesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && formatOfPath(entry.name))
    .map((entry) => entry.name)
    .sort(order.compare)
}

/** `path`, or `path (2)` and so on when that is taken. */
export function freePath(folder: string, name: string, ext = ''): string {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n === 1 ? '' : ` (${n})`}${ext}`)
    if (!existsSync(path)) return path
  }
}

async function versionOf(path: string): Promise<string> {
  const { mtimeMs, size } = await stat(path)
  return `${mtimeMs}:${size}`
}

async function pick(
  tab: PhotoTab,
  owner: BrowserWindow | undefined,
  from: unknown,
): Promise<PhotoFile[]> {
  const wholeFolder = from === 'folder'
  const picked = await showOpenDialogWithMemory(
    dialog,
    owner,
    {
      title: tm(wholeFolder ? 'dlgPickFolder' : 'dlgPickPhotos'),
      properties: wholeFolder ? ['openDirectory'] : ['openFile', 'multiSelections'],
      ...(wholeFolder
        ? {}
        : { filters: [{ name: tm('photoFiles'), extensions: [...IMAGE_EXTS] }] }),
    },
    tab.filePath ? dirname(tab.filePath) : undefined,
  )
  if (picked.canceled) return []
  const paths = wholeFolder
    ? (await picturesIn(picked.filePaths[0])).map((name) => join(picked.filePaths[0], name))
    : picked.filePaths.filter((path) => formatOfPath(path))
  return paths.map((path) => enlist(jobOf(tab), path))
}

async function read(tab: PhotoTab, id: unknown): Promise<PhotoBytes | null> {
  const path = jobOf(tab).files.get(String(id))
  if (!path) return null
  try {
    const version = await versionOf(path)
    return { bytes: await readFile(path), version }
  } catch {
    return null
  }
}

async function startSaving(
  tab: PhotoTab,
  owner: BrowserWindow | undefined,
  kind: unknown,
): Promise<boolean> {
  const picked = await showOpenDialogWithMemory(
    dialog,
    owner,
    {
      title: tm('dlgPickSaveFolder'),
      buttonLabel: tm('btnSaveHere'),
      properties: ['openDirectory', 'createDirectory'],
    },
    tab.filePath ? dirname(tab.filePath) : undefined,
  )
  if (picked.canceled || !picked.filePaths[0]) return false
  const folder = freePath(
    picked.filePaths[0],
    tm(kind === 'converted' ? 'convertedFolder' : 'coveredFolder'),
  )
  await mkdir(folder)
  jobOf(tab).folder = folder
  return true
}

async function write(tab: PhotoTab, photo: PhotoWrite): Promise<boolean> {
  const { files, folder } = jobOf(tab)
  const source = files.get(String(photo?.id))
  if (!source || !folder) return false
  try {
    if ((await versionOf(source)) !== photo.version) return false
    const bytes = photo.bytes ?? (await readFile(source))
    const format = sniffFormat(bytes)
    if (photo.bytes && format !== photo.format) return false
    const ext = photo.bytes ? `.${SAVE_EXT[photo.format]}` : (/\.[^.]+$/.exec(source)?.[0] ?? '')
    await atomicWriteFile(
      freePath(folder, baseNameOf(source), ext),
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    )
    return true
  } catch (err) {
    console.error('[image] a photo was not written', err)
    return false
  }
}

export function registerPhotosIpc(
  tabOf: (webContentsId: number) => PhotoTab | undefined,
  ownerOf: (contents: WebContents) => BrowserWindow | undefined,
): void {
  const handle = (channel: string, run: (tab: PhotoTab, arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (event, arg) => {
      const tab = tabOf(event.sender.id)
      if (!tab) throw new Error('not an image tab')
      return run(tab, arg)
    })
  }
  handle(IMAGE_CHANNELS.photosCurrent, (tab) =>
    tab.filePath && !tab.dirty ? enlist(jobOf(tab), tab.filePath) : null,
  )
  handle(IMAGE_CHANNELS.photosPick, (tab, from) => pick(tab, ownerOf(tab.contents), from))
  handle(IMAGE_CHANNELS.photosRead, read)
  handle(IMAGE_CHANNELS.photosStartSaving, (tab, kind) =>
    startSaving(tab, ownerOf(tab.contents), kind),
  )
  handle(IMAGE_CHANNELS.photosWrite, (tab, photo) => write(tab, photo as PhotoWrite))
  ipcMain.on(IMAGE_CHANNELS.photosOpenSaved, (event) => {
    const folder = jobs.get(event.sender.id)?.folder
    if (folder) void shell.openPath(folder)
  })
}
