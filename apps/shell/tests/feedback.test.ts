// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LANGS, PRODUCT_REPO_SLUG } from '@genoffice/i18n'
import {
  FEEDBACK_STRINGS,
  FEEDBACK_SURVEY_URL,
  feedbackDetails,
  feedbackText,
  platformLabel,
} from '../src/main/feedback'

/**
 * Fixed by reading the source (index.ts needs a running Electron): the
 * feedback entry is in whatever Help menu is installed. The app opens
 * this project's issue tracker without sending or copying diagnostics.
 */

const src = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const index = src('../src/main/index.ts')

describe('feedback strings', () => {
  const keys = Object.keys(FEEDBACK_STRINGS.zh).sort()

  it('fills every key in every UI language', () => {
    for (const lang of LANGS) {
      const dict = FEEDBACK_STRINGS[lang] as Record<string, string>
      expect(Object.keys(dict).sort(), lang).toEqual(keys)
      for (const key of keys) expect(dict[key].trim(), `${lang}.${key}`).not.toBe('')
    }
  })

  it('keeps the details placeholders in every language', () => {
    for (const lang of LANGS) {
      const dict = FEEDBACK_STRINGS[lang] as Record<string, string>
      for (const token of ['{version}', '{os}', '{language}'])
        expect(dict.details, `${lang}.details`).toContain(token)
    }
  })

  it('never types the product name', () => {
    expect(JSON.stringify(FEEDBACK_STRINGS)).not.toMatch(/IeumOffice|이음오피스|GenOffice/)
  })
})

describe('the diagnostics block', () => {
  it('carries version, OS and language, and substitutes every placeholder', () => {
    const text = feedbackDetails('en', {
      version: '0.12.1',
      os: 'Windows 10.0.22631',
      language: 'en',
    })
    expect(text).toContain('0.12.1')
    expect(text).toContain('Windows 10.0.22631')
    expect(text).toContain('en')
    expect(text).not.toMatch(/\{[a-z]+\}/)
  })

  it('names the three platforms the desktop app runs on', () => {
    expect(platformLabel('win32')).toBe('Windows')
    expect(platformLabel('darwin')).toBe('macOS')
    expect(platformLabel('linux')).toBe('Linux')
    expect(platformLabel('freebsd')).toBe('freebsd')
  })

  it('uses the same text as the strings the dialog renders', () => {
    expect(feedbackText('ko', 'btnCancel')).toBe(FEEDBACK_STRINGS.ko.btnCancel)
  })
})

describe('the feedback address', () => {
  it('uses the issue tracker for this distribution without any query parameters', () => {
    expect(PRODUCT_REPO_SLUG).toBe('dldudcks1779/arot-office')
    expect(FEEDBACK_SURVEY_URL).toBe(`https://github.com/${PRODUCT_REPO_SLUG}/issues`)
  })
})

describe('the shell wiring', () => {
  it('offers the feedback entry from whatever Help menu is installed', () => {
    expect(index).toMatch(/withHelpItems\(\)/)
    expect(index).toContain('FEEDBACK_MENU_ID')
    expect(index).toMatch(/id: FEEDBACK_MENU_ID/)
    expect(index).toMatch(/click: \(\) => void openFeedbackSurvey\(\)/)
  })

  it('opens the issue tracker without copying or including diagnostics', () => {
    const handler = index.match(/async function openFeedbackSurvey\(\)[^{]*\{([\s\S]*?)\n\}/)?.[1]
    expect(handler).toContain('shell.openExternal(FEEDBACK_SURVEY_URL)')
    expect(handler).not.toMatch(/clipboard|feedbackDetails|showMessageBox/)
    for (const channel of ['openFeedbackSurvey', 'openRightsContact']) {
      expect(index).toContain(
        `ipcMain.handle(HOME_CHANNELS.${channel}, () => {\n    void openFeedbackSurvey()`,
      )
    }
  })

  it('retains the IPC bridge for the feedback command', () => {
    expect(src('../src/preload/index.ts')).toMatch(/openFeedbackSurvey\(\)/)
    expect(src('../src/shared/home-api.ts')).toMatch(/openFeedbackSurvey/)
  })
})
