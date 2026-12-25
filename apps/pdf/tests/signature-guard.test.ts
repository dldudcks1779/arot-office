// @vitest-environment node
/**
 * Writes over a certificate-signed PDF: a manual save and every page change that rewrites the
 * open file ask first, an automatic save is held back, and nothing is asked once there is no
 * intact signature left to lose.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import forge from 'node-forge'
import { PDFDocument } from 'pdf-lib'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: { sender: { id: number } }, ...args: unknown[]) => unknown
const handlers = new Map<string, IpcHandler>()
const showMessageBox = vi.fn()
let nextWcId = 1

vi.mock('electron', () => ({
  app: { on: vi.fn(), whenReady: vi.fn(() => new Promise(() => {})) },
  dialog: { showMessageBox: (...args: unknown[]) => showMessageBox(...args) },
  shell: {},
  BrowserWindow: class {
    static fromWebContents() {
      return null
    }
    static getFocusedWindow() {
      return null
    }
  },
  WebContentsView: class {
    webContents = {
      id: nextWcId++,
      once: vi.fn(),
      on: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(),
    }
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => handlers.set(channel, handler)),
    on: vi.fn((channel: string, handler: IpcHandler) => handlers.set(channel, handler)),
    removeHandler: vi.fn(),
  },
}))

import { LANGS } from '@genoffice/i18n'
import { createPdfView } from '../src/main/pdf-main'
import { signPdf } from '../src/main/pdf-sign'
import { readPdfSignatures } from '../src/main/pdf-signatures'
import { SIGNATURE_GUARD_STRINGS, signatureRisk } from '../src/main/signature-guard'
import { isSignatureKept, PDF_CHANNELS } from '../src/shared/ipc'

const SAVE_ANYWAY = { response: 0 }
const CANCEL = { response: 1 }
const PASSWORD = 'pw'
const dirs: string[] = []
let signed: Uint8Array
let plain: Uint8Array

beforeAll(async () => {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 86_400_000)
  const name = [{ name: 'commonName', value: 'Signer' }]
  cert.setSubject(name)
  cert.setIssuer(name)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], PASSWORD, { algorithm: '3des' })
  const doc = await PDFDocument.create()
  doc.addPage([300, 300]).drawText('Contract', { x: 40, y: 200 })
  doc.addPage([300, 300])
  plain = await doc.save()
  signed = await signPdf(plain, {
    p12: Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'),
    password: PASSWORD,
  })
}, 60_000)

afterEach(() => {
  showMessageBox.mockReset()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function open(bytes: Uint8Array): { path: string; sender: { id: number } } {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-signature-guard-'))
  dirs.push(dir)
  const path = join(dir, 'contract.pdf')
  writeFileSync(path, bytes)
  const view = createPdfView(path)
  return { path, sender: { id: (view.webContents as unknown as { id: number }).id } }
}

type Result = { ok: boolean; error?: string }
const call = (channel: string, sender: { id: number }, request: unknown) =>
  handlers.get(channel)!({ sender }, request) as Promise<Result>

const highlight = {
  pageIndex: 0,
  type: 'highlight',
  color: [1, 1, 0],
  quads: [[40, 212, 90, 212, 40, 198, 90, 198]],
}
const saveRequest = (path: string, extra: object = {}) => ({
  path,
  markups: [highlight],
  drawings: [],
  formValues: [],
  stamps: [],
  ...extra,
})

describe('saving over a certificate-signed PDF', () => {
  it('asks, with Cancel as the default, and Cancel leaves the file untouched', async () => {
    const { path, sender } = open(signed)
    showMessageBox.mockResolvedValue(CANCEL)
    const result = await call(PDF_CHANNELS.save, sender, saveRequest(path))
    expect(result.ok).toBe(false)
    expect(isSignatureKept(result.error!)).toBe(true)
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(showMessageBox.mock.calls[0]![0]).toMatchObject({ defaultId: 1, cancelId: 1 })
    expect(readFileSync(path).equals(Buffer.from(signed))).toBe(true)
  })

  it('saves once accepted, and does not ask about the now broken signature again', async () => {
    const { path, sender } = open(signed)
    showMessageBox.mockResolvedValue(SAVE_ANYWAY)
    expect(await call(PDF_CHANNELS.save, sender, saveRequest(path))).toMatchObject({ ok: true })
    const [signature] = await readPdfSignatures(new Uint8Array(readFileSync(path)))
    expect(signature!.status).toBe('invalid')
    expect(await call(PDF_CHANNELS.save, sender, saveRequest(path, { auto: true }))).toMatchObject({
      ok: true,
    })
    expect(await call(PDF_CHANNELS.save, sender, saveRequest(path))).toMatchObject({ ok: true })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('holds an automatic save back without a prompt', async () => {
    const { path, sender } = open(signed)
    const result = await call(PDF_CHANNELS.save, sender, saveRequest(path, { auto: true }))
    expect(result.ok).toBe(false)
    expect(isSignatureKept(result.error!)).toBe(true)
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(readFileSync(path).equals(Buffer.from(signed))).toBe(true)
  })

  it('asks before a page change that rewrites the file, and Undo of it never asks', async () => {
    const { path, sender } = open(signed)
    const crop = { path, pages: [0], rect: { l: 0.1, t: 0.1, r: 0.9, b: 0.9 } }
    showMessageBox.mockResolvedValue(CANCEL)
    for (const [channel, request] of [
      [PDF_CHANNELS.cropPages, crop],
      [PDF_CHANNELS.setPageSize, { path, width: 200, height: 200 }],
      [PDF_CHANNELS.insertBlankPage, { path, afterPageIndex: 0 }],
    ] as const) {
      const result = await call(channel, sender, request)
      expect(isSignatureKept(result.error ?? '')).toBe(true)
    }
    expect(readFileSync(path).equals(Buffer.from(signed))).toBe(true)

    showMessageBox.mockReset().mockResolvedValue(SAVE_ANYWAY)
    expect(await call(PDF_CHANNELS.cropPages, sender, crop)).toMatchObject({ ok: true })
    const before = new Uint8Array(signed).buffer
    const undone = await call(PDF_CHANNELS.restoreFile, sender, { path, bytes: before })
    expect(undone).toMatchObject({ ok: true })
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect((await readPdfSignatures(new Uint8Array(readFileSync(path))))[0]!.status).not.toBe(
      'invalid',
    )
  })

  it('never asks for an unsigned PDF', async () => {
    const { path, sender } = open(plain)
    expect(await call(PDF_CHANNELS.save, sender, saveRequest(path))).toMatchObject({ ok: true })
    expect(await call(PDF_CHANNELS.save, sender, saveRequest(path, { auto: true }))).toMatchObject({
      ok: true,
    })
    expect(showMessageBox).not.toHaveBeenCalled()
  })
})

describe('signatureRisk', () => {
  it('reads what a rewrite would cost', async () => {
    expect(await signatureRisk(plain)).toBe('none')
    expect(await signatureRisk(signed)).toBe('breaks')
    const rewritten = await (await PDFDocument.load(signed)).save()
    expect(await signatureRisk(rewritten)).toBe('none')
    const locked = Buffer.concat([signed, Buffer.from('\n% /Encrypt 1 0 R')])
    expect(await signatureRisk(locked)).toBe('unknown')
  })

  it('words the prompt in every interface language', () => {
    expect(Object.keys(SIGNATURE_GUARD_STRINGS).sort()).toEqual([...LANGS].sort())
  })
})
