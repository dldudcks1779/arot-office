import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readDocument } from '../src/main/doc-picker/read-document'

const deps = vi.hoisted(() => ({
  has: vi.fn(),
  saved: vi.fn(),
  parse: vi.fn(),
  stat: vi.fn(),
}))
vi.mock('node:fs/promises', () => ({ stat: deps.stat }))
vi.mock('@genoffice/electron-utils', () => ({ sharedPathGrants: () => ({ has: deps.has }) }))
vi.mock('@genoffice/electron-utils/unsaved-files', () => ({ assertFileSaved: deps.saved }))
vi.mock('@genoffice/file-parse', () => ({
  ATTACHABLE_EXTS: new Set(['md', 'png']),
  ATTACHABLE_IMAGE_EXTS: new Set(['png']),
  diagramPictureExtOfName: () => null,
  attachableMaxBytes: () => 100,
  parseFileToText: deps.parse,
}))

beforeEach(() => {
  vi.resetAllMocks()
  deps.has.mockImplementation((id) => id === 7)
  deps.stat.mockResolvedValue({ isFile: () => true, size: 50 })
  deps.parse.mockResolvedValue({ ok: true, kind: 'text', text: '{{name}}' + 'a'.repeat(24000) })
})

describe('document reader', () => {
  it('rejects paths from another view, images, invalid formats and bad offsets before opening', async () => {
    expect(await readDocument(8, 'a.md', 0)).toBeNull()
    expect(await readDocument(7, 'a.md', -1)).toBeNull()
    expect(await readDocument(7, 'a.png', 0)).toBeNull()
    expect(await readDocument(7, 'a.exe', 0)).toBeNull()
    expect(deps.stat).not.toHaveBeenCalled()
  })
  it('rejects oversized files and unsaved changes before parsing', async () => {
    deps.stat.mockResolvedValueOnce({ isFile: () => true, size: 101 })
    expect(await readDocument(7, 'a.md', 0)).toBeNull()
    deps.saved.mockRejectedValueOnce(new Error('unsaved'))
    expect(await readDocument(7, 'a.md', 0)).toBeNull()
    expect(deps.parse).not.toHaveBeenCalled()
  })
  it('returns bounded pages of the masked parse only and rechecks on every read', async () => {
    const first = await readDocument(7, 'a.md', 0)
    expect(first?.text).toHaveLength(24000)
    expect(first?.text.startsWith('{{name}}')).toBe(true)
    expect(await readDocument(7, 'a.md', 24000)).toEqual({ text: 'aaaaaaaa', total: 24008 })
    deps.parse.mockResolvedValueOnce({ ok: false, error: 'private' })
    expect(await readDocument(7, 'a.md', 0)).toBeNull()
    expect(deps.saved).toHaveBeenCalledTimes(3)
  })
})
