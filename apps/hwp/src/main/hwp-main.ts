// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
// 본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { BrowserWindow, WebContentsView, app, dialog, ipcMain, shell, webContents } from 'electron'
import type { WebContents } from 'electron'
import {
  configuredDefaultSaveDir,
  confirmOverwriteIfConflicted,
  contextMenuLabels,
  installContextMenu,
  installNavigationGuard,
  installRendererProtocol,
  isHeadlessMode,
  isModifiedSince,
  recordDiskState,
  registerRendererScheme,
  rendererUrl,
  safeExternalUrl,
  shouldDeferAutoSave,
  showSaveDialogWithMemory,
} from '@genoffice/electron-utils'
import type { SaveDiskState } from '@genoffice/electron-utils'
import {
  LABEL_SPEC_FILE_NAME,
  ensurePrintLayoutIpc,
  imageSaveDialogSpec,
} from '@genoffice/electron-utils/print-arranged'
import { hwpToText } from '@genoffice/file-parse'
import { localFontNamesFor } from '@genoffice/font-metrics'
import { getUiLang } from '@genoffice/i18n'
import { registerHwpAttachmentIpc } from './attachments-ipc'
import { registerHwpImageIpc } from './ai-image'
import { registerHwpGosuBuildIpc } from './gosu-build-ipc'
import { BuiltReplaceWaiters, PendingCurrentPlacements } from './built-handoff'
import {
  builtDocumentName,
  builtPlacement,
  parseBuiltPlaceRequest,
  type BuiltPlaceResult,
  type BuiltReplacement,
} from '../shared/gosu-build'
import { atomicWriteFile } from './atomic-write'
import { copyFileExclusive } from '@genoffice/electron-utils/copy-file'
import { keepBackup, writeNewFile } from './hwpx-write'
import { atomicWriteVia, withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import { DocumentPassword } from '@genoffice/electron-utils/document-password'
import { hwp5PasswordKind, transformHwp5Password } from './hwp5-password'
import { hwpxPasswordKind, transformHwpxPassword } from './hwpx-password'
import { registerHwpBibliographyIpc } from './bibliography-ipc'
import { isExistingWritableBackupDir, readHwpBackupDir } from './backup-dir'
import { readHwpDefaultFormat } from './default-format'
import { registerHwpMacrosIpc } from './macros-ipc'
import { validateMacroSyntax } from '../../studio-plugin/macro-interpreter.mjs'
import {
  normalizeOutlineStyleMap,
  readHwpOutlineStyleMap,
  writeHwpOutlineStyleMap,
} from './outline-settings'
import { badJob, printJobToPdf, printJobToPrinter } from './print-document'
import { registerHwpPrintLayout } from './print-layout'
import { tm } from './dialog-strings'
import { fieldKindsOf } from './field-kinds'
import { fontFileReadsOfProcess } from './font-file-reads'
import type { FieldKinds } from './field-kinds'
import { lostMemoCountOf } from './memos'
import {
  hwpRecoveryBeforeSave,
  hwpRecoveryClearForProtection,
  hwpRecoveryDontSave,
  hwpRecoveryFileRenamed,
  hwpRecoveryOnRead,
  hwpRecoverySaveAsDefault,
  hwpRecoverySaved,
  installHwpRecovery,
  noteHwpPathConsumed,
  registerHwpRecoveryIpc,
  trackHwpRecovery,
} from './recovery'
import type { HwpRecoveryHost } from './recovery'
import { applySaveFixes } from './save-fixes'
import { backupPathFor, bytesMatchFormat, needsBackup } from './save-plan'
import {
  saveAsDefaultPath,
  saveAsFilters,
  saveAsHwpxDefaultPath,
  saveAsHwpxFilters,
  saveAsTarget,
  unusedHwpxPath,
} from './save-as-formats'
import { sectionTailsOf } from './section-tails'
import type { SectionTails } from './section-tails'
import { newTabsOf } from './tab-widths'
import { hasTrackedChanges, withoutTrackedChanges } from './tracked-changes'
import { HWP_CHANNELS, MAX_HWP_SAVE_BYTES, hwpFormatOfPath } from '../shared/ipc'
import type {
  AttachmentImportResult,
  BeginSaveResult,
  BeginSubmissionSaveResult,
  CommitSaveResult,
  CommitSubmissionSaveResult,
  HwpFormat,
  LoadGeneratedHwpxResult,
  MeasuredTab,
  MemoPathStep,
  MemoSnapshot,
  PreviewAction,
  PrintJob,
  PrintMode,
  PrintResult,
  SaveMode,
  SavePreview,
  TabSpot,
} from '../shared/ipc'

interface RuntimePaths {
  preloadPath: string
  rendererUrl?: string
  rendererFile?: string
  /** open a file this editor made (an exported PDF) in the app; false when it cannot */
  openGeneratedPath?: (path: string) => boolean
  /** ask the shell for a file to open; the editor swallows Ctrl+O before the menu sees it */
  openFileDialog?: () => void
  /** go back to the home tab; the editor takes Ctrl+Shift+H for its document history */
  goHome?: () => void
  /** a new Hangul document in a tab (Hangul's Alt+N) */
  newDocument?: () => void
  /**
   * File > Import PDF: the shell asks for a PDF and opens it as a new, untitled Hangul
   * document in a tab of its own, where the editor's PDF import converts it (decision
   * 0116). This view's document is not touched. Without a shell the item does nothing.
   */
  importPdf?: () => void
  /**
   * Project folders (spec 6): the folder an untitled document's save dialog
   * opens in for this view, or null for the default save folder.
   */
  newDocumentDir?: (webContentsId: number) => Promise<string | null>
  /**
   * The AI's import_attachment (decision 0135): the shell converts a Markdown
   * file and opens the result as a new, untitled Hangul document in a tab of
   * its own, handing `request` (the person's words) to that tab's AI panel.
   * This view's document is not touched. Without a shell there is no tab to open.
   */
  openMarkdownAsDocument?: (
    webContentsId: number,
    path: string,
    request?: string,
  ) => Promise<AttachmentImportResult>
  /**
   * The AI panel's run was stopped by the app's own rule. `stop` is what the
   * renderer sent, unchecked: the shell keeps the rule and its counts in the
   * crash record on this PC and nothing else.
   */
  noteAiRunStop?: (stop: unknown) => void
  /**
   * The AI's build_document: open `path` (a .hwpx the editor wrote into its
   * own temp folder) as a new, untitled Hangul document in a tab of its own
   * named `title`, and answer that tab's webContents id; null when no tab
   * could be opened. Without a shell a built document can only go into an
   * empty tab.
   */
  openUntitledCopy?: (path: string, title: string) => number | null
  /** an untitled tab now shows a built document: its tab takes the document's name */
  nameUntitledTab?: (webContentsId: number, title: string) => void
}

let runtime: RuntimePaths = { preloadPath: '' }

export function configureHwpRuntime(paths: RuntimePaths): void {
  runtime = paths
  installHwpRecovery(recoveryHost)
}

/** Open path per view, queued at tab creation; the renderer consumes it after mount.
 * Kept until the view is destroyed so a reload consumes it again. */
const openPathByWc = new Map<number, string>()
/** File paths granted to each view; readFile only allows these */
const allowedByWc = new Map<number, Set<string>>()
/** Current save target per view */
const savePathByWc = new Map<number, string>()
/**
 * Views opened on an untitled copy (a skill template's, spec 5.7): the copy is
 * read from its temp file like any open, but the view has no save target, so
 * the first save asks where; the copy's name and format are what it offers.
 */
const untitledCopyByWc = new Map<number, { name: string; format: HwpFormat; built?: boolean }>()
/** Unsaved-changes flags mirrored from the renderer; drives the save prompt before closing a tab/window */
const dirtyByWc = new Set<number>()
const recoveryAwaitingClean = new Map<number, ReturnType<typeof hwpRecoveryBeforeSave>>()
/**
 * Views whose memo editor is open. The renderer owns the editor; this copy is what main
 * checks before a save, close or quit, including a clean tab that would otherwise not ask.
 */
const memoModalByWc = new Set<number>()
/** every HWP view this module set up (the memo lock is only taken from one of these) */
const hwpViews = new Set<number>()
const closeSaveWaiters = new Map<number, (ok: boolean) => void>()
/** Resolvers for menu- and shortcut-triggered saves, settled when the renderer's save ends */
const saveWaiters = new Map<number, (ok: boolean) => void>()
/** Resolvers for menu-triggered submission copy saves, completely independent of normal saves */
const submissionWaiters = new Map<number, (ok: boolean) => void>()
const readBytesWaiters = new Map<number, (result: unknown) => void>()
const readTextInFlight = new Map<number, Promise<string>>()
/** Target a view resolved with beginSave and has not committed yet */
const pendingSaveByWc = new Map<number, {
  path: string
  format: 'hwpx'
  createOnly: boolean
  allowLossyCopy: boolean
}>()
const openPasswordsByWc = new Map<number, DocumentPassword>()
const passwordUnsupportedByWc = new Set<number>()

interface HwpPasswordPrompt {
  ask(retry: boolean): Promise<string | null>
  close(): void
}

let passwordPrompt:
  ((parent: BrowserWindow | undefined, name: string) => HwpPasswordPrompt) | undefined

export function setHwpPasswordPrompt(
  prompt: (parent: BrowserWindow | undefined, name: string) => HwpPasswordPrompt,
): void {
  passwordPrompt = prompt
}

function passwordOf(wcId: number): DocumentPassword {
  let state = openPasswordsByWc.get(wcId)
  if (!state) {
    state = new DocumentPassword()
    openPasswordsByWc.set(wcId, state)
  }
  return state
}

function protectedForRecovery(wcId: number): boolean {
  const state = openPasswordsByWc.get(wcId)?.status
  return state?.protected === true || state?.willProtect === true
}

async function passwordKind(data: Uint8Array, format: HwpFormat) {
  return format === 'hwp' ? hwp5PasswordKind(data) : hwpxPasswordKind(data)
}

async function transformPassword(
  data: Uint8Array,
  format: HwpFormat,
  password: string,
  encrypt: boolean,
) {
  return format === 'hwp'
    ? transformHwp5Password(data, password, encrypt)
    : transformHwpxPassword(data, password, encrypt)
}

async function unlockedFile(
  contents: WebContents,
  path: string,
  data: Uint8Array,
  format: HwpFormat,
) {
  if (isHeadlessMode() || headlessTargetByWc.has(contents.id)) return null
  const prompt = passwordPrompt?.(
    BrowserWindow.fromWebContents(contents) ?? undefined,
    basename(path),
  )
  if (!prompt) return null
  let retry = false
  try {
    while (!contents.isDestroyed()) {
      const password = await prompt.ask(retry)
      if (password === null) throw new Error('HWP_PASSWORD_CANCELLED')
      if (password.length > 0 && password.length <= 1024) {
        try {
          const bytes = await transformPassword(data, format, password, false)
          return { bytes, password }
        } catch {
          // Keep the current document closed while another password is tried.
        }
      }
      retry = true
    }
    throw new Error('HWP_PASSWORD_CANCELLED')
  } finally {
    prompt.close()
  }
}
/** Target a view resolved with beginSubmissionSave and has not committed yet */
const pendingSubmissionByWc = new Map<number, { path: string; format: HwpFormat }>()
/** The PDF path a view's Save As picked; its next PDF may write exactly that path, once */
const pdfSaveAsByWc = new Map<number, string>()
/**
 * Hidden `--headless-export` windows: the PDF path the command line gave. The renderer
 * takes it once (consumeHeadlessExport) and its PDF may write exactly that path, once.
 */
const headlessTargetByWc = new Map<number, string>()
const headlessPdfByWc = new Map<number, string>()
/** settled by the renderer's headless-export-done message, its death or the timeout */
const headlessWaiters = new Map<number, (report: { ok: boolean; error?: string }) => void>()
/** Paths each view has already written this session; their first overwrite kept a backup */
const writtenByWc = new Map<number, Set<string>>()
/**
 * What the engine does not hold of the HWP file a view opened (master pages beyond the
 * first, memos), kept to put back when the view saves; see section-tails.ts
 */
const tailsByWc = new Map<number, SectionTails>()
/** The kinds of the HWP file's fields that the engine writes as "unknown"; see field-kinds.ts */
const fieldKindsByWc = new Map<number, FieldKinds>()
/** Views whose file has tracked changes that could not be left out: not saved, see tracked-changes.ts */
const trackedByWc = new Set<number>()
/** Views whose file had tracked changes, opened without them; see tracked-changes.ts */
const trackingDroppedByWc = new Set<number>()
/**
 * Disk snapshots per view: what each copy last read or wrote of a path. A save
 * from a split-pane copy compares its record with the file on disk to tell
 * whether a sibling copy changed it (decision 0036, see save-conflict in
 * packages/electron-utils).
 */
const diskStatesByWc = new Map<number, Map<string, SaveDiskState>>()

/** What crash recovery (recovery.ts) reads and sets of the views' state. */
const recoveryHost: HwpRecoveryHost = {
  savePathOf: (wcId) => savePathByWc.get(wcId),
  untitledCopyOf: (wcId) => untitledCopyByWc.get(wcId),
  openPathOf: (wcId) => openPathByWc.get(wcId),
  saveBaseOf: (wcId) => ({ tails: tailsByWc.get(wcId), kinds: fieldKindsByWc.get(wcId) }),
  isDirty: (wcId) => dirtyByWc.has(wcId),
  isProtected: protectedForRecovery,
  isExternallyProtected: async (wcId) => {
    const path = savePathByWc.get(wcId)
    const format = path && hwpFormatOfPath(path)
    if (!path || !format || !(await isModifiedSince(recordedDiskState(wcId, path), path)))
      return false
    const bytes = await readFile(path).catch(() => null)
    return bytes !== null && (await passwordKind(bytes, format)) === 'protected'
  },
  markDirty: (wcId) => {
    dirtyByWc.add(wcId)
  },
  queueFile: (wcId, path) => {
    openPathByWc.set(wcId, path)
    allowedByWc.set(wcId, new Set([...(allowedByWc.get(wcId) ?? []), path]))
    savePathByWc.set(wcId, path)
    untitledCopyByWc.delete(wcId)
  },
  queueUntitledCopy: (wcId, path, copy) => {
    openPathByWc.set(wcId, path)
    allowedByWc.set(wcId, new Set([...(allowedByWc.get(wcId) ?? []), path]))
    savePathByWc.delete(wcId)
    untitledCopyByWc.set(wcId, copy)
  },
}

/** Why a save stood down: the file moved on disk after this copy read or wrote it. */
const EXTERNAL_MODIFIED = 'hwp: external-modified'

class BackupDirError extends Error {
  readonly dir: string
  constructor(dir: string, cause?: unknown) {
    super(`hwp: backup directory unavailable: ${dir}`, cause !== undefined ? { cause } : undefined)
    this.dir = dir
  }
}

const BACKUP_DIR_ERRNO_CODES = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EROFS'])

function resolveBackupDestination(target: string, backupDir: string | null): string {
  if (backupDir !== null && !isExistingWritableBackupDir(backupDir)) {
    throw new BackupDirError(backupDir)
  }
  return backupPathFor(target, backupDir)
}

async function runBackupWrite(
  target: string,
  backupDir: string | null,
  writeBackup: () => Promise<void>,
): Promise<void> {
  try {
    await writeBackup()
  } catch (err) {
    if (backupDir !== null) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      const errPath = (err as NodeJS.ErrnoException | null)?.path
      const isSourceError = typeof errPath === 'string' && errPath === target
      if (
        !isSourceError &&
        ((typeof code === 'string' && BACKUP_DIR_ERRNO_CODES.has(code)) ||
          !isExistingWritableBackupDir(backupDir))
      ) {
        throw new BackupDirError(backupDir, err)
      }
    }
    throw err
  }
}

/**
 * Normalize a file path for open-tab comparison so relative segments, separator styles,
 * and Windows letter casing resolve to the same canonical key.
 */
export function normalizeHwpComparePath(
  targetPath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const resolved = resolve(targetPath)
  return platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Whether `targetPath` refers to the same file as any entry in `openPaths`.
 * Used to refuse overwriting any currently open HWP tab with a submission copy.
 */
export function matchesOpenHwpPath(
  targetPath: string,
  openPaths: Iterable<string>,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const needle = normalizeHwpComparePath(targetPath, platform)
  for (const candidate of openPaths) {
    if (!candidate) continue
    if (normalizeHwpComparePath(candidate, platform) === needle) return true
  }
  return false
}

function isPathOpenInAnyHwpTab(targetPath: string): boolean {
  return matchesOpenHwpPath(targetPath, [...savePathByWc.values(), ...openPathByWc.values()])
}

function recordedDiskState(wcId: number, path: string): SaveDiskState | undefined {
  return diskStatesByWc.get(wcId)?.get(path)
}

/** Record what the file holds now; an unreadable file leaves no record and no conflict. */
async function rememberDiskState(wcId: number, path: string, read?: Uint8Array): Promise<void> {
  const state = await recordDiskState(path, read)
  if (!state) return
  const states = diskStatesByWc.get(wcId) ?? new Map<string, SaveDiskState>()
  states.set(path, state)
  diskStatesByWc.set(wcId, states)
}

/** Fired after a save lands on a NEW path (Save As); the shell syncs tab title, recents, projects */
let fileSavedHook: ((wc: WebContents, path: string) => void) | null = null

export function setHwpFileSavedHook(hook: (wc: WebContents, path: string) => void): void {
  fileSavedHook = hook
}

export function hwpIsDirty(webContentsId: number): boolean {
  return (
    dirtyByWc.has(webContentsId) || openPasswordsByWc.get(webContentsId)?.status.pending === true
  )
}

/** The file was renamed on disk: follow it, so the next save lands on the new name */
export function hwpFileRenamed(contents: WebContents, oldPath: string, newPath: string): void {
  const wcId = contents.id
  if (savePathByWc.get(wcId) === oldPath) savePathByWc.set(wcId, newPath)
  if (openPathByWc.get(wcId) === oldPath) openPathByWc.set(wcId, newPath)
  const allowed = allowedByWc.get(wcId)
  if (allowed?.has(oldPath)) allowed.add(newPath)
  // the renamed file is the same bytes: the recorded state follows the path
  const states = diskStatesByWc.get(wcId)
  const recorded = states?.get(oldPath)
  if (states && recorded) {
    states.delete(oldPath)
    states.set(newPath, recorded)
  }
  // the recovery copy follows the file
  void hwpRecoveryFileRenamed(contents, oldPath, newPath)
}

/**
 * Close guard: true means proceed with closing. Clean → true; dirty →
 * Save / Don't Save / Cancel. On Save, ask the renderer to export + write
 * and await the result; a canceled or failed save keeps the tab open.
 */
/** Whether this view has a memo editor open (the shell's close and quit guards ask). */
export function hwpMemoModalOpen(webContentsId: number): boolean {
  return memoModalByWc.has(webContentsId)
}

export async function requestHwpClose(
  contents: WebContents,
  parent?: BrowserWindow | null,
): Promise<boolean> {
  if (contents.isDestroyed()) return true
  // a clean tab can still hold memo text that has not reached the document yet. Main asks
  // itself instead of leaving it to the page: a page that hangs with the memo editor open
  // must not keep its tab, and the app, from closing.
  if (memoModalByWc.has(contents.id)) {
    const memoOptions = {
      type: 'warning' as const,
      message: tm('closeMemoMsg'),
      detail: tm('closeMemoDetail'),
      buttons: [tm('btnDiscardClose'), tm('btnCancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }
    const { response } =
      parent && !parent.isDestroyed()
        ? await dialog.showMessageBox(parent, memoOptions)
        : await dialog.showMessageBox(memoOptions)
    if (response !== 0) return false
    // the memo text and any unsaved changes are given up: so is their recovery copy
    if (!contents.isDestroyed() && dirtyByWc.has(contents.id)) hwpRecoveryDontSave(contents)
    return true
  }
  if (!hwpIsDirty(contents.id)) return true
  const options = {
    type: 'warning' as const,
    message: tm('closeUnsavedMsg'),
    detail: tm('closeUnsavedDetail'),
    buttons: [tm('btnSave'), tm('btnDontSave'), tm('btnCancel')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }
  const { response } =
    parent && !parent.isDestroyed()
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options)
  if (response === 2) return false
  if (response === 1) {
    // the unsaved changes are given up: so is their recovery copy
    hwpRecoveryDontSave(contents)
    return true
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      closeSaveWaiters.delete(contents.id)
      resolve(false)
    }, 120_000)
    closeSaveWaiters.set(contents.id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    contents.send(HWP_CHANNELS.closeSaveRequest)
  })
}

/**
 * Menu / shortcut Save and Save As: ask the renderer to export and save.
 * Resolves true only when bytes were written. The request always goes to the
 * renderer, even when the mirrored dirty flag says clean: that flag can lag a
 * keystroke behind, and Ctrl+S right after typing must still save. The
 * renderer asks the editor itself and declines a save with nothing to write.
 */
/** The File menu's PDF export: the renderer gathers the pages and comes back with printPages. */
export function requestHwpPrint(contents: WebContents, mode: PrintMode): void {
  if (!contents.isDestroyed()) contents.send(HWP_CHANNELS.printRequest, mode)
}

/**
 * File > Print / Print Preview and Ctrl+P: the renderer opens the preview (and
 * prints from it when it is already open). The preview draws the same pages the
 * print job will send, so the system dialog only opens after the user has seen them.
 */
export function requestHwpPreview(contents: WebContents, action: PreviewAction): void {
  if (!contents.isDestroyed()) contents.send(HWP_CHANNELS.previewRequest, action)
}

/** A hidden window for printing: no preload, no scripts, sandboxed. */
const printWindow = (): BrowserWindow =>
  new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })

/**
 * The hidden window the advanced print layout prints its face pictures from: no preload,
 * sandboxed, scripts on for the shared readiness check (the page it loads has none).
 */
const arrangedPrintWindow = (): BrowserWindow =>
  new BrowserWindow({ show: false, webPreferences: { sandbox: true } })

/** The name an exported PDF is offered under: the document's, or the untitled one. */
function pdfName(wcId: number): string {
  const current = savePathByWc.get(wcId)
  const base = current ? basename(current).replace(/.hwpx?$/i, '') : ''
  return `${base || tm('untitledFile')}.pdf`
}

/** The PDF export's own dialog: where the PDF goes, or null when it was cancelled. */
async function pickPdfTarget(contents: WebContents): Promise<string | null> {
  const win =
    BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow() ?? undefined
  const current = savePathByWc.get(contents.id)
  const picked = await showSaveDialogWithMemory(dialog, win, {
    title: tm('dlgExportPdfTitle'),
    defaultPath: join(
      current ? dirname(current) : configuredDefaultSaveDir(app),
      pdfName(contents.id),
    ),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (picked.canceled || !picked.filePath) return null
  return /.pdf$/i.test(picked.filePath) ? picked.filePath : `${picked.filePath}.pdf`
}

export function requestHwpSave(contents: WebContents, mode: SaveMode): Promise<boolean> {
  if (contents.isDestroyed()) return Promise.resolve(false)
  // a memo editor is open: its text is not in the document yet, so do not save over it
  if (memoModalByWc.has(contents.id)) {
    contents.send(HWP_CHANNELS.memoBlocked)
    return Promise.resolve(false)
  }
  // one save at a time per view: a request arriving while one is in flight is declined
  if (saveWaiters.has(contents.id)) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      saveWaiters.delete(contents.id)
      resolve(false)
    }, 120_000)
    saveWaiters.set(contents.id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    contents.send(HWP_CHANNELS.saveRequest, mode)
  })
}

/**
 * Menu "Save as Submission Copy": ask the renderer to build a stripped submission copy
 * and write it to a separate path without altering the active tab's file or dirty state.
 */
export function requestHwpSubmissionSave(contents: WebContents): Promise<boolean> {
  if (contents.isDestroyed()) return Promise.resolve(false)
  if (memoModalByWc.has(contents.id)) {
    contents.send(HWP_CHANNELS.memoBlocked)
    return Promise.resolve(false)
  }
  if (submissionWaiters.has(contents.id)) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      submissionWaiters.delete(contents.id)
      resolve(false)
    }, 120_000)
    submissionWaiters.set(contents.id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    contents.send(HWP_CHANNELS.submissionSaveRequest)
  })
}

/** How long a live read may take; a large document exports in well under this. */
const READ_TEXT_TIMEOUT_MS = 30_000
/** How often the request is sent again while the renderer has not answered. */
const READ_TEXT_RETRY_MS = 250

/**
 * The text of the document as it is in the editor now, unsaved edits included
 * (for the MCP tool that reads open documents). The renderer exports the
 * document's bytes and the shared reader turns them into text, so an open
 * document reads the same as one read from disk.
 *
 * One read per view at a time: a second caller shares the first one's answer.
 * The request is re-sent until the renderer answers, because its listener is
 * registered while it mounts and a request sent before that is dropped.
 */
export function hwpReadText(contents: WebContents): Promise<string> {
  if (contents.isDestroyed()) return Promise.reject(new Error('the document is no longer open'))
  const wcId = contents.id
  const inFlight = readTextInFlight.get(wcId)
  if (inFlight) return inFlight
  const request = new Promise<string>((resolve, reject) => {
    let settled = false
    const settle = (finish: () => void): void => {
      if (settled) return
      settled = true
      clearInterval(retry)
      clearTimeout(timer)
      readBytesWaiters.delete(wcId)
      readTextInFlight.delete(wcId)
      finish()
    }
    const retry = setInterval(() => {
      if (contents.isDestroyed()) {
        settle(() => reject(new Error('the document is no longer open')))
        return
      }
      if (!answered) contents.send(HWP_CHANNELS.readBytesRequest)
    }, READ_TEXT_RETRY_MS)
    const timer = setTimeout(
      () => settle(() => reject(new Error('timed out reading the document'))),
      READ_TEXT_TIMEOUT_MS,
    )
    // the first answer is the one that counts: re-sent requests may produce more
    let answered = false
    readBytesWaiters.set(wcId, (result) => {
      if (answered) return
      answered = true
      const raw = (result ?? {}) as { ok?: unknown; bytes?: unknown; error?: unknown }
      if (raw.ok !== true || !(raw.bytes instanceof Uint8Array)) {
        const error = typeof raw.error === 'string' ? raw.error : 'the editor returned no document'
        settle(() => reject(new Error(error)))
        return
      }
      hwpToText(raw.bytes).then(
        (text) => settle(() => resolve(text)),
        (error: unknown) =>
          settle(() => reject(error instanceof Error ? error : new Error(String(error)))),
      )
    })
    contents.send(HWP_CHANNELS.readBytesRequest)
  })
  readTextInFlight.set(wcId, request)
  return request
}

function settleSave(wcId: number, ok: boolean): void {
  const waiter = saveWaiters.get(wcId)
  saveWaiters.delete(wcId)
  waiter?.(ok)
}

function settleSubmission(wcId: number, ok: boolean): void {
  const waiter = submissionWaiters.get(wcId)
  submissionWaiters.delete(wcId)
  waiter?.(ok)
}

function memoPathOf(value: unknown): MemoPathStep[] | null {
  if (!Array.isArray(value)) return null
  const steps: MemoPathStep[] = []
  for (const step of value) {
    if (!step || typeof step !== 'object') return null
    const raw = step as Record<string, unknown>
    if (
      (raw.type !== 'cell' && raw.type !== 'textbox') ||
      typeof raw.controlIndex !== 'number' ||
      typeof raw.paraIndex !== 'number'
    ) {
      return null
    }
    steps.push({
      type: raw.type,
      controlIndex: raw.controlIndex,
      ...(typeof raw.cellIndex === 'number' ? { cellIndex: raw.cellIndex } : {}),
      paraIndex: raw.paraIndex,
    })
  }
  return steps
}

/** The editor's memo list, or null when it is not the shape main can compare. */
function memoSnapshotsOf(value: unknown): MemoSnapshot[] | null {
  if (!Array.isArray(value)) return null
  const memos: MemoSnapshot[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const raw = item as Record<string, unknown>
    if (
      typeof raw.author !== 'string' ||
      typeof raw.text !== 'string' ||
      typeof raw.place !== 'string' ||
      (raw.date !== null && typeof raw.date !== 'string')
    ) {
      return null
    }
    memos.push({
      author: raw.author,
      date: raw.date,
      text: raw.text,
      place: raw.place,
      sectionIndex: typeof raw.sectionIndex === 'number' ? raw.sectionIndex : null,
      paraIndex: typeof raw.paraIndex === 'number' ? raw.paraIndex : null,
      startCharIdx: typeof raw.startCharIdx === 'number' ? raw.startCharIdx : null,
      endCharIdx: typeof raw.endCharIdx === 'number' ? raw.endCharIdx : null,
      path: memoPathOf(raw.path),
    })
  }
  return memos
}

function commitOptionsOf(raw: unknown): {
  auto: boolean
  contentLoss: boolean
  memos: MemoSnapshot[] | null | undefined
  preview: SavePreview | undefined
} {
  const options = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const memos =
    options.memos === undefined
      ? undefined
      : options.memos === null
        ? null
        : memoSnapshotsOf(options.memos)
  return {
    auto: options.auto === true,
    contentLoss: options.contentLoss === true,
    memos,
    preview: savePreviewOf(options.preview),
  }
}

/**
 * The preview the renderer sent. Anything but a well-formed one (null, a failed draw) is
 * a blank preview: the save writes that over the stale one rather than keep it. Absent
 * (an older renderer): the preview is left as the engine wrote it.
 */
function savePreviewOf(raw: unknown): SavePreview | undefined {
  if (raw === undefined) return undefined
  const given = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    text: typeof given.text === 'string' ? given.text : '',
    image: given.image instanceof Uint8Array ? given.image : null,
  }
}

let ipcRegistered = false

function registerHwpIpc(): void {
  // every view calls this; the channels are registered once, by the first
  if (ipcRegistered) return
  ipcRegistered = true
  registerHwpAttachmentIpc(() => ({
    ...(runtime.openMarkdownAsDocument
      ? { openMarkdownAsDocument: runtime.openMarkdownAsDocument }
      : {}),
    filePathOf: (wcId) => savePathByWc.get(wcId) ?? openPathByWc.get(wcId) ?? null,
  }))
  // the AI panel's pictures: search result or generated file → bytes for the plugin
  registerHwpImageIpc({
    filePathOf: (wcId) => savePathByWc.get(wcId) ?? openPathByWc.get(wcId) ?? null,
  })
  // building a document from a hangeul-gosu spec; the shell supplies the runner
  registerHwpGosuBuildIpc()
  const broadcastToHwpViews = (channel: string, payload: unknown): void => {
    if (typeof webContents?.fromId !== 'function') return
    for (const id of hwpViews) {
      const wc = webContents.fromId(id)
      if (wc && !wc.isDestroyed()) {
        wc.send(channel, payload)
      }
    }
  }
  registerHwpBibliographyIpc({
    app,
    hasView: (wcId) => hwpViews.has(wcId),
    getWindow: (sender) => BrowserWindow.fromWebContents(sender),
    broadcast: broadcastToHwpViews,
  })
  registerHwpMacrosIpc({
    app,
    hasView: (wcId) => hwpViews.has(wcId),
    getWindow: (sender) => BrowserWindow.fromWebContents(sender),
    broadcast: broadcastToHwpViews,
    syntaxChecker: (script) => validateMacroSyntax(script),
  })
  installHwpRecovery(recoveryHost)
  registerHwpRecoveryIpc()

  // advanced print layout: the job PDF is the PDF export's, arranged and printed or saved
  ensurePrintLayoutIpc({
    ipcMain,
    labelSpecPath: () => join(app.getPath('userData'), LABEL_SPEC_FILE_NAME),
  })
  registerHwpPrintLayout({
    ipcMain,
    createJobWindow: printWindow,
    createPrintWindow: arrangedPrintWindow,
    pickSavePath: (event) => pickPdfTarget(event.sender as WebContents),
    pickImageSavePath: async (event, image) => {
      const contents = event.sender as WebContents
      const win =
        BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow() ?? undefined
      const current = savePathByWc.get(contents.id)
      const base = pdfName(contents.id).replace(/\.pdf$/i, '')
      const spec = imageSaveDialogSpec(base, image)
      const picked = await showSaveDialogWithMemory(dialog, win, {
        title: tm('dlgExportPdfTitle'),
        defaultPath: join(
          current ? dirname(current) : configuredDefaultSaveDir(app),
          spec.defaultFileName,
        ),
        filters: spec.filters,
      })
      return picked.canceled || !picked.filePath ? null : picked.filePath
    },
  })

  // ---- headless export mode (--headless-export) ----
  ipcMain.handle(HWP_CHANNELS.isHeadlessExport, (e): boolean => headlessTargetByWc.has(e.sender.id))
  ipcMain.handle(HWP_CHANNELS.consumeHeadlessExport, (e): string | null => {
    const target = headlessTargetByWc.get(e.sender.id) ?? null
    headlessTargetByWc.delete(e.sender.id)
    return target
  })
  ipcMain.on(HWP_CHANNELS.aiRunStop, (_e, stop: unknown) => {
    runtime.noteAiRunStop?.(stop)
  })

  ipcMain.on(HWP_CHANNELS.headlessExportDone, (e, result: unknown) => {
    const settle = headlessWaiters.get(e.sender.id)
    if (!settle) return
    headlessWaiters.delete(e.sender.id)
    const state = result as { ok?: unknown; error?: unknown } | null
    settle({
      ok: state?.ok === true,
      ...(typeof state?.error === 'string' ? { error: state.error } : {}),
    })
  })

  // the memo editor is renderer state; main keeps only whether this view has one open, so
  // save, close and quit can wait for it even when the document itself is clean
  ipcMain.on(HWP_CHANNELS.memoModalOpen, (e, open: unknown) => {
    // only an HWP view may hold the lock: its own teardown is what clears it again
    if (!hwpViews.has(e.sender.id)) return
    if (open === true) memoModalByWc.add(e.sender.id)
    else memoModalByWc.delete(e.sender.id)
  })
  ipcMain.handle(HWP_CHANNELS.memoModalState, () => memoModalByWc.size > 0)

  // the editor's font detection reads within this view's own open-file limit (font-file-reads.ts)
  ipcMain.handle(HWP_CHANNELS.fontFileReads, (e) =>
    fontFileReadsOfProcess(e.sender.getOSProcessId()),
  )
  // per-face SFNT metadata read from disk in main so the renderer does not call FontData.blob()
  // across every installed font (#488, #591)
  ipcMain.handle(HWP_CHANNELS.fontNames, (_e, faces: unknown) => localFontNamesFor(faces))
  ipcMain.handle(HWP_CHANNELS.consumePending, (e) => {
    noteHwpPathConsumed(e.sender.id)
    return openPathByWc.get(e.sender.id) ?? null
  })
  ipcMain.handle(HWP_CHANNELS.untitledCopy, (e) => untitledCopyByWc.get(e.sender.id) ?? null)

  ipcMain.handle(HWP_CHANNELS.readFile, async (e, path: unknown) => {
    if (typeof path !== 'string' || !allowedByWc.get(e.sender.id)?.has(path)) {
      throw new Error('hwp: path not granted to this view')
    }
    const info = await stat(path)
    if (info.size > MAX_HWP_SAVE_BYTES) throw new Error('hwp: file is too large to open')
    let bytes: Uint8Array = await readFile(path)
    // the document the view holds from now on is this file: what is kept follows it (a
    // restored copy included: its saves correct against the file at its path)
    const wcId = e.sender.id
    await rememberDiskState(wcId, path, bytes)
    openPasswordsByWc.delete(wcId)
    passwordUnsupportedByWc.delete(wcId)
    const format = hwpFormatOfPath(path)
    const kind = format ? await passwordKind(bytes, format) : 'unsupported'
    if (kind === 'unsupported') passwordUnsupportedByWc.add(wcId)
    if (kind === 'protected' && format) {
      const unlocked = await unlockedFile(e.sender, path, bytes, format)
      if (unlocked) {
        if (e.sender.isDestroyed()) throw new Error('HWP_PASSWORD_CANCELLED')
        bytes = unlocked.bytes
        openPasswordsByWc.set(wcId, new DocumentPassword(unlocked.password))
      } else {
        passwordUnsupportedByWc.add(wcId)
      }
    }
    const restored = kind !== 'protected' ? await hwpRecoveryOnRead(e.sender, path) : null
    trackedByWc.delete(wcId)
    trackingDroppedByWc.delete(wcId)
    if (bytesMatchFormat(bytes, 'hwp') && hasTrackedChanges(bytes)) {
      // the editor gets the document as it reads now; one that cannot be had is not saved
      const current = withoutTrackedChanges(bytes)
      if (current) {
        bytes = current
        trackingDroppedByWc.add(wcId)
      } else {
        trackedByWc.add(wcId)
      }
    }
    const tails = bytesMatchFormat(bytes, 'hwp') ? sectionTailsOf(bytes) : null
    if (tails) tailsByWc.set(e.sender.id, tails)
    else tailsByWc.delete(e.sender.id)
    const kinds = bytesMatchFormat(bytes, 'hwp') ? fieldKindsOf(bytes) : null
    if (kinds) fieldKindsByWc.set(e.sender.id, kinds)
    else fieldKindsByWc.delete(e.sender.id)
    return restored ?? bytes
  })

  ipcMain.handle(HWP_CHANNELS.passwordStatus, (e) => {
    const wcId = e.sender.id
    if (!hwpViews.has(wcId) || passwordUnsupportedByWc.has(wcId) || trackedByWc.has(wcId))
      return null
    return passwordOf(wcId).status
  })

  ipcMain.handle(HWP_CHANNELS.requestPassword, (e, password: unknown) => {
    const wcId = e.sender.id
    if (!hwpViews.has(wcId) || passwordUnsupportedByWc.has(wcId) || trackedByWc.has(wcId))
      return null
    if (
      password !== null &&
      (typeof password !== 'string' || password.length === 0 || password.length > 1024)
    )
      return null
    return passwordOf(wcId).request(password)
  })

  ipcMain.handle(HWP_CHANNELS.trackingDropped, (e) => trackingDroppedByWc.has(e.sender.id))

  ipcMain.handle(
    HWP_CHANNELS.loadGeneratedHwpx,
    async (e, rawPath: unknown, intoCurrentBlank: unknown): Promise<LoadGeneratedHwpxResult> => {
      if (typeof rawPath !== 'string' || !rawPath.trim()) {
        return { ok: false, error: 'hwp: file path is required' }
      }
      const resolved = resolve(rawPath.trim())
      const format = hwpFormatOfPath(resolved)
      if (!format) {
        return { ok: false, error: 'hwp: only .hwp and .hwpx files can be opened here' }
      }
      let info
      try {
        info = await stat(resolved)
      } catch {
        return { ok: false, error: `hwp: file not found at "${resolved}"` }
      }
      if (!info.isFile() || info.size <= 0) {
        return { ok: false, error: 'hwp: generated file is missing or empty' }
      }
      if (info.size > MAX_HWP_SAVE_BYTES) {
        return { ok: false, error: 'hwp: file is too large to open' }
      }
      let bytes: Uint8Array
      try {
        bytes = await readFile(resolved)
      } catch {
        return { ok: false, error: 'hwp: could not read the generated file' }
      }
      if (!bytesMatchFormat(bytes, format)) {
        return { ok: false, error: `hwp: file is not a valid .${format} document` }
      }
      const wcId = e.sender.id
      const name = basename(resolved)
      if (intoCurrentBlank === true && !savePathByWc.has(wcId) && !hwpIsDirty(wcId)) {
        // Keep the tab untitled so the first Save prompts Save As instead of writing to temp
        untitledCopyByWc.set(wcId, { name, format })
        dirtyByWc.add(wcId)
        trackedByWc.delete(wcId)
        trackingDroppedByWc.delete(wcId)
        openPasswordsByWc.delete(wcId)
        passwordUnsupportedByWc.delete(wcId)
        tailsByWc.delete(wcId)
        fieldKindsByWc.delete(wcId)
        return { ok: true, mode: 'current', name, format, bytes }
      }
      if (runtime.openGeneratedPath?.(resolved)) {
        return { ok: true, mode: 'new-tab', name, format }
      }
      return { ok: false, error: 'hwp: could not open the generated file in a new tab' }
    },
  )

  ipcMain.handle(HWP_CHANNELS.placeBuiltDocument, (e, raw: unknown): Promise<BuiltPlaceResult> =>
    placeBuiltDocument(e.sender, raw),
  )
  ipcMain.on(HWP_CHANNELS.replaceBuiltDocumentDone, (e, requestId: unknown, replaced: unknown) =>
    builtReplacementAnswered(e.sender.id, requestId, replaced),
  )
  ipcMain.handle(HWP_CHANNELS.claimBuiltReplacement, (e, requestId: unknown): boolean =>
    replaceWaiters.claim(e.sender.id, requestId),
  )
  ipcMain.handle(HWP_CHANNELS.settleBuiltDocument, (e, commit: unknown, loaded: unknown): boolean =>
    pendingCurrent.settle(e.sender.id, commit, loaded),
  )

  /** one print or PDF at a time per view */
  const printing = new Set<number>()
  ipcMain.handle(
    HWP_CHANNELS.printPages,
    async (e, job: unknown, options?: unknown): Promise<PrintResult> => {
      const wcId = e.sender.id
      const bad = badJob(job)
      if (bad) return { ok: false, error: `hwp: ${bad}` }
      // Save As > PDF: the path its dialog picked, taken once, and only for a PDF; a
      // headless export's path is the one the command line gave (exportHwpPdfHeadless)
      const given =
        options && typeof options === 'object' ? (options as { path?: unknown }).path : undefined
      if (given !== undefined) {
        const granted = pdfSaveAsByWc.get(wcId) ?? headlessPdfByWc.get(wcId)
        if (typeof given !== 'string' || given !== granted || (job as PrintJob).mode !== 'pdf') {
          return { ok: false, error: 'hwp: this PDF path was not picked in Save As' }
        }
        pdfSaveAsByWc.delete(wcId)
        headlessPdfByWc.delete(wcId)
      }
      if (printing.has(wcId)) return { ok: false, error: 'hwp: already printing' }
      printing.add(wcId)
      try {
        const printJob = job as PrintJob
        if (printJob.mode === 'print') {
          await printJobToPrinter(printJob, printWindow)
          return { ok: true }
        }
        const target = given ?? (await pickPdfTarget(e.sender))
        if (!target) return { ok: true, canceled: true }
        const pdf = await printJobToPdf(printJob, printWindow)
        await atomicWriteFile(target, pdf)
        // a headless export stays silent: no tab, no file manager window
        if (isHeadlessMode()) return { ok: true, path: target }
        try {
          if (!runtime.openGeneratedPath?.(target)) shell.showItemInFolder(target)
        } catch (err) {
          console.warn('[hwp] could not open the exported PDF:', err)
        }
        return { ok: true, path: target }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      } finally {
        printing.delete(wcId)
      }
    },
  )

  ipcMain.handle(HWP_CHANNELS.beginSave, async (e, mode: unknown): Promise<BeginSaveResult> => {
    const wcId = e.sender.id
    pendingSaveByWc.delete(wcId)
    pdfSaveAsByWc.delete(wcId)
    // a memo editor's text is not in the document yet: no dialog, no save
    if (memoModalByWc.has(wcId)) {
      e.sender.send(HWP_CHANNELS.memoBlocked)
      settleSave(wcId, false)
      return { ok: false, error: 'hwp: a memo editor is open', reason: 'memo' }
    }
    // before any dialog: under no name and in no format
    if (trackedByWc.has(wcId)) {
      settleSave(wcId, false)
      return { ok: false, error: 'hwp: the document has tracked changes', reason: 'tracked' }
    }
    try {
      const current = savePathByWc.get(wcId)
      const currentFormat = current ? hwpFormatOfPath(current) : null
      const saveAsHwpx = mode === 'saveAsHwpx'
      let target: string
      const converting = currentFormat === 'hwp'
      const taken = (path: string) => existsSync(path) || isPathOpenInAnyHwpTab(path)
      let createOnly = converting || saveAsHwpx
      if (mode === 'save' && current && converting) {
        target = unusedHwpxPath(current, taken)
      } else if (mode === 'save' && current && currentFormat === 'hwpx') {
        target = current
      } else {
        const win =
          BrowserWindow.fromWebContents(e.sender) ?? BrowserWindow.getFocusedWindow() ?? undefined
        const copy = untitledCopyByWc.get(wcId)
        // a brand-new document takes the format chosen in Settings; one restored without
        // its file keeps the format of the file it came from (the recovery suggestion)
        const preferred = readHwpDefaultFormat(app)
        // a new document whose panel has a project is offered in that folder (spec 6)
        const newDir = current ? null : await runtime.newDocumentDir?.(wcId)
        const offered = current
          ? join(dirname(current), basename(current))
          : // a copy restored without its file is offered where that file was
            (hwpRecoverySaveAsDefault(wcId) ??
            join(
              newDir ?? configuredDefaultSaveDir(app),
              copy?.name ?? `${tm('untitledFile')}.${preferred}`,
            ))
        const fallback = preferred
        const suggestion = createOnly ? unusedHwpxPath(offered, taken) : offered
        // The PDF command is separate. Save As keeps an editable HWPX.
        const offerExports = false
        const picked = await showSaveDialogWithMemory(dialog, win, {
          title: tm('dlgSaveTitle'),
          // a new document has no file yet: it is offered under the untitled name in the
          // default save folder, where the shell moves it into the folder it was made from
          defaultPath: saveAsHwpx
            ? saveAsHwpxDefaultPath(suggestion)
            : saveAsDefaultPath(suggestion, offerExports),
          // one type per format, so the user can pick the other one; the document's
          // own format comes first, so it is the dialog's default type
          filters: saveAsHwpx ? saveAsHwpxFilters(tm) : saveAsFilters(fallback, offerExports, tm),
        })
        if (picked.canceled || !picked.filePath) {
          settleSave(wcId, false)
          return { ok: true, canceled: true }
        }
        const answer = saveAsTarget(picked.filePath, fallback, offerExports)
        if (answer.kind === 'pdf') {
          // no save: the renderer gathers the pages and the PDF export writes this path.
          // The document keeps its file, unsaved state and recovery copy.
          pdfSaveAsByWc.set(wcId, answer.path)
          settleSave(wcId, false)
          return { ok: true, path: answer.path, export: 'pdf' }
        }
        // The OS only confirmed the exact name it returned. An appended or
        // corrected extension must not silently select an existing file.
        createOnly ||= picked.filePath !== answer.path
        target = createOnly ? unusedHwpxPath(answer.path, taken) : answer.path
      }
      const format = hwpFormatOfPath(target)
      if (format !== 'hwpx') throw new Error('hwp: expected HWPX target')
      createOnly ||= !existsSync(target)
      pendingSaveByWc.set(wcId, { path: target, format, createOnly, allowLossyCopy: saveAsHwpx })
      return { ok: true, path: target, format }
    } catch (err) {
      settleSave(wcId, false)
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(HWP_CHANNELS.newTabs, (e, data: unknown, format: unknown): TabSpot[] => {
    if (!pendingSaveByWc.has(e.sender.id) && !pendingSubmissionByWc.has(e.sender.id)) return []
    if (!(data instanceof Uint8Array) || data.length === 0 || data.length > MAX_HWP_SAVE_BYTES) {
      return []
    }
    if ((format !== 'hwp' && format !== 'hwpx') || !bytesMatchFormat(data, format)) return []
    return newTabsOf(data, format)
  })

  ipcMain.handle(
    HWP_CHANNELS.commitSave,
    async (e, data: unknown, tabs: unknown, options?: unknown): Promise<CommitSaveResult> => {
      const wcId = e.sender.id
      const saveOptions = commitOptionsOf(options)
      const pending = pendingSaveByWc.get(wcId)
      pendingSaveByWc.delete(wcId)
      const done = (result: CommitSaveResult): CommitSaveResult => {
        settleSave(wcId, result.ok && !result.copyOnly)
        return result
      }
      if (!pending) return done({ ok: false, error: 'hwp: no save in progress' })
      if (!(data instanceof Uint8Array) || data.length === 0 || data.length > MAX_HWP_SAVE_BYTES) {
        return done({ ok: false, error: 'hwp: bad save request' })
      }
      if (!bytesMatchFormat(data, pending.format)) {
        return done({ ok: false, error: `hwp: exported bytes are not a ${pending.format} file` })
      }
      try {
        const target = pending.path
        const source = savePathByWc.get(wcId)
        const password = passwordOf(wcId)
        const snapshot = password.snapshot(!saveOptions.auto)
        const protectedWrite = snapshot.change !== null || snapshot.password !== null
        const sourceHash = source ? recordedDiskState(wcId, source)?.hash : null
        const targetBaseline = protectedWrite ? await recordDiskState(target) : null
        // split-pane copy pair: when a sibling copy changed the file after this copy
        // read or wrote it, a manual save asks before overwriting and an automatic one
        // stands down quietly; a file open nowhere else saves exactly as before
        // (decision 0036). This runs before the backup and the write, so neither
        // happens when the save is declined.
        const recorded = recordedDiskState(wcId, target)
        // the app's 30-second autosave sends auto: true, so a copy-pair conflict
        // stands down quietly instead of asking
        if (saveOptions.auto) {
          if (await shouldDeferAutoSave(target, recorded)) {
            return done({ ok: false, error: EXTERNAL_MODIFIED })
          }
        } else {
          const parent =
            BrowserWindow.fromWebContents(e.sender) ?? BrowserWindow.getFocusedWindow() ?? null
          const verdict = await confirmOverwriteIfConflicted({
            parent,
            path: target,
            recorded,
            lang: getUiLang(),
          })
          if (verdict === 'cancel') return done({ ok: false, error: EXTERNAL_MODIFIED })
        }
        // tabs, field kinds, section tails: the same corrections a recovery copy gets
        const fixed = applySaveFixes(
          data,
          pending.format,
          Array.isArray(tabs) ? (tabs as MeasuredTab[]) : undefined,
          recoveryHost.saveBaseOf(wcId),
          saveOptions.preview,
        )
        const bytes = fixed.bytes
        const tailsLost = fixed.tailsSkipped !== undefined
        if (tailsLost) {
          console.warn(
            `hwp: master pages or memos were not put back on save (${fixed.tailsSkipped})`,
          )
        }
        // HWPX has no section-tail repair, so a memo the engine cannot write would vanish
        // silently. Read the opened file (not this save's target: a Save As may change it)
        // and the written bytes, and report only what is actually gone. This must finish
        // before the write so a verification failure cannot stop the save.
        let memosLost = 0
        if (pending.format === 'hwpx' && saveOptions.memos !== undefined) {
          const opened = savePathByWc.get(wcId)
          let original: Uint8Array | null = null
          if (opened && hwpFormatOfPath(opened) === 'hwpx') {
            try {
              const sourceBytes = await readFile(opened)
              const diskPassword = password.snapshot(false).password
              original =
                diskPassword === null
                  ? sourceBytes
                  : await transformPassword(sourceBytes, 'hwpx', diskPassword, false)
            } catch {
              original = null
            }
          }
          memosLost = await lostMemoCountOf({
            saved: bytes,
            original,
            memos: saveOptions.memos,
          })
        }
        // Arot Office: retain the source, dirty state and recovery copy when an
        // HWPX export drops a memo, revision history, or another document element.
        const loss = saveOptions.contentLoss || memosLost > 0 || tailsLost || trackingDroppedByWc.has(wcId)
        if (loss && (!pending.allowLossyCopy || saveOptions.auto)) {
          return done({ ok: false, reason: 'loss', error: 'HWPX export would lose content' })
        }
        if (loss) {
          const copy = snapshot.password === null
            ? bytes
            : await transformPassword(bytes, 'hwpx', snapshot.password, true)
          await writeNewFile(target, copy)
          return done({ ok: true, path: target, copyOnly: true })
        }
        const recoveryBefore = hwpRecoveryBeforeSave(wcId)
        const written = writtenByWc.get(wcId) ?? new Set<string>()
        const backupDir = readHwpBackupDir(app)
        let backupPath: string | undefined
        await withDocumentWriteLock(target, async () => {
          if (pending.createOnly) {
            const output = snapshot.password === null
              ? bytes
              : await transformPassword(bytes, 'hwpx', snapshot.password, true)
            await writeNewFile(target, output)
            if (protectedWrite) {
              hwpRecoveryClearForProtection(wcId, target)
              password.commit(snapshot)
            }
            return
          }
          if (
            !protectedWrite &&
            source === target &&
            (await isModifiedSince(recorded, target)) &&
            (await recoveryHost.isExternallyProtected?.(wcId))
          )
            throw new Error(EXTERNAL_MODIFIED)
          if (protectedWrite) {
            const output =
              snapshot.password === null
                ? bytes
                : await transformPassword(bytes, pending.format, snapshot.password, true)
            const ensureUnchanged = async () => {
              const [sourceState, targetState] = await Promise.all([
                source ? recordDiskState(source) : null,
                recordDiskState(target),
              ])
              if (
                e.sender.isDestroyed() ||
                openPasswordsByWc.get(wcId) !== password ||
                (source && (!sourceHash || sourceState?.hash !== sourceHash)) ||
                (targetState?.hash ?? null) !== (targetBaseline?.hash ?? null)
              )
                throw new Error(EXTERNAL_MODIFIED)
            }
            await atomicWriteVia(target, (temp) => writeFile(temp, output, { mode: 0o600 }), {
              requireRename: true,
              beforeReplace: async () => {
                await ensureUnchanged()
                if (needsBackup(target, existsSync(target), written)) {
                  const dest = resolveBackupDestination(target, backupDir)
                  const previous = await readFile(target)
                  const kind = await passwordKind(previous, pending.format)
                  const backup =
                    kind === 'plain' && snapshot.password !== null
                      ? await transformPassword(previous, pending.format, snapshot.password, true)
                      : previous
                  if (kind === 'unsupported' && snapshot.password !== null) {
                    throw new Error('hwp: cannot protect the previous version')
                  }
                  await runBackupWrite(target, backupDir, () =>
                  keepBackup(dest, (name) => writeNewFile(name, backup)).then((name) => {
                    backupPath = name
                  }),
                  )
                }
                await ensureUnchanged()
                hwpRecoveryClearForProtection(wcId, target)
              },
            })
            password.commit(snapshot)
          } else {
            if (needsBackup(target, existsSync(target), written)) {
              const dest = resolveBackupDestination(target, backupDir)
              await runBackupWrite(target, backupDir, async () => {
                backupPath = await keepBackup(dest, (name) => copyFileExclusive(target, name))
              })
            }
            await atomicWriteVia(target, (temp) => writeFile(temp, bytes), { requireRename: true })
          }
        })
        await rememberDiskState(wcId, target)
        written.add(target)
        writtenByWc.set(wcId, written)
        const isNewPath = savePathByWc.get(wcId) !== target
        savePathByWc.set(wcId, target)
        // an untitled copy is a document with a file from now on
        untitledCopyByWc.delete(wcId)
        // keep the reload path in sync: a stale openPathByWc would make a
        // reloaded renderer load the OLD file and then save it over the new one
        openPathByWc.set(wcId, target)
        const allowed = allowedByWc.get(wcId) ?? new Set<string>()
        allowed.add(target)
        allowedByWc.set(wcId, allowed)
        if (pending.format === 'hwpx' && saveOptions.memos !== undefined && dirtyByWc.has(wcId)) {
          if (!recoveryAwaitingClean.has(wcId)) recoveryAwaitingClean.set(wcId, recoveryBefore)
        } else {
          dirtyByWc.delete(wcId)
          hwpRecoverySaved(wcId, recoveryAwaitingClean.get(wcId) ?? recoveryBefore)
          recoveryAwaitingClean.delete(wcId)
        }
        passwordUnsupportedByWc.delete(wcId)
        if (isNewPath) fileSavedHook?.(e.sender, target)
        return done({
          ok: true,
          path: target,
          ...(backupPath ? { backupPath } : {}),
          ...(tailsLost ? { tailsLost: true as const } : {}),
          ...(memosLost > 0 ? { memosLost } : {}),
        })
      } catch (err) {
        if (err instanceof BackupDirError) {
          return done({ ok: false, reason: 'backup_dir', error: err.dir })
        }
        return done({ ok: false, error: err instanceof Error ? err.message : String(err) })
      }
    },
  )

  // the editor's File menu: the same requests as Ctrl+S and Ctrl+P, so one path saves
  ipcMain.on(HWP_CHANNELS.fileCommand, (e, command: unknown) => {
    if (command === 'save' || command === 'saveAs') void requestHwpSave(e.sender, command)
    else if (command === 'saveSubmission' && hwpViews.has(e.sender.id))
      void requestHwpSubmissionSave(e.sender)
    else if (command === 'pdf') requestHwpPrint(e.sender, 'pdf')
    else if (command === 'preview') requestHwpPreview(e.sender, 'open')
    else if (command === 'print') requestHwpPreview(e.sender, 'print')
    else if (command === 'importPdf' && hwpViews.has(e.sender.id)) runtime.importPdf?.()
    else if (command === 'open' && hwpViews.has(e.sender.id)) runtime.openFileDialog?.()
  })

  ipcMain.on(HWP_CHANNELS.abortSave, (e) => {
    pendingSaveByWc.delete(e.sender.id)
    settleSave(e.sender.id, false)
  })

  ipcMain.handle(
    HWP_CHANNELS.beginSubmissionSave,
    async (e): Promise<BeginSubmissionSaveResult> => {
      const wcId = e.sender.id
      if (!hwpViews.has(wcId)) {
        return { ok: false, error: 'hwp: unauthorized sender' }
      }
      pendingSubmissionByWc.delete(wcId)
      if (protectedForRecovery(wcId)) {
        settleSubmission(wcId, false)
        return { ok: false, error: 'hwp: protected document' }
      }
      if (memoModalByWc.has(wcId)) {
        e.sender.send(HWP_CHANNELS.memoBlocked)
        settleSubmission(wcId, false)
        return { ok: false, error: 'hwp: a memo editor is open', reason: 'memo' }
      }
      if (trackedByWc.has(wcId)) {
        settleSubmission(wcId, false)
        return { ok: false, error: 'hwp: the document has tracked changes', reason: 'tracked' }
      }
      try {
        const win =
          BrowserWindow.fromWebContents(e.sender) ?? BrowserWindow.getFocusedWindow() ?? undefined
        const current = savePathByWc.get(wcId)
        const copy = untitledCopyByWc.get(wcId)
        const preferred = readHwpDefaultFormat(app)
        const newDir = current ? null : await runtime.newDocumentDir?.(wcId)
        const basePath = current
          ? join(dirname(current), basename(current))
          : (hwpRecoverySaveAsDefault(wcId) ??
            join(
              newDir ?? configuredDefaultSaveDir(app),
              copy?.name ?? `${tm('untitledFile')}.${preferred}`,
            ))
        const fallback = preferred
        const dir = dirname(basePath)
        const rawBase = basename(basePath).replace(/\.hwpx?$/i, '') || tm('untitledFile')
        const suffix = tm('submissionCopySuffix')
        const suggestedBase = rawBase.endsWith(`_${suffix}`) ? rawBase : `${rawBase}_${suffix}`
        const offered = join(dir, `${suggestedBase}.${fallback}`)

        const picked = await showSaveDialogWithMemory(dialog, win, {
          title: tm('saveSubmissionTitle'),
          defaultPath: offered,
          filters: saveAsFilters(fallback, false, tm),
        })
        if (picked.canceled || !picked.filePath) {
          settleSubmission(wcId, false)
          return { ok: true, canceled: true }
        }
        const answer = saveAsTarget(picked.filePath, fallback, false)
        const format = hwpFormatOfPath(answer.path)
        if (format !== 'hwpx') throw new Error('hwp: expected HWPX target')
        if (isPathOpenInAnyHwpTab(answer.path)) {
          settleSubmission(wcId, false)
          return {
            ok: false,
            reason: 'same_as_open',
            error: 'hwp: submission target matches an open document',
          }
        }
        pendingSubmissionByWc.set(wcId, { path: answer.path, format })
        return { ok: true, path: answer.path, format }
      } catch (err) {
        settleSubmission(wcId, false)
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    HWP_CHANNELS.commitSubmissionSave,
    async (
      e,
      data: unknown,
      tabs: unknown,
      options?: unknown,
    ): Promise<CommitSubmissionSaveResult> => {
      const wcId = e.sender.id
      if (!hwpViews.has(wcId)) {
        return { ok: false, error: 'hwp: unauthorized sender' }
      }
      const saveOptions = commitOptionsOf(options)
      const pending = pendingSubmissionByWc.get(wcId)
      pendingSubmissionByWc.delete(wcId)
      const done = (result: CommitSubmissionSaveResult): CommitSubmissionSaveResult => {
        settleSubmission(wcId, result.ok)
        return result
      }
      if (!pending) return done({ ok: false, error: 'hwp: no submission save in progress' })
      if (protectedForRecovery(wcId)) return done({ ok: false, error: 'hwp: protected document' })
      if (!(data instanceof Uint8Array) || data.length === 0 || data.length > MAX_HWP_SAVE_BYTES) {
        return done({ ok: false, error: 'hwp: bad submission save request' })
      }
      if (!bytesMatchFormat(data, pending.format)) {
        return done({ ok: false, error: `hwp: exported bytes are not a ${pending.format} file` })
      }
      // Defense-in-depth: another tab may have opened this path while the copy was exporting.
      if (isPathOpenInAnyHwpTab(pending.path)) {
        return done({
          ok: false,
          reason: 'same_as_open',
          error: 'hwp: submission target matches an open document',
        })
      }
      try {
        const fixed = applySaveFixes(
          data,
          pending.format,
          Array.isArray(tabs) ? (tabs as MeasuredTab[]) : undefined,
          recoveryHost.saveBaseOf(wcId),
          saveOptions.preview,
        )
        const bytes = fixed.bytes
        const tailsLost = fixed.tailsSkipped !== undefined
        if (tailsLost) {
          console.warn(
            `hwp: master pages or memos were not put back on submission save (${fixed.tailsSkipped})`,
          )
        }
        const backupDir = readHwpBackupDir(app)
        let backupPath: string | undefined
        if (existsSync(pending.path)) {
          const dest = resolveBackupDestination(pending.path, backupDir)
          await runBackupWrite(pending.path, backupDir, async () => {
            backupPath = await keepBackup(dest, (name) => copyFileExclusive(pending.path, name))
          })
        }
        await atomicWriteFile(
          pending.path,
          Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        )
        // Intentionally leave savePathByWc, openPathByWc, dirtyByWc, writtenByWc,
        // recovery, and fileSavedHook completely untouched.
        return done({
          ok: true,
          path: pending.path,
          ...(backupPath ? { backupPath } : {}),
          ...(tailsLost ? { tailsLost: true as const } : {}),
        })
      } catch (err) {
        if (err instanceof BackupDirError) {
          return done({ ok: false, reason: 'backup_dir', error: err.dir })
        }
        return done({ ok: false, error: err instanceof Error ? err.message : String(err) })
      }
    },
  )

  ipcMain.on(HWP_CHANNELS.abortSubmissionSave, (e) => {
    if (!hwpViews.has(e.sender.id)) return
    pendingSubmissionByWc.delete(e.sender.id)
    settleSubmission(e.sender.id, false)
  })

  ipcMain.on(HWP_CHANNELS.dirtyChanged, (e, dirty: unknown) => {
    const wcId = e.sender.id
    if (dirty === true) {
      dirtyByWc.add(wcId)
      return
    }
    dirtyByWc.delete(wcId)
    if (recoveryAwaitingClean.has(wcId)) {
      hwpRecoverySaved(wcId, recoveryAwaitingClean.get(wcId) ?? null)
      recoveryAwaitingClean.delete(wcId)
    }
  })

  ipcMain.on(HWP_CHANNELS.closeSaveResult, (e, ok: unknown) => {
    const waiter = closeSaveWaiters.get(e.sender.id)
    closeSaveWaiters.delete(e.sender.id)
    waiter?.(ok === true)
  })

  ipcMain.on(HWP_CHANNELS.readBytesResult, (e, result: unknown) => {
    readBytesWaiters.get(e.sender.id)?.(result)
  })

  // Language channel shared with other modules; removeHandler tolerates duplicate registration
  ipcMain.removeHandler(HWP_CHANNELS.getLanguage)
  ipcMain.handle(HWP_CHANNELS.getLanguage, () => getUiLang())

  ipcMain.handle(HWP_CHANNELS.getOutlineStyleMap, () => readHwpOutlineStyleMap(app))
  ipcMain.handle(HWP_CHANNELS.setOutlineStyleMap, (e, rawMap: unknown) => {
    if (!hwpViews.has(e.sender.id)) {
      return readHwpOutlineStyleMap(app)
    }
    if (rawMap !== null && (typeof rawMap !== 'object' || Array.isArray(rawMap))) {
      return readHwpOutlineStyleMap(app)
    }
    if (rawMap !== null) {
      const rawObj = rawMap as Record<string, unknown>
      const normalized = normalizeOutlineStyleMap(rawObj)
      // Refuse non-empty inputs whose entries are all invalid rather than wiping the stored map.
      if (Object.keys(rawObj).length > 0 && Object.keys(normalized).length === 0) {
        return readHwpOutlineStyleMap(app)
      }
    }
    const input = rawMap === null ? null : (rawMap as Record<string, number>)
    const next = writeHwpOutlineStyleMap(app, input)
    if (typeof webContents?.fromId === 'function') {
      for (const id of hwpViews) {
        const wc = webContents.fromId(id)
        if (wc && !wc.isDestroyed()) {
          wc.send(HWP_CHANNELS.outlineStyleMapChanged, next)
        }
      }
    }
    return next
  })
}

/**
 * The editor runs in an iframe that swallows Ctrl+O, Ctrl+Shift+H, Ctrl+S and Ctrl+P
 * before the page or the application menu can see them, so the shortcuts are taken
 * here, ahead of both. Those the shell owns are skipped when the shell passed no
 * action for them, which leaves the menu accelerator to do its work.
 */
function installFileShortcuts(wc: WebContents): void {
  // a clipboard/delete key the editor did not take is sent on to the page once
  let resending = false
  wc.on('before-input-event', (event, input) => {
    if (resending) {
      resending = false
      return
    }
    if (input.type !== 'keyDown' || input.isAutoRepeat) return
    if (input.alt) {
      if (hancomFileKey(wc, input)) event.preventDefault()
      return
    }
    const mod = process.platform === 'darwin' ? input.meta : input.control
    if (!mod) return
    if (
      (input.code === 'KeyE' || input.code === 'KeyC' || input.code === 'KeyX') &&
      !input.shift &&
      !input.alt
    ) {
      // these never reach the page from the application menu; the editor says whether
      // it took them (a cell block, a selected table), and otherwise the key goes on
      event.preventDefault()
      const key = input.code === 'KeyE' ? 'ctrl-e' : input.code === 'KeyC' ? 'ctrl-c' : 'ctrl-x'
      // macOS turns Cmd+C/X into copy/cut only through the menu's roles, which
      // never see a resent key, so copy stopped working there (2026-11-02 report).
      // The editor's Cmd+C/X also take a selected table, which the page's copy
      // event does not carry (issue #311).
      const mac = process.platform === 'darwin' && key !== 'ctrl-e'
      const asked = mac ? (key === 'ctrl-c' ? 'cmd-c' : 'cmd-x') : key
      void editorTakes(wc, asked).then((taken) => {
        if (taken) return
        if (mac) {
          if (key === 'ctrl-c') wc.copy()
          else wc.cut()
          return
        }
        resending = true
        const modifiers: Array<'control' | 'meta' | 'shift' | 'alt'> = []
        if (input.control) modifiers.push('control')
        if (input.meta) modifiers.push('meta')
        if (input.shift) modifiers.push('shift')
        // the key is resent by where it sits, not by what it typed: a Korean IME reports
        // it as "Process" while it composes (or as a jamo), which is no key to resend, so
        // the copy never ran and a paste brought another program's copy (2026-12-08 report)
        const keyCode = input.code.slice(3).toLowerCase()
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
      })
      return
    }
    if (input.code === 'KeyO' && !input.shift) {
      if (!runtime.openFileDialog) return
      event.preventDefault()
      runtime.openFileDialog()
      return
    }
    if (input.code === 'KeyH' && input.shift) {
      if (!runtime.goHome) return
      event.preventDefault()
      // in a table cell it is Hangul's horizontal sum; the editor says whether it took it
      void editorTakes(wc, 'ctrl-shift-h').then((taken) => {
        if (!taken) runtime.goHome?.()
      })
      return
    }
    if (input.code === 'KeyP' && !input.shift) {
      event.preventDefault()
      requestHwpPreview(wc, 'print')
      return
    }
    if (input.code !== 'KeyS') return
    event.preventDefault()
    if (!input.shift) {
      void requestHwpSave(wc, 'save')
      return
    }
    // in a block of cells it is Hangul's block sum, elsewhere "save as" as in the other editors
    void editorTakes(wc, 'ctrl-shift-s').then((taken) => {
      if (!taken) void requestHwpSave(wc, 'saveAs')
    })
  })
}

/**
 * Hangul's file keys, Alt+N/O/S/V/P: new, open, save, save as, print (decision 0060). Not on a
 * Mac, where Option with a letter types a character. True when the key was one of them.
 */
export function hancomFileKey(
  wc: WebContents,
  input: Pick<Electron.Input, 'code' | 'shift' | 'control' | 'meta'>,
): boolean {
  if (process.platform === 'darwin' || input.shift || input.control || input.meta) return false
  switch (input.code) {
    case 'KeyN':
      if (!runtime.newDocument) return false
      runtime.newDocument()
      return true
    case 'KeyO':
      if (!runtime.openFileDialog) return false
      runtime.openFileDialog()
      return true
    case 'KeyS':
      void requestHwpSave(wc, 'save')
      return true
    case 'KeyV':
      void requestHwpSave(wc, 'saveAs')
      return true
    case 'KeyP':
      requestHwpPreview(wc, 'print')
      return true
    default:
      return false
  }
}

/**
 * Asks the editor frame whether a key the main process took is one of Hangul's table keys there
 * (studio-plugin/hancom-keys.mjs, MAIN_PROCESS_KEYS), and lets it run the table command if so.
 * False when the frame cannot say: the key then does what it does in the app.
 */
export async function editorTakes(
  wc: WebContents,
  key:
    | 'ctrl-shift-s'
    | 'ctrl-shift-h'
    | 'ctrl-tab'
    | 'ctrl-shift-tab'
    | 'ctrl-e'
    | 'ctrl-c'
    | 'ctrl-x'
    | 'cmd-c'
    | 'cmd-x',
): Promise<boolean> {
  if (wc.isDestroyed()) return false
  const frame = wc.mainFrame?.framesInSubtree.find((f) => /\/studio\//.test(f.url))
  if (!frame) return false
  try {
    const taken = await frame.executeJavaScript(
      `typeof window.__ieumHancomKey === 'function' && window.__ieumHancomKey(${JSON.stringify(key)}) === true`,
    )
    return taken === true
  } catch {
    return false
  }
}

function grantAndTrack(
  wc: WebContents,
  openPath?: string | null,
  options: HwpViewOptions = {},
): void {
  const wcId = wc.id
  hwpViews.add(wcId)
  // first: its close settles the recovery copy while the view's state is still here
  trackHwpRecovery(wc)
  if (openPath && existsSync(openPath)) {
    openPathByWc.set(wcId, openPath)
    allowedByWc.set(wcId, new Set([openPath]))
    if (options.untitledCopy) {
      // a PDF opened to be imported is named as the document it becomes, in the
      // format Settings picks for new documents
      const converted = typeof options.untitledCopy === 'object' ? options.untitledCopy : null
      const name = converted
        ? `${converted.baseName}.${readHwpDefaultFormat(app)}`
        : basename(openPath)
      untitledCopyByWc.set(wcId, {
        name,
        format: hwpFormatOfPath(name) ?? 'hwp',
      })
    } else {
      savePathByWc.set(wcId, openPath)
    }
  }
  installFileShortcuts(wc)
  // the embedded editor vetoes unload while it holds unsaved edits; closing is decided by
  // requestHwpClose, which has already asked the user by the time the page unloads
  wc.on('will-prevent-unload', (event) => event.preventDefault())
  wc.setWindowOpenHandler(({ url }) => {
    const target = safeExternalUrl(url, { allowedProtocols: ['http:', 'https:', 'mailto:'] })
    if (target) void shell.openExternal(target)
    return { action: 'deny' }
  })
  wc.once('destroyed', () => {
    openPathByWc.delete(wcId)
    allowedByWc.delete(wcId)
    savePathByWc.delete(wcId)
    untitledCopyByWc.delete(wcId)
    builtIntoWc.delete(wcId)
    pendingCurrent.drop(wcId)
    dirtyByWc.delete(wcId)
    recoveryAwaitingClean.delete(wcId)
    memoModalByWc.delete(wcId)
    hwpViews.delete(wcId)
    pendingSaveByWc.delete(wcId)
    pendingSubmissionByWc.delete(wcId)
    pdfSaveAsByWc.delete(wcId)
    headlessTargetByWc.delete(wcId)
    headlessPdfByWc.delete(wcId)
    writtenByWc.delete(wcId)
    tailsByWc.delete(wcId)
    fieldKindsByWc.delete(wcId)
    trackedByWc.delete(wcId)
    trackingDroppedByWc.delete(wcId)
    diskStatesByWc.delete(wcId)
    openPasswordsByWc.delete(wcId)
    passwordUnsupportedByWc.delete(wcId)
    closeSaveWaiters.get(wcId)?.(false)
    closeSaveWaiters.delete(wcId)
    settleSave(wcId, false)
    settleSubmission(wcId, false)
  })
  // a dead renderer cannot close its memo editor; do not keep save, close and quit blocked
  wc.on('render-process-gone', () => memoModalByWc.delete(wcId))
  // nor can a page that reloads: the new page starts without one
  wc.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) memoModalByWc.delete(wcId)
  })
}

export interface HwpViewOptions {
  /**
   * `openPath` is a copy to open as a new, untitled document (a skill
   * template's, spec 5.7): it is read like a file, saved like a new document.
   * `{ baseName }` is a PDF copy the editor imports (PDF converter menu,
   * decision 0116): the new document is named `baseName` with the default format.
   */
  untitledCopy?: boolean | { baseName: string } | undefined
}

export function createHwpView(
  openPath?: string | null,
  options: HwpViewOptions = {},
): WebContentsView {
  registerHwpIpc()
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  grantAndTrack(view.webContents, openPath, options)
  void view.webContents.loadURL(rendererUrl(runtime.rendererUrl, 'hwp'))
  return view
}

/**
 * `--headless-export <file.hwp|.hwpx> --to pdf`: a hidden HWP view opens the file the way
 * a tab does and runs the File menu's own PDF export, with the command line's path in
 * place of the save dialog. The file is read as it is on disk: a recovery copy left for
 * it is neither offered nor used (hwpRecoveryOnRead).
 */
export async function exportHwpPdfHeadless(
  input: string,
  outPath: string,
  timeoutMs = 180_000,
): Promise<void> {
  registerHwpIpc()
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      preload: runtime.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  const wcId = win.webContents.id
  grantAndTrack(win.webContents, input)
  headlessTargetByWc.set(wcId, outPath)
  headlessPdfByWc.set(wcId, outPath)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const report = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      headlessWaiters.set(wcId, resolve)
      win.webContents.on('render-process-gone', (_event, details) =>
        resolve({ ok: false, error: `hwp renderer stopped (${details.reason})` }),
      )
      timer = setTimeout(
        () =>
          resolve({
            ok: false,
            // a document with an open password waits for one, and no one is there to give it
            error: `hwp export timed out after ${timeoutMs}ms (a password-protected document cannot be exported this way)`,
          }),
        timeoutMs,
      )
      void win.webContents.loadURL(rendererUrl(runtime.rendererUrl, 'hwp'))
    })
    if (!report.ok) throw new Error(report.error ?? 'hwp export failed')
  } finally {
    if (timer) clearTimeout(timer)
    headlessWaiters.delete(wcId)
    if (!win.isDestroyed()) win.destroy()
  }
}

/** Standalone window mode: `npm run dev -w @genoffice/hwp`, document path passed via argv */
export function startHwpStandalone(): void {
  registerRendererScheme()
  installNavigationGuard(app)
  installContextMenu(app, () => contextMenuLabels(getUiLang()))
  configureHwpRuntime({
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    rendererFile: join(__dirname, '../renderer/index.html'),
  })
  void app.whenReady().then(() => {
    installRendererProtocol({ hwp: join(__dirname, '../renderer') })
    registerHwpIpc()
    const win = new BrowserWindow({
      width: 1280,
      height: 900,
      webPreferences: {
        preload: runtime.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    const argPath = process.argv.slice(1).find((a) => /\.hwpx?$/i.test(a) && existsSync(a))
    grantAndTrack(win.webContents, argPath)
    void win.loadURL(rendererUrl(runtime.rendererUrl, 'hwp'))
  })
  app.on('window-all-closed', () => app.quit())
}

/**
 * Crash recovery, for the shell: a tool closed the document without saving (its copy
 * goes, as with "Don't Save"); a tab's copy slot; the title a new document's copy is
 * listed under.
 */
/**
 * Built documents (the AI's build_document): the views whose document is a
 * result loaded into them, and for each tab a build opened, the view that
 * asked for it. Only those can take a later result of the same conversation.
 */
const builtIntoWc = new Set<number>()
const builtTabOwner = new Map<number, number>()

function builtTabState(wcId: number): { alive: boolean; saved: boolean; dirty: boolean } {
  return {
    alive: hwpViews.has(wcId),
    saved: savePathByWc.has(wcId),
    dirty: hwpIsDirty(wcId),
  }
}

/** Untitled-copy state for a view that now shows a built document of its own */
function markBuiltInto(wcId: number, name: string): void {
  untitledCopyByWc.set(wcId, { name, format: 'hwpx', built: true })
  dirtyByWc.add(wcId)
  builtIntoWc.add(wcId)
  trackedByWc.delete(wcId)
  trackingDroppedByWc.delete(wcId)
  openPasswordsByWc.delete(wcId)
  passwordUnsupportedByWc.delete(wcId)
  tailsByWc.delete(wcId)
  fieldKindsByWc.delete(wcId)
}

/** how long a tab may take to take up a replacement before the result opens in a new tab */
const REPLACE_ANSWER_MS = 30_000
/** replacements waiting for the earlier result's tab; one claimed after the wait is refused */
const replaceWaiters = new BuiltReplaceWaiters(REPLACE_ANSWER_MS)
/** results going into the asking tab, committed once its editor loaded them */
const pendingCurrent = new PendingCurrentPlacements()

/** Settles a replacement with the tab's answer; only the tab that was asked can answer it */
export function builtReplacementAnswered(
  wcId: number,
  requestId: unknown,
  replaced: unknown,
): void {
  replaceWaiters.answer(wcId, requestId, replaced)
}

/** Asks a tab that shows an earlier result to show the new one; true when it did */
function askToReplaceBuilt(
  target: WebContents,
  request: { bytes: Uint8Array; name: string },
): Promise<boolean> {
  return replaceWaiters.ask(
    target.id,
    (requestId) =>
      target.send(HWP_CHANNELS.replaceBuiltDocument, {
        requestId,
        bytes: request.bytes,
        name: request.name,
      } satisfies BuiltReplacement),
    (gone) => {
      target.once('destroyed', gone)
      return () => target.removeListener('destroyed', gone)
    },
  )
}

async function placeBuiltDocument(sender: WebContents, raw: unknown): Promise<BuiltPlaceResult> {
  const parsed = parseBuiltPlaceRequest(raw)
  if (!parsed.ok) return { ok: false, error: `hwp: ${parsed.message}` }
  const request = {
    ...parsed.request,
    name: builtDocumentName(parsed.request.name, tm('untitledFile')),
  }
  const wcId = sender.id
  if (!hwpViews.has(wcId)) return { ok: false, error: 'hwp: not a Hangul editor' }
  if (request.bytes.byteLength > MAX_HWP_SAVE_BYTES) {
    return { ok: false, error: 'hwp: the built document is too large to open' }
  }
  if (!bytesMatchFormat(request.bytes, 'hwpx')) {
    return { ok: false, error: 'hwp: the built document is not a valid .hwpx document' }
  }
  const earlierId = request.replaceTab
  const earlier =
    earlierId === null
      ? null
      : {
          alive: hwpViews.has(earlierId),
          saved: savePathByWc.has(earlierId),
          openedBySender: builtTabOwner.get(earlierId) === wcId,
        }
  const where = builtPlacement(
    request,
    { ...builtTabState(wcId), holdsOwnResult: builtIntoWc.has(wcId) },
    earlier,
  )
  const title = request.name.replace(/\.hwpx$/i, '')
  if (where === 'current') {
    // nothing changes for the tab until its editor shows the result (settleBuiltDocument)
    const commit = pendingCurrent.hold(wcId, () => {
      markBuiltInto(wcId, request.name)
      runtime.nameUntitledTab?.(wcId, title)
    })
    return { ok: true, mode: 'current', name: request.name, commit }
  }
  if (where === 'replace' && earlierId !== null) {
    const target = webContents.fromId(earlierId)
    // the tab knows whether the person edited the earlier result; it loads the new one only if not
    if (target && !target.isDestroyed() && (await askToReplaceBuilt(target, request))) {
      untitledCopyByWc.set(earlierId, { name: request.name, format: 'hwpx', built: true })
      runtime.nameUntitledTab?.(earlierId, title)
      return { ok: true, mode: 'replaced', tab: earlierId, name: request.name }
    }
  }
  if (!runtime.openUntitledCopy) {
    return { ok: false, error: 'hwp: no tab can be opened here for the built document' }
  }
  // the tab reads its own copy; the folder goes with the tab
  const dir = join(app.getPath('temp'), 'ieumoffice-hwp-builds', randomUUID())
  const path = join(dir, request.name)
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(path, request.bytes)
  } catch {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
    return { ok: false, error: 'hwp: the built document could not be written for its tab' }
  }
  const tab = runtime.openUntitledCopy(path, title)
  const contents = tab === null ? undefined : webContents.fromId(tab)
  if (tab === null || !contents) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
    return { ok: false, error: 'hwp: could not open the built document in a new tab' }
  }
  builtTabOwner.set(tab, wcId)
  // a built document is unsaved from the start: closing its tab or quitting asks to save
  untitledCopyByWc.set(tab, { name: request.name, format: 'hwpx', built: true })
  dirtyByWc.add(tab)
  contents.once('destroyed', () => {
    builtTabOwner.delete(tab)
    void rm(dir, { recursive: true, force: true }).catch(() => {})
  })
  return { ok: true, mode: 'new-tab', tab, name: request.name }
}

/** The shell's hangeul-gosu spec runner for the editor's build channel */
export { setHwpGosuBuilder, type HwpGosuBuilder } from './gosu-build-ipc'

export {
  hwpRecoveryDontSave as hwpDiscardRecoveryCopy,
  hwpRecoveryIdentity,
  setHwpRecoveryTitle,
} from './recovery'
