/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HomeApi } from '../src/shared/home-api'
import { LocaleProvider } from '../src/renderer/src/locale'
import { SettingsModal } from '../src/renderer/src/SettingsModal'

const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.aiOffice
})

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.click()
    await flush()
  })
}

async function openGeneral(options: {
  saved: string | null
  setDir?: HomeApi['setHwpBackupDir']
  pickDir?: HomeApi['pickHwpBackupDir']
}) {
  window.aiOffice = {
    getTheme: async () => 'system',
    getDefaultSaveDir: async () => '',
    getHwpDefaultFormat: async () => 'hwp',
    setHwpDefaultFormat: async (v: 'hwp' | 'hwpx') => v,
    getHwpBackupDir: async () => options.saved,
    setHwpBackupDir: options.setDir ?? (async (dir: string | null) => dir),
    pickHwpBackupDir: options.pickDir ?? (async () => null),
    getUpdateChannel: async () => 'stable',
    getAppVersion: async () => '1.0.0',
  } as unknown as HomeApi
  await act(async () => {
    root.render(
      createElement(
        LocaleProvider,
        { initial: 'en' },
        createElement(SettingsModal, { onClose: vi.fn() }),
      ),
    )
    await flush()
  })
  const general = Array.from(host.querySelectorAll<HTMLButtonElement>('.set-nav-item')).find((b) =>
    b.textContent?.includes('General'),
  )
  await click(general!)
}

const locationTrigger = () =>
  host.querySelector<HTMLButtonElement>('[aria-label="HWP backup file location"]')!

const backupFolderRow = () =>
  Array.from(host.querySelectorAll<HTMLDivElement>('.set-field')).find(
    (row) => row.querySelector('.set-field-label')?.textContent === 'Backup folder',
  )

describe('Settings → General: HWP backup file location', () => {
  it('defaults to the same folder as the document and hides the folder picker row', async () => {
    await openGeneral({ saved: null })
    expect(locationTrigger().dataset.value).toBe('same')
    expect(locationTrigger().textContent).toContain('Same folder as document')
    expect(backupFolderRow()).toBeUndefined()
  })

  it('shows the stored custom folder path and a Change button', async () => {
    await openGeneral({ saved: 'D:\\HwpBackups' })
    expect(locationTrigger().dataset.value).toBe('custom')
    expect(locationTrigger().textContent).toContain('Custom folder')
    const row = backupFolderRow()
    expect(row).toBeDefined()
    expect(row!.textContent).toContain('D:\\HwpBackups')
    expect(row!.querySelector('button')?.textContent).toBe('Change')
  })

  it('lets the user switch to Custom folder and pick a folder', async () => {
    const pickDir = vi.fn(async () => 'E:\\Backups\\HWP')
    await openGeneral({ saved: null, pickDir })
    await click(locationTrigger())
    const customOpt = host.querySelector<HTMLButtonElement>('.gs-dd-pop [data-value="custom"]')!
    await click(customOpt)

    const row = backupFolderRow()
    expect(row).toBeDefined()
    expect(row!.textContent).toContain('No folder selected')
    const chooseBtn = row!.querySelector<HTMLButtonElement>('button')!
    expect(chooseBtn.textContent).toBe('Choose folder')

    await click(chooseBtn)
    expect(pickDir).toHaveBeenCalledTimes(1)
    expect(backupFolderRow()!.textContent).toContain('E:\\Backups\\HWP')
    expect(backupFolderRow()!.querySelector('button')?.textContent).toBe('Change')
  })

  it('clears the stored folder when switching back to Same folder as document', async () => {
    const setDir = vi.fn(async (dir: string | null) => dir)
    await openGeneral({ saved: 'D:\\HwpBackups', setDir })
    await click(locationTrigger())
    const sameOpt = host.querySelector<HTMLButtonElement>('.gs-dd-pop [data-value="same"]')!
    await click(sameOpt)

    expect(setDir).toHaveBeenCalledWith(null)
    expect(locationTrigger().dataset.value).toBe('same')
    expect(backupFolderRow()).toBeUndefined()
  })
})

describe('the HWP backup folder setting is wired through the shell', () => {
  const read = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8')

  it('registers all three main-process handlers', () => {
    const main = read('src/main/index.ts')
    expect(main).toContain('HOME_CHANNELS.getHwpBackupDir')
    expect(main).toContain('HOME_CHANNELS.setHwpBackupDir')
    expect(main).toContain('HOME_CHANNELS.pickHwpBackupDir')
    expect(main).toContain('HWP_BACKUP_DIR_KEY')
  })

  it('exposes all three calls to the settings screen', () => {
    const preload = read('src/preload/index.ts')
    expect(preload).toContain('async getHwpBackupDir()')
    expect(preload).toContain('async setHwpBackupDir(dir)')
    expect(preload).toContain('async pickHwpBackupDir()')
    const api = read('src/shared/home-api.ts')
    expect(api).toContain("getHwpBackupDir: 'home:get-hwp-backup-dir'")
    expect(api).toContain("setHwpBackupDir: 'home:set-hwp-backup-dir'")
    expect(api).toContain("pickHwpBackupDir: 'home:pick-hwp-backup-dir'")
  })
})
