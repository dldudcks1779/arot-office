import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ dialog: {}, ipcMain: {}, shell: {}, app: {} }))
const { freePath, picturesIn } = await import('../src/main/photos-main')

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-photos-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('never gives out a name that is taken', () => {
  expect(freePath(dir, 'photo', '.jpg')).toBe(join(dir, 'photo.jpg'))
  writeFileSync(join(dir, 'photo.jpg'), '')
  writeFileSync(join(dir, 'photo (2).jpg'), '')
  expect(freePath(dir, 'photo', '.jpg')).toBe(join(dir, 'photo (3).jpg'))
  expect(freePath(dir, 'Covered')).toBe(join(dir, 'Covered'))
})

it('lists the pictures of a folder the way a file window does, and nothing else', async () => {
  for (const name of ['10.jpg', '9.PNG', 'a.docx', '.hidden.png', 'plan.drawio.png']) {
    writeFileSync(join(dir, name), '')
  }
  mkdirSync(join(dir, 'album.jpg'))
  expect(await picturesIn(dir)).toEqual(['9.PNG', '10.jpg'])
  expect(await picturesIn(join(dir, 'gone'))).toEqual([])
})
