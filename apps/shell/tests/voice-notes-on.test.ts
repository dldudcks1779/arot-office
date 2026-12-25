/** Voice notes on trial: an app that does not offer them knows nothing of their files. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import voiceRelease from '../../voice/release.json'
import { appForPath, isTextFile, renameStaysInApp } from '../src/main/app-routing'
import { handleDroppedFiles, type DroppedFilesDeps } from '../src/main/dropped-files'
import { listFolder } from '../src/main/folder-tree'
import { collectLaunchPaths, LAUNCHABLE_EXTS } from '../src/main/launch-paths'
import { capabilityReport } from '../src/main/mcp/tools/formats'
import { extractQuickLook } from '../src/main/quick-look/extract'
import { offeredHomeKinds, setVoiceNotesOn } from '../src/main/voice-notes-on'
import { EDITOR_ITEM_HOME_KIND, EDITOR_ITEM_TAB_KIND } from '../src/shared/editor-choice'
import { HOME_KINDS, normalizeHomeKinds, visibleHomeKinds } from '../src/shared/home-kinds'
import { isQuickLookSupportedPath } from '../src/shared/quick-look-api'
import { VOICE_NOTES_OFF_QUERY, voiceNotesOffered } from '../src/shared/voice-notes-query'

afterEach(() => setVoiceNotesOn(true))

describe('voice notes in the shell', () => {
  it('have their place in every list', () => {
    expect(appForPath('C:/a/회의.voicenote')).toBe('voice')
    expect([appForPath('C:/a/회의.srt'), isTextFile('회의.SRT')]).toEqual(['markdown', true])
    expect(renameStaysInApp('C:/a/a.voicenote', 'b.voicenote')).toBe(true)
    expect(renameStaysInApp('C:/a/a.voicenote', 'b.docx')).toBe(false)
    expect(LAUNCHABLE_EXTS).toContain('voicenote')
    expect(HOME_KINDS).toContain('voice')
    expect(EDITOR_ITEM_TAB_KIND.voice).toBe('voice')
    expect(EDITOR_ITEM_HOME_KIND.voice).toBe('voice')
    expect(isQuickLookSupportedPath('a.voicenote')).toBe(true)
  })

  it('are released', () => {
    expect(voiceRelease.released).toBe(true)
  })
})

describe('while voice notes are not offered', () => {
  it('opens none', async () => {
    setVoiceNotesOn(false)
    expect(appForPath('C:/a/회의.voicenote')).toBeUndefined()
    // Subtitles come from nowhere else.
    expect([appForPath('C:/a/회의.srt'), isTextFile('회의.srt')]).toEqual([undefined, false])
    const named = ['C:/a/회의.voicenote', 'C:/a/b.docx']
    expect(collectLaunchPaths(named, undefined, () => true)).toEqual(['C:/a/b.docx'])
    const opened: string[] = []
    const deps = {
      openDocumentPath: (path: string) => opened.push(path) > 0,
      revealShellWindow: vi.fn(),
      showWarning: vi.fn(),
      unsupportedMessage: () => '',
      skillSourceOf: async () => undefined,
      importSkills: vi.fn(),
      noSkillsFound: vi.fn(),
    } as unknown as DroppedFilesDeps
    await handleDroppedFiles(named, deps)
    expect(opened).toEqual(['C:/a/b.docx'])
  })

  it('shows none in a folder, in a preview or to an agent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ieum-notes-'))
    try {
      const path = join(dir, '회의.voicenote')
      writeFileSync(path, '')
      const names = () => listFolder(dir, new Set()).files.map((file) => basename(file.path))
      const families = () => capabilityReport().map(({ family }) => family)
      expect(names()).toEqual(['회의.voicenote'])
      expect(families()).toContain('voice')
      expect(await extractQuickLook(path)).toMatchObject({ error: 'unreadable' })
      setVoiceNotesOn(false)
      expect(names()).toEqual([])
      expect(families()).not.toContain('voice')
      expect(await extractQuickLook(path)).toMatchObject({ error: 'unsupported' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('has no card on the home screen, also when the person had moved it or hidden others', () => {
    const shown = (stored?: object) =>
      visibleHomeKinds(offeredHomeKinds(normalizeHomeKinds(stored)))
    const own = { order: ['voice', 'pdf', ...HOME_KINDS], hidden: ['hwp'] }
    expect(shown()).toEqual(HOME_KINDS)
    expect(shown(own)[0]).toBe('voice')
    setVoiceNotesOn(false)
    expect(shown()).toEqual(HOME_KINDS.filter((kind) => kind !== 'voice'))
    expect(shown(own)[0]).toBe('pdf')
    expect(shown(own)).not.toContain('voice')
  })

  it('has no place in the manual', async () => {
    const path = '../src/renderer/src/i18n/help/help-registry'
    const topics = async (search: string) => {
      vi.resetModules()
      vi.stubGlobal('location', { search })
      const { HELP_TOPICS, helpBody, helpImage } = await import(path)
      vi.unstubAllGlobals()
      const listed = HELP_TOPICS.some(({ id }: { id: string }) => id === 'voice')
      return { listed, helpBody, helpImage }
    }
    expect((await topics(`?${new URLSearchParams(VOICE_NOTES_OFF_QUERY)}`)).listed).toBe(false)
    const { listed, helpBody, helpImage } = await topics('')
    expect(listed).toBe(true)
    const body: string = await helpBody('voice', 'fr')
    const pictures = [...body.matchAll(/\((img\/[^)]+)\)/g)].map(([, href]) => href!)
    expect(pictures).toHaveLength(2)
    for (const href of pictures) {
      expect(helpImage(href, 'ko')).toContain('.ko.png')
      expect(helpImage(href, 'fr')).toContain('.en.png')
    }
  })

  it('tells the pages by their address', () => {
    expect(voiceNotesOffered('')).toBe(true)
    expect(voiceNotesOffered(`?${new URLSearchParams(VOICE_NOTES_OFF_QUERY)}`)).toBe(false)
  })
})
