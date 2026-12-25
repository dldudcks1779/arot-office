// @vitest-environment node
/**
 * Custom backup folder for HWP/HWPX first-overwrite `.bak` files (Settings › General):
 * - Default (unset) keeps `<docPath>.bak` beside the document with identical bytes and path.
 * - Custom folder places `<name>.<parent>.<hash8>.bak` inside that folder without leaving
 *   `.bak` files in the document folder.
 * - Same-named documents from different folders never overwrite each other's backup.
 * - Missing or unwritable custom folder blocks overwriting the document (matching the
 *   existing "if backup fails, do not save" invariant) and returns `reason: 'backup_dir'`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
const showSaveDialog = vi.fn(
  async (..._args: unknown[]): Promise<{ canceled: boolean; filePath?: string }> => ({
    canceled: true,
  }),
)

interface FakeContents {
  id: number
  destroyed: boolean
  isDestroyed(): boolean
  setWindowOpenHandler(handler: unknown): void
  loadURL(url: string): Promise<void>
  send(channel: string, ...args: unknown[]): void
  on(event: string, listener: (...args: unknown[]) => void): void
  once(event: string, listener: (...args: unknown[]) => void): void
}

let nextId = 1
function fakeContents(): FakeContents {
  const contents: FakeContents = {
    id: nextId++,
    destroyed: false,
    isDestroyed: () => contents.destroyed,
    setWindowOpenHandler: () => {},
    loadURL: async () => {},
    send: () => {},
    on: () => {},
    once: () => {},
  }
  return contents
}

const userData = { dir: '' }

vi.mock('electron', () => ({
  app: {
    on: vi.fn(),
    whenReady: () => new Promise(() => {}),
    getPath: (name: string) =>
      name === 'userData' ? userData.dir : join(tmpdir(), `hwp-backup-test-${name}`),
    getLocale: () => 'en-US',
  },
  dialog: {
    showMessageBox: vi.fn(async () => ({ response: 1 })),
    showSaveDialog: (...args: unknown[]) => showSaveDialog(...args),
  },
  shell: { openExternal: vi.fn(async () => {}), showItemInFolder: vi.fn() },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: {},
  ipcRenderer: {},
  webUtils: {},
  BrowserWindow: { fromWebContents: () => null, getFocusedWindow: () => null },
  WebContentsView: class {
    webContents = fakeContents()
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: (channel: string, fn: Handler) => handlers.set(channel, fn),
    removeHandler: vi.fn(),
  },
}))

vi.mock('@genoffice/file-parse', () => ({
  hwpToText: vi.fn(async () => ''),
  parseFileToText: vi.fn(async () => ({ kind: 'text', text: '' })),
  ATTACHABLE_EXTS: new Set<string>(),
  ATTACHABLE_IMAGE_EXTS: new Set<string>(),
  ATTACHABLE_MAX_BYTES: 25 * 1024 * 1024,
  attachableMaxBytes: () => 25 * 1024 * 1024,
  ATTACHABLE_IMAGE_MAX_BYTES: 5 * 1024 * 1024,
}))

import { createHwpView } from '../src/main/hwp-main'
import {
  HWP_BACKUP_DIR_KEY,
  isExistingWritableBackupDir,
  normalizeHwpBackupDir,
  readHwpBackupDir,
} from '../src/main/backup-dir'
import { backupPathFor } from '../src/main/save-plan'
import { HWP_CHANNELS } from '../src/shared/ipc'
import type {
  BeginSaveResult,
  BeginSubmissionSaveResult,
  CommitSaveResult,
  CommitSubmissionSaveResult,
} from '../src/shared/ipc'

const call = <T>(channel: string, contents: FakeContents, ...args: unknown[]): T =>
  handlers.get(channel)!({ sender: contents }, ...args) as T

/** Valid ZIP-signature bytes for HWPX container validation. */
const HWPX_NEW = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x41, 0x42, 0x43])
const HWPX_V2 = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x51, 0x52, 0x53])

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-hwp-backup-dir-'))
  userData.dir = join(dir, 'userData')
  mkdirSync(userData.dir, { recursive: true })
  showSaveDialog.mockClear()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function storeBackupDir(value: unknown): void {
  writeFileSync(
    join(userData.dir, 'app-settings.json'),
    JSON.stringify({ [HWP_BACKUP_DIR_KEY]: value }),
  )
}

async function openAndSave(docPath: string, bytes: Uint8Array): Promise<CommitSaveResult> {
  const contents = createHwpView(docPath).webContents as unknown as FakeContents
  await call<Promise<Uint8Array>>(HWP_CHANNELS.readFile, contents, docPath)
  const begin = await call<Promise<BeginSaveResult>>(HWP_CHANNELS.beginSave, contents, 'save')
  if (!begin.ok || 'canceled' in begin) throw new Error('beginSave failed')
  return call<Promise<CommitSaveResult>>(HWP_CHANNELS.commitSave, contents, bytes, [], {})
}

describe('the backup folder setting', () => {
  it('accepts absolute paths and rejects relative, empty, or non-string values', () => {
    const abs = join(dir, 'backups')
    expect(normalizeHwpBackupDir(abs)).toBe(abs)
    expect(normalizeHwpBackupDir(`  ${abs}  `)).toBe(abs)
    expect(normalizeHwpBackupDir('relative/backups')).toBeNull()
    expect(normalizeHwpBackupDir('')).toBeNull()
    expect(normalizeHwpBackupDir('   ')).toBeNull()
    expect(normalizeHwpBackupDir(null)).toBeNull()
    expect(normalizeHwpBackupDir(undefined)).toBeNull()
    expect(normalizeHwpBackupDir(42)).toBeNull()
  })

  it('reads hwpBackupDir from app-settings.json and survives missing or corrupt files', () => {
    const app = { getPath: (): string => userData.dir }
    expect(readHwpBackupDir(app)).toBeNull()
    const configured = join(dir, 'backups')
    storeBackupDir(configured)
    expect(readHwpBackupDir(app)).toBe(configured)
    writeFileSync(join(userData.dir, 'app-settings.json'), '{not json')
    expect(readHwpBackupDir(app)).toBeNull()
  })

  it('verifies existing writable directories without creating missing ones', () => {
    const missing = join(dir, 'does-not-exist')
    expect(isExistingWritableBackupDir(missing)).toBe(false)
    expect(existsSync(missing)).toBe(false)

    const filePath = join(dir, 'a-file.txt')
    writeFileSync(filePath, 'hello')
    expect(isExistingWritableBackupDir(filePath)).toBe(false)

    const existing = join(dir, 'existing-dir')
    mkdirSync(existing)
    expect(isExistingWritableBackupDir(existing)).toBe(true)
  })
})

describe('HWP backup placement on save', () => {
  it('keeps the exact legacy path and bytes beside the document when unset (default)', async () => {
    const docDir = join(dir, 'docs')
    mkdirSync(docDir)
    const docPath = join(docDir, 'report.hwpx')
    const original = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02, 0x03])
    writeFileSync(docPath, original)

    const result = await openAndSave(docPath, HWPX_NEW)
    expect(result).toEqual({
      ok: true,
      path: docPath,
      backupPath: `${docPath}.bak`,
    })
    expect(readFileSync(`${docPath}.bak`)).toEqual(original)
    expect(Uint8Array.from(readFileSync(docPath))).toEqual(HWPX_NEW)
  })

  it('writes the backup into the configured folder and leaves the document folder clean', async () => {
    const backupDir = join(dir, 'backups')
    const docDir = join(dir, 'project-a')
    mkdirSync(backupDir)
    mkdirSync(docDir)
    storeBackupDir(backupDir)

    const docPath = join(docDir, 'report.hwpx')
    const original = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xaa, 0xbb])
    writeFileSync(docPath, original)

    const expectedBackup = backupPathFor(docPath, backupDir)
    const result = await openAndSave(docPath, HWPX_NEW)
    expect(result).toEqual({
      ok: true,
      path: docPath,
      backupPath: expectedBackup,
    })
    expect(dirname(expectedBackup)).toBe(backupDir)
    expect(existsSync(`${docPath}.bak`)).toBe(false)
    expect(readFileSync(expectedBackup)).toEqual(original)
    expect(Uint8Array.from(readFileSync(docPath))).toEqual(HWPX_NEW)
  })

  it('keeps distinct backups when documents in different folders share the same name and parent name', async () => {
    const backupDir = join(dir, 'backups')
    const folderA = join(dir, 'team-a', 'drafts')
    const folderB = join(dir, 'team-b', 'drafts')
    mkdirSync(backupDir, { recursive: true })
    mkdirSync(folderA, { recursive: true })
    mkdirSync(folderB, { recursive: true })
    storeBackupDir(backupDir)

    const docA = join(folderA, 'plan.hwpx')
    const docB = join(folderB, 'plan.hwpx')
    const originalA = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x11, 0x11])
    const originalB = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x22, 0x22])
    writeFileSync(docA, originalA)
    writeFileSync(docB, originalB)

    const resA = await openAndSave(docA, HWPX_NEW)
    const resB = await openAndSave(docB, HWPX_V2)
    expect(resA.ok && resB.ok).toBe(true)
    if (!resA.ok || !resB.ok) throw new Error('expected both saves to succeed')
    expect(resA.backupPath).toBeTruthy()
    expect(resB.backupPath).toBeTruthy()
    expect(resA.backupPath).not.toBe(resB.backupPath)
    expect(dirname(resA.backupPath!)).toBe(backupDir)
    expect(dirname(resB.backupPath!)).toBe(backupDir)
    expect(readFileSync(resA.backupPath!)).toEqual(originalA)
    expect(readFileSync(resB.backupPath!)).toEqual(originalB)
    expect(existsSync(`${docA}.bak`)).toBe(false)
    expect(existsSync(`${docB}.bak`)).toBe(false)
  })

  it('blocks saving and preserves the original document when the configured backup folder is missing', async () => {
    const missingBackupDir = join(dir, 'missing-backups')
    const docDir = join(dir, 'docs')
    mkdirSync(docDir)
    storeBackupDir(missingBackupDir)

    const docPath = join(docDir, 'report.hwpx')
    const original = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x99, 0x88])
    writeFileSync(docPath, original)

    const result = await openAndSave(docPath, HWPX_NEW)
    expect(result).toEqual({
      ok: false,
      reason: 'backup_dir',
      error: missingBackupDir,
    })
    // Original file is untouched, no fallback .bak in original folder, missing folder not recreated
    expect(readFileSync(docPath)).toEqual(original)
    expect(existsSync(`${docPath}.bak`)).toBe(false)
    expect(existsSync(missingBackupDir)).toBe(false)
  })

  it('still allows saving a brand-new file even if the configured backup folder is missing', async () => {
    const missingBackupDir = join(dir, 'missing-backups')
    const docDir = join(dir, 'docs')
    mkdirSync(docDir)
    storeBackupDir(missingBackupDir)

    const newPath = join(docDir, 'brand-new.hwpx')
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: newPath })
    const contents = createHwpView().webContents as unknown as FakeContents
    const begin = await call<Promise<BeginSaveResult>>(HWP_CHANNELS.beginSave, contents, 'save')
    expect(begin).toEqual({ ok: true, path: newPath, format: 'hwpx' })

    const result = await call<Promise<CommitSaveResult>>(
      HWP_CHANNELS.commitSave,
      contents,
      HWPX_NEW,
      [],
      {},
    )
    expect(result).toEqual({ ok: true, path: newPath })
    expect(Uint8Array.from(readFileSync(newPath))).toEqual(HWPX_NEW)
  })

  it('uses the configured backup folder for submission copies and blocks when missing', async () => {
    const backupDir = join(dir, 'backups')
    const docDir = join(dir, 'docs')
    mkdirSync(backupDir)
    mkdirSync(docDir)
    storeBackupDir(backupDir)

    const openDoc = join(docDir, 'working.hwpx')
    const existingSub = join(docDir, 'working_submission.hwpx')
    writeFileSync(openDoc, 'working-original')
    writeFileSync(existingSub, 'prior-submission')

    const contents = createHwpView(openDoc).webContents as unknown as FakeContents
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: existingSub })
    const begin = await call<Promise<BeginSubmissionSaveResult>>(
      HWP_CHANNELS.beginSubmissionSave,
      contents,
    )
    expect(begin).toEqual({ ok: true, path: existingSub, format: 'hwpx' })

    const commit = await call<Promise<CommitSubmissionSaveResult>>(
      HWP_CHANNELS.commitSubmissionSave,
      contents,
      HWPX_NEW,
      [],
      {},
    )
    const expectedBackup = backupPathFor(existingSub, backupDir)
    expect(commit).toEqual({ ok: true, path: existingSub, backupPath: expectedBackup })
    expect(readFileSync(expectedBackup, 'utf8')).toBe('prior-submission')
    expect(existsSync(`${existingSub}.bak`)).toBe(false)

    // Remove the backup folder and verify overwriting fails cleanly with reason: 'backup_dir'
    rmSync(backupDir, { recursive: true, force: true })
    writeFileSync(existingSub, 'second-submission')
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: existingSub })
    await call<Promise<BeginSubmissionSaveResult>>(HWP_CHANNELS.beginSubmissionSave, contents)
    const blocked = await call<Promise<CommitSubmissionSaveResult>>(
      HWP_CHANNELS.commitSubmissionSave,
      contents,
      HWPX_V2,
      [],
      {},
    )
    expect(blocked).toEqual({ ok: false, reason: 'backup_dir', error: backupDir })
    expect(readFileSync(existingSub, 'utf8')).toBe('second-submission')
  })
})
