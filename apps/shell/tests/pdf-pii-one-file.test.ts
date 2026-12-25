/**
 * "Redact personal information" takes one PDF at a time (decision 0243): the main process
 * holds the line on its own, whatever its window sends.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PdfPiiFindReply, PdfPickResult } from '../src/shared/pdf-tools-api'

const electron = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const contents = {
    id: 1,
    send: () => {},
    isDestroyed: () => false,
    setWindowOpenHandler: () => {},
  }
  class BrowserWindow {
    webContents = contents
    isDestroyed = () => false
    removeMenu() {}
    once() {}
    on() {}
    loadFile = async () => {}
    loadURL = async () => {}
  }
  return { handlers, contents, BrowserWindow }
})
vi.mock('electron', () => ({
  app: { getPath: () => '', on: () => {}, isPackaged: false, getName: () => 'test' },
  BrowserWindow: electron.BrowserWindow,
  Menu: {},
  dialog: {},
  ipcMain: {
    handle: (name: string, run: (...args: unknown[]) => unknown) =>
      electron.handlers.set(name, run),
    on: () => {},
  },
  ipcRenderer: {},
  nativeImage: {},
  nativeTheme: {},
  net: {},
  protocol: {},
  screen: {},
  session: {},
  shell: {},
  clipboard: {},
  safeStorage: {},
  utilityProcess: {},
  webContents: {},
}))

import { configurePdfToolsWindow, openPdfToolsWindow } from '../src/main/pdf-tools/pdf-tools-window'
import { PDF_TOOLS_CHANNELS } from '../src/shared/pdf-tools-api'
import { PII_MASK_MANY_FILES, piiJobTakes } from '../src/shared/pii-mask-files'

const dir = mkdtempSync(join(tmpdir(), 'ieum-pii-one-'))
const runJob = vi.fn(async (..._args: unknown[]) => ({
  ok: true as const,
  value: { ok: true, candidates: [], pageNotes: [] } as unknown,
}))
const call = async <T>(channel: string, ...args: unknown[]) =>
  (await electron.handlers.get(channel)!({ sender: electron.contents }, ...args)) as T
const find = (inputIds: string[], startOver = false) =>
  call<PdfPiiFindReply>(PDF_TOOLS_CHANNELS.piiFind, {
    inputIds,
    kinds: ['phone'],
    ...(startOver ? { startOver } : {}),
  })
let ids: string[] = []

beforeAll(async () => {
  const paths: string[] = []
  for (const name of ['a.pdf', 'b.pdf']) {
    const doc = await PDFDocument.create()
    doc.addPage()
    const path = join(dir, name)
    writeFileSync(path, await doc.save())
    paths.push(path)
  }
  configurePdfToolsWindow({
    lang: () => 'en',
    theme: () => 'light',
    parentWindow: () => null,
    runJob,
    cancelJob: () => true,
  } as unknown as Parameters<typeof configurePdfToolsWindow>[0])
  openPdfToolsWindow()
  const picked = await call<PdfPickResult>(PDF_TOOLS_CHANNELS.dropInputs, paths, 'pdf', 'pdf')
  ids = picked.inputs.map((input) => input.id)
  expect(ids).toHaveLength(2)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the main process with one PDF at a time', () => {
  it('ships with the switch off', () => {
    expect(PII_MASK_MANY_FILES).toBe(false)
  })

  it('refuses to find in two files and reads neither', async () => {
    expect(await find(ids, true)).toEqual({ ok: false, error: 'one-file' })
    expect(runJob).not.toHaveBeenCalled()
  })

  it('finds in one file, again in the same one, and not in a second beside it', async () => {
    const [a, b] = ids as [string, string]
    expect(await find([a], true)).toMatchObject({ ok: true })
    expect(await find([a])).toMatchObject({ ok: true })
    expect(runJob).toHaveBeenCalledTimes(2)

    expect(await find([b])).toEqual({ ok: false, error: 'one-file' })
    expect(runJob).toHaveBeenCalledTimes(2)
    // a new job lets the first file go
    const next = await find([b], true)
    expect(next.ok && next.state.files.map((file) => file.inputId)).toEqual([b])
  })

  it('refuses to make files from two', async () => {
    const request = { inputIds: ids, picked: [], outputs: { pdf: true, text: false } }
    expect(await call(PDF_TOOLS_CHANNELS.piiRun, request)).toEqual({ ok: false, error: 'one-file' })
  })
})

describe('piiJobTakes', () => {
  it('counts files, not mentions, and has no limit once the switch is on', () => {
    expect(piiJobTakes([])).toBe(true)
    expect(piiJobTakes(['a', 'a'])).toBe(true)
    expect(piiJobTakes(['a', 'b'])).toBe(false)
    expect(piiJobTakes(['a', 'b', 'c'], true)).toBe(true)
  })
})
