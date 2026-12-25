/** The switch of the image editor (decisions 0249 and 0265): an app that does not offer it treats pictures as before. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appForPath, renameStaysInApp } from '../src/main/app-routing'
import { handleDroppedFiles, type DroppedFilesDeps } from '../src/main/dropped-files'
import { listFolder } from '../src/main/folder-tree'
import { isPlainPicture, setImageEditorOn } from '../src/main/image-editor-on'
import { collectLaunchPaths } from '../src/main/launch-paths'
import { capabilityReport } from '../src/main/mcp/tools/formats'
import { IMAGE_EDITOR_OFF_QUERY, imageEditorOffered } from '../src/shared/image-editor-query'

afterEach(() => setImageEditorOn(true))

describe('while the image editor is not offered', () => {
  it('opens no picture, and still every drawing and document', () => {
    setImageEditorOn(false)
    expect(appForPath('C:/a/photo.PNG')).toBeUndefined()
    expect(appForPath('C:/a/map.drawio.png')).toBe('diagram')
    expect(appForPath('C:/a/board.excalidraw.png')).toBe('whiteboard')
    expect(renameStaysInApp('C:/a/photo.png', 'other.jpg')).toBe(true)
    const named = ['C:/a/photo.jpg', 'C:/a/map.drawio.png', 'C:/a/old.doc', 'C:/a/b.docx']
    expect(collectLaunchPaths(named, undefined, () => true)).toEqual(named.slice(1))
    setImageEditorOn(true)
    expect(collectLaunchPaths(named, undefined, () => true)).toEqual(named)
  })

  it('passes over a picture dropped on home without a word', async () => {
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
    setImageEditorOn(false)
    await handleDroppedFiles(['C:/a/photo.jpg', 'C:/a/b.docx'], deps)
    await handleDroppedFiles(['C:/a/photo.jpg'], deps)
    expect(opened).toEqual(['C:/a/b.docx'])
    expect(deps.showWarning).not.toHaveBeenCalled()
    setImageEditorOn(true)
    await handleDroppedFiles(['C:/a/photo.jpg'], deps)
    expect(opened).toEqual(['C:/a/b.docx', 'C:/a/photo.jpg'])
  })

  it('shows pictures in a folder only where they open', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ieum-pictures-'))
    try {
      for (const name of ['a.docx', 'photo.JPG', 'map.drawio.png', 'icon.svg']) {
        writeFileSync(join(dir, name), '')
      }
      const names = () =>
        listFolder(dir, new Set())
          .files.map((file) => basename(file.path))
          .sort()
      expect(names()).toEqual(['a.docx', 'map.drawio.png', 'photo.JPG'])
      setImageEditorOn(false)
      expect(names()).toEqual(['a.docx', 'map.drawio.png'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('is not named to agents', () => {
    const families = () => capabilityReport().map((entry) => entry.family)
    expect(families()).toContain('image')
    setImageEditorOn(false)
    expect(families()).not.toContain('image')
  })

  it('tells the pages by their address', () => {
    expect(imageEditorOffered('')).toBe(true)
    expect(imageEditorOffered('?mode=help')).toBe(true)
    const query = new URLSearchParams({ mode: 'help', ...IMAGE_EDITOR_OFF_QUERY })
    expect(imageEditorOffered(`?${query}`)).toBe(false)
  })

  it('knows a plain picture from a drawing saved as one', () => {
    expect(isPlainPicture('a.JPEG')).toBe(true)
    expect(isPlainPicture('a.drawio.png')).toBe(false)
    expect(isPlainPicture('a.svg')).toBe(false)
  })
})
