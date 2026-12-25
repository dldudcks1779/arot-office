import { LANGS } from '@genoffice/i18n'
import { describe, expect, it, vi } from 'vitest'
import { applyOsRecentFileSetting, clearOsRecentFiles } from '../src/main/recent-file-settings'
import { strings } from '../src/renderer/src/strings'
import { normalizeRecentFileSettings } from '../src/shared/recent-file-settings'

describe('recent file settings', () => {
  it('keeps both defaults for old or invalid settings and treats the two choices independently', () => {
    expect(normalizeRecentFileSettings(undefined)).toEqual({ showOnHome: true, record: true })
    expect(normalizeRecentFileSettings({ showOnHome: false, record: 'false' })).toEqual({
      showOnHome: false,
      record: true,
    })
    expect(normalizeRecentFileSettings({ record: false })).toEqual({
      showOnHome: true,
      record: false,
    })
  })

  it('removes the Windows Recent category when disabled and restores the default on enable', () => {
    const app = { clearRecentDocuments: vi.fn(), setJumpList: vi.fn(() => 'ok') }
    applyOsRecentFileSetting(app, 'win32', false)
    expect(app.setJumpList).toHaveBeenLastCalledWith([])
    expect(app.clearRecentDocuments).toHaveBeenCalledOnce()
    applyOsRecentFileSetting(app, 'win32', true)
    expect(app.setJumpList).toHaveBeenLastCalledWith(null)
  })

  it('clears the operating system application history only on Windows and macOS', () => {
    const app = { clearRecentDocuments: vi.fn(), setJumpList: vi.fn() }
    clearOsRecentFiles(app, 'win32')
    applyOsRecentFileSetting(app, 'darwin', false)
    clearOsRecentFiles(app, 'linux')
    expect(app.clearRecentDocuments).toHaveBeenCalledTimes(2)
    expect(app.setJumpList).not.toHaveBeenCalled()
  })

  it('localizes every new control, confirmation and error', () => {
    const keys = [
      'setShowRecentFiles',
      'setShowRecentFilesDesc',
      'setRecordRecentFiles',
      'setRecordRecentFilesDesc',
      'recentFilesClear',
      'recentFilesClearConfirm',
      'recentFilesClearFailed',
      'recentFilesSettingsFailed',
    ] as const
    for (const lang of LANGS) {
      for (const key of keys) {
        expect(strings[lang][key].trim()).not.toBe('')
        if (lang !== 'en') expect(strings[lang][key]).not.toBe(strings.en[key])
      }
    }
  })
})
