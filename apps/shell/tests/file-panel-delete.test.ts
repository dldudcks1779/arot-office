import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'

const electronState = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  listeners: new Map<string, (...args: unknown[]) => unknown>(),
  lastMenuTemplate: [] as Array<Record<string, unknown>>,
  showMessageBox: vi.fn(async () => ({ response: 1 })),
  trashItem: vi.fn(async () => undefined),
}))

vi.mock('electron', () => ({
  BrowserWindow: class {
    static getFocusedWindow = vi.fn(() => null)
  },
  dialog: {
    showMessageBox: electronState.showMessageBox,
  },
  ipcMain: {
    handle: vi.fn((channel: string, fn: (...args: unknown[]) => unknown) => {
      electronState.handlers.set(channel, fn)
    }),
    on: vi.fn((channel: string, fn: (...args: unknown[]) => unknown) => {
      electronState.listeners.set(channel, fn)
    }),
  },
  Menu: {
    buildFromTemplate: vi.fn((template: Array<Record<string, unknown>>) => {
      electronState.lastMenuTemplate = template
      return {
        items: template,
        popup: vi.fn((opts?: { callback?: () => void }) => opts?.callback?.()),
      }
    }),
    getApplicationMenu: vi.fn(() => null),
    setApplicationMenu: vi.fn(),
  },
  shell: {
    showItemInFolder: vi.fn(),
    trashItem: electronState.trashItem,
  },
}))

import { FILE_PANEL_CHANNELS } from '../src/shared/file-panel-api'
import {
  installFilePanel,
  isOpenDocumentPath,
  notifyFilePanelQuickLookDelete,
  registerFilePanelIpc,
} from '../src/main/file-panel'
import { filePanelMenuText, type FilePanelMenuKey } from '../src/main/file-panel-strings'
import {
  isDeleteShortcut,
  nextPathAfterDelete,
  removeFileFromListing,
} from '../src/renderer/src/file-panel/file-panel-model'
import { filePanelText } from '../src/renderer/src/i18n/strings-file-panel'
import { quickLookText } from '../src/renderer/src/i18n/strings-quick-look'
import type { FolderListing, RecentEntry } from '../src/shared/home-api'

function entry(path: string): RecentEntry {
  const name = path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1)
  return {
    path,
    name,
    ext: name.slice(name.lastIndexOf('.') + 1),
    mtimeMs: 0,
    sizeBytes: 1,
    starred: false,
  }
}

describe('file panel delete model helpers', () => {
  const list = ['C:\\docs\\a.md', 'C:\\docs\\b.docx', 'C:\\docs\\c.pdf']

  it('picks the following file after deleting a non-last row, and the preceding file for the last row', () => {
    expect(nextPathAfterDelete(list, 'C:\\docs\\b.docx')).toEqual({
      path: 'C:\\docs\\c.pdf',
      index: 1,
      total: 2,
      canPrev: true,
      canNext: false,
      direction: 'down',
    })
    expect(nextPathAfterDelete(list, 'c:\\docs\\c.pdf')).toEqual({
      path: 'C:\\docs\\b.docx',
      index: 1,
      total: 2,
      canPrev: true,
      canNext: false,
      direction: 'up',
    })
    expect(nextPathAfterDelete(['C:\\docs\\only.md'], 'C:\\docs\\only.md')).toBeNull()
    expect(nextPathAfterDelete(list, 'C:\\docs\\missing.md')).toBeNull()
  })

  it('skips duplicate occurrences of the deleted file across sections and respects anchorIndex', () => {
    const withDupes = ['C:\\docs\\a.md', 'C:\\docs\\b.docx', 'C:\\docs\\c.pdf', 'c:\\docs\\b.docx']
    expect(nextPathAfterDelete(withDupes, 'C:\\docs\\b.docx', 1)).toEqual({
      path: 'C:\\docs\\c.pdf',
      index: 1,
      total: 2,
      canPrev: true,
      canNext: false,
      direction: 'down',
    })
    expect(nextPathAfterDelete(withDupes, 'C:\\docs\\b.docx', 3)).toEqual({
      path: 'C:\\docs\\c.pdf',
      index: 1,
      total: 2,
      canPrev: true,
      canNext: false,
      direction: 'up',
    })
  })

  it('removes a deleted file from a folder listing without mutating untouched listings', () => {
    const listing: FolderListing = {
      dir: 'C:\\docs',
      folders: [],
      files: [entry('C:\\docs\\a.md'), entry('C:\\docs\\b.docx')],
    }
    expect(removeFileFromListing(listing, 'C:\\docs\\other.md')).toBe(listing)
    const updated = removeFileFromListing(listing, 'c:\\docs\\a.md')
    expect(updated.files.map((f) => f.path)).toEqual(['C:\\docs\\b.docx'])
  })

  it('recognizes Delete on all platforms and Cmd+Backspace on macOS only', () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }
    expect(isDeleteShortcut({ ...base, key: 'Delete' }, false)).toBe(true)
    expect(isDeleteShortcut({ ...base, key: 'Delete' }, true)).toBe(true)
    expect(isDeleteShortcut({ ...base, key: 'Backspace' }, false)).toBe(false)
    expect(isDeleteShortcut({ ...base, key: 'Backspace' }, true)).toBe(false)
    expect(isDeleteShortcut({ ...base, key: 'Backspace', metaKey: true }, false)).toBe(false)
    expect(isDeleteShortcut({ ...base, key: 'Backspace', metaKey: true }, true)).toBe(true)
    expect(isDeleteShortcut({ ...base, key: 'Delete', shiftKey: true }, false)).toBe(false)
    expect(isDeleteShortcut({ ...base, key: 'Delete', ctrlKey: true }, false)).toBe(false)
    expect(
      isDeleteShortcut({ ...base, key: 'Backspace', metaKey: true, shiftKey: true }, true),
    ).toBe(false)
  })
})

describe('file panel delete IPC and safety checks', () => {
  let tmpDir = ''

  afterEach(() => {
    electronState.showMessageBox.mockReset()
    electronState.trashItem.mockReset()
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true })
      tmpDir = ''
    }
  })

  function setupPanel(opts: {
    openPaths: string[]
    trashItem?: (path: string) => Promise<void>
    onFileDeleted?: (path: string) => void
    withQuickLookModalGuard?: <T>(task: () => Promise<T>) => Promise<T>
    insideRoot?: (path: string) => boolean
  }) {
    const send = vi.fn()
    const shellWin = {
      isDestroyed: () => false,
      webContents: { id: 42, send },
    }
    electronState.handlers.clear()
    electronState.listeners.clear()
    installFilePanel({
      settingsPath: () => 'settings.json',
      readSetting: () => ({ open: true, width: 264 }),
      writeSetting: vi.fn(),
      shellWindow: () => shellWin as never,
      applyLayout: vi.fn(),
      uiScale: () => 1,
      lang: () => 'ko',
      viewMenuLabel: () => 'View',
      openFilePaths: () => opts.openPaths,
      listFolder: () => ({ dir: '', folders: [], files: [] }),
      isRevealable: () => false,
      trashItem: opts.trashItem,
      onFileDeleted: opts.onFileDeleted,
      withQuickLookModalGuard: opts.withQuickLookModalGuard,
    })
    registerFilePanelIpc(opts.insideRoot ?? (() => false))
    return {
      send,
      deleteHandler: electronState.handlers.get(FILE_PANEL_CHANNELS.deleteFile)!,
      menuHandler: electronState.handlers.get(FILE_PANEL_CHANNELS.itemMenu)!,
    }
  }

  it('rejects non-shell senders, out-of-scope paths, directories, and missing files', async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'fp-del-'))
    const allowedDir = join(tmpDir, 'allowed')
    const outsideDir = join(tmpDir, 'outside')
    mkdirSync(allowedDir)
    mkdirSync(outsideDir)
    const allowedFile = join(allowedDir, 'draft.md')
    const outsideFile = join(outsideDir, 'secret.md')
    writeFileSync(allowedFile, 'hi', 'utf8')
    writeFileSync(outsideFile, 'no', 'utf8')

    const trashItem = vi.fn(async () => undefined)
    const onFileDeleted = vi.fn()
    const { deleteHandler } = setupPanel({
      openPaths: [join(allowedDir, 'current.md')],
      trashItem,
      onFileDeleted,
    })

    expect(await deleteHandler({ sender: { id: 999 } }, allowedFile)).toEqual({
      ok: false,
      reason: 'not-allowed',
    })
    expect(await deleteHandler({ sender: { id: 42 } }, outsideFile)).toEqual({
      ok: false,
      reason: 'not-allowed',
    })
    expect(await deleteHandler({ sender: { id: 42 } }, allowedDir)).toEqual({
      ok: false,
      reason: 'not-allowed',
    })
    expect(await deleteHandler({ sender: { id: 42 } }, join(allowedDir, 'gone.md'))).toEqual({
      ok: false,
      reason: 'missing',
    })
    expect(electronState.showMessageBox).not.toHaveBeenCalled()
    expect(trashItem).not.toHaveBeenCalled()
    expect(onFileDeleted).not.toHaveBeenCalled()
  })

  it('blocks deleting an open document and shows an info message instead of trashing', async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'fp-del-open-'))
    const openFile = join(tmpDir, 'active.md')
    writeFileSync(openFile, 'open', 'utf8')

    const trashItem = vi.fn(async () => undefined)
    const onFileDeleted = vi.fn()
    electronState.showMessageBox.mockResolvedValueOnce({ response: 0 })
    const { deleteHandler } = setupPanel({
      openPaths: [openFile],
      trashItem,
      onFileDeleted,
    })

    expect(isOpenDocumentPath(openFile, [openFile])).toBe(true)
    expect(await deleteHandler({ sender: { id: 42 } }, openFile)).toEqual({
      ok: false,
      reason: 'open',
    })
    expect(electronState.showMessageBox).toHaveBeenCalledTimes(1)
    expect(trashItem).not.toHaveBeenCalled()
    expect(onFileDeleted).not.toHaveBeenCalled()
  })

  it('confirms with Cancel as default, respects cancellation, and trashes on confirmation', async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'fp-del-ok-'))
    const currentFile = join(tmpDir, 'current.md')
    const targetFile = join(tmpDir, 'old-notes.md')
    writeFileSync(currentFile, 'keep', 'utf8')
    writeFileSync(targetFile, 'trash me', 'utf8')

    const trashItem = vi.fn(async () => undefined)
    const onFileDeleted = vi.fn()
    const guard = vi.fn(async <T>(task: () => Promise<T>) => task())
    const { deleteHandler } = setupPanel({
      openPaths: [currentFile],
      trashItem,
      onFileDeleted,
      withQuickLookModalGuard: guard,
    })

    // User cancels
    electronState.showMessageBox.mockResolvedValueOnce({ response: 1 })
    expect(await deleteHandler({ sender: { id: 42 } }, targetFile)).toEqual({
      ok: false,
      reason: 'cancelled',
    })
    expect(guard).toHaveBeenCalledTimes(1)
    const confirmOpts = electronState.showMessageBox.mock.calls[0]![1] as Record<string, unknown>
    expect(confirmOpts.defaultId).toBe(1)
    expect(confirmOpts.cancelId).toBe(1)
    expect(trashItem).not.toHaveBeenCalled()
    expect(onFileDeleted).not.toHaveBeenCalled()

    // User confirms
    electronState.showMessageBox.mockResolvedValueOnce({ response: 0 })
    expect(await deleteHandler({ sender: { id: 42 } }, targetFile)).toEqual({ ok: true })
    expect(trashItem).toHaveBeenCalledWith(resolve(targetFile))
    expect(onFileDeleted).toHaveBeenCalledWith(resolve(targetFile))
  })

  it('reports failure and skips post-delete cleanup when moving to Trash throws', async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'fp-del-fail-'))
    const currentFile = join(tmpDir, 'current.md')
    const lockedFile = join(tmpDir, 'locked.pdf')
    writeFileSync(currentFile, 'keep', 'utf8')
    writeFileSync(lockedFile, 'locked', 'utf8')

    const trashItem = vi.fn(async () => {
      throw new Error('EBUSY')
    })
    const onFileDeleted = vi.fn()
    electronState.showMessageBox
      .mockResolvedValueOnce({ response: 0 })
      .mockResolvedValueOnce({ response: 0 })
    const { deleteHandler } = setupPanel({
      openPaths: [currentFile],
      trashItem,
      onFileDeleted,
    })

    expect(await deleteHandler({ sender: { id: 42 } }, lockedFile)).toEqual({
      ok: false,
      reason: 'failed',
    })
    expect(electronState.showMessageBox).toHaveBeenCalledTimes(2)
    expect(onFileDeleted).not.toHaveBeenCalled()
  })

  it('includes Move to Trash in the file context menu, omits it for folders, and forwards Quick Look delete', async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'fp-del-menu-'))
    const currentFile = join(tmpDir, 'current.md')
    const siblingFile = join(tmpDir, 'sibling.md')
    writeFileSync(currentFile, 'a', 'utf8')
    writeFileSync(siblingFile, 'b', 'utf8')

    const { menuHandler, send } = setupPanel({ openPaths: [currentFile] })

    await menuHandler({ sender: { id: 42 } }, 'file', siblingFile, 10, 20, false)
    expect(electronState.lastMenuTemplate.map((item) => item.label)).toContain('휴지통으로 이동')

    await menuHandler({ sender: { id: 42 } }, 'folder', tmpDir, 10, 20, false)
    expect(electronState.lastMenuTemplate.map((item) => item.label)).not.toContain(
      '휴지통으로 이동',
    )

    notifyFilePanelQuickLookDelete(siblingFile)
    expect(send).toHaveBeenCalledWith(FILE_PANEL_CHANNELS.quickLookDelete, siblingFile)
  })
})

describe('file panel delete 22-language labels', () => {
  const menuKeys: readonly FilePanelMenuKey[] = [
    'itemDelete',
    'deleteConfirmTitle',
    'deleteConfirmMessage',
    'deleteConfirmDetail',
    'deleteConfirmButton',
    'deleteCancelButton',
    'deleteOkButton',
    'deleteOpenTitle',
    'deleteOpenMessage',
    'deleteFailedTitle',
    'deleteFailedMessage',
  ]

  it('populates every delete label in all supported languages without copying English', () => {
    for (const lang of LANGS) {
      const fpLabel = filePanelText(lang, 'deleteFile')
      const qlLabel = quickLookText(lang, 'deleteFile')
      expect(fpLabel.trim().length, `file-panel ${lang}`).toBeGreaterThan(0)
      expect(qlLabel.trim().length, `quick-look ${lang}`).toBeGreaterThan(0)
      if (lang !== 'en') {
        expect(fpLabel, `file-panel ${lang}`).not.toBe('Move to Trash')
        expect(qlLabel, `quick-look ${lang}`).not.toBe('Move to Trash')
      }
      for (const key of menuKeys) {
        const text = filePanelMenuText(lang, key, { name: 'sample.md' })
        expect(text.trim().length, `menu ${key} ${lang}`).toBeGreaterThan(0)
        if (lang !== 'en' && key !== 'deleteOkButton') {
          expect(text, `menu ${key} ${lang}`).not.toBe(
            filePanelMenuText('en', key, { name: 'sample.md' }),
          )
        }
      }
    }
  })
})
