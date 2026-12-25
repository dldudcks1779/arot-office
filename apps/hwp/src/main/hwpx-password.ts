import { createCipheriv, createDecipheriv, createHash, pbkdf2, randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { assertZipInflatesWithinLimits, readZipPart } from '@genoffice/zip-gate'
import type { HwpPasswordKind } from './hwp5-password'

const MANIFEST = 'META-INF/manifest.xml'
const NS = 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0'
const AES = 'http://www.w3.org/2001/04/xmlenc#aes256-cbc'
const SHA256 = 'http://www.w3.org/2000/09/xmldsig#sha256'
const deriveKey = promisify(pbkdf2)
const MAX_MANIFEST = 4 * 1024 * 1024
const MAX_TOTAL_PLAIN = 512 * 1024 * 1024
const MAX_PACKAGE_ITERATIONS = 20_000_000
const ITERATIONS = 1024

const attr = (node: Element, name: string) =>
  node.getAttributeNS(NS, name) || node.getAttribute(name) || ''
const child = (node: Element, name: string) =>
  Array.from(node.getElementsByTagNameNS(NS, name)).find(
    (candidate) => candidate.parentNode === node,
  )

async function manifestOf(data: Uint8Array): Promise<Document | null> {
  const part = await readZipPart(data, MANIFEST, MAX_MANIFEST)
  if (!part) return null
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(part)
  if (/<!DOCTYPE/i.test(xml)) throw new Error('hwpx: invalid manifest')
  const badXml = () => {
    throw new Error('hwpx: invalid manifest')
  }
  const doc = new DOMParser({
    errorHandler: { warning: badXml, error: badXml, fatalError: badXml },
  }).parseFromString(xml, 'application/xml')
  if (doc.documentElement?.namespaceURI !== NS || doc.documentElement.localName !== 'manifest') {
    throw new Error('hwpx: invalid manifest')
  }
  return doc
}

export async function hwpxPasswordKind(data: Uint8Array): Promise<HwpPasswordKind> {
  try {
    const manifest = await manifestOf(data)
    if (!manifest) return 'unsupported'
    if (manifest.getElementsByTagNameNS(NS, 'encryption-data').length === 0) return 'plain'
    for (const entry of Array.from(manifest.getElementsByTagNameNS(NS, 'file-entry')))
      metadataOf(entry)
    return 'protected'
  } catch {
    return 'unsupported'
  }
}

function element(doc: Document, name: string, attributes: Record<string, string> = {}): Element {
  const value = doc.createElementNS(NS, 'odf:' + name)
  for (const [key, text] of Object.entries(attributes)) value.setAttribute(key, text)
  return value
}

function isDocumentPart(path: string): boolean {
  return (
    /^(?:BinData|Chart|Preview)\//.test(path) ||
    path === 'settings.xml' ||
    (path.startsWith('Contents/') && path.endsWith('.xml'))
  )
}

const checksum = (data: Buffer) => createHash('sha256').update(data.subarray(0, 1024)).digest()
const base64 = (data: Buffer) => data.toString('base64')

async function lockEntry(
  doc: Document,
  entry: Element,
  data: Buffer,
  startKey: Buffer,
): Promise<Buffer> {
  const iv = randomBytes(16)
  const salt = randomBytes(16)
  const key = await deriveKey(startKey, salt, ITERATIONS, 32, 'sha1')
  const cipher = createCipheriv('aes-256-cbc', key, iv).setAutoPadding(false)
  key.fill(0)
  const compressed = deflateRawSync(data)
  const padded = Buffer.alloc(Math.ceil(compressed.length / 16) * 16)
  compressed.copy(padded)
  const encrypted = element(doc, 'encryption-data', {
    'checksum-type': NS + '#sha256-1k',
    checksum: base64(checksum(data)),
  })
  encrypted.appendChild(
    element(doc, 'algorithm', {
      'algorithm-name': AES,
      'initialisation-vector': base64(iv),
    }),
  )
  encrypted.appendChild(
    element(doc, 'key-derivation', {
      'key-derivation-name': NS + '#pbkdf2',
      'key-size': '32',
      'iteration-count': String(ITERATIONS),
      salt: base64(salt),
    }),
  )
  encrypted.appendChild(
    element(doc, 'start-key-generation', {
      'start-key-generation-name': SHA256,
      'key-size': '32',
    }),
  )
  entry.appendChild(encrypted)
  if (!attr(entry, 'size')) entry.setAttribute('size', String(data.length))
  return Buffer.concat([cipher.update(padded), cipher.final()])
}

function metadataOf(entry: Element) {
  const encryption = child(entry, 'encryption-data')
  if (!encryption) return null
  const algorithm = child(encryption, 'algorithm')
  const derivation = child(encryption, 'key-derivation')
  const startKey = child(encryption, 'start-key-generation')
  if (!algorithm || !derivation || !startKey)
    throw new Error('hwpx: unsupported encryption metadata')
  const iterations = Number(attr(derivation, 'iteration-count'))
  const iv = Buffer.from(attr(algorithm, 'initialisation-vector'), 'base64')
  const salt = Buffer.from(attr(derivation, 'salt'), 'base64')
  const digest = Buffer.from(attr(encryption, 'checksum'), 'base64')
  if (
    attr(algorithm, 'algorithm-name') !== AES ||
    attr(startKey, 'start-key-generation-name') !== SHA256 ||
    Number(attr(derivation, 'key-size')) !== 32 ||
    !attr(encryption, 'checksum-type').endsWith('#sha256-1k') ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    iterations > 1_000_000 ||
    iv.length !== 16 ||
    salt.length === 0 ||
    salt.length > 1024 ||
    digest.length !== 32
  )
    throw new Error('hwpx: unsupported encryption metadata')
  return { encryption, iterations, salt, iv, digest }
}

async function unlockEntry(
  meta: NonNullable<ReturnType<typeof metadataOf>>,
  ciphertext: Buffer,
  startKey: Buffer,
  maxOutputLength: number,
): Promise<Buffer> {
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0 || maxOutputLength < 1) {
    throw new Error('hwpx: invalid encrypted part')
  }
  for (const hash of ['sha1', 'sha256']) {
    const key = await deriveKey(startKey, meta.salt, meta.iterations, 32, hash)
    const decipher = createDecipheriv('aes-256-cbc', key, meta.iv).setAutoPadding(false)
    key.fill(0)
    try {
      const raw = Buffer.concat([decipher.update(ciphertext), decipher.final()])
      const plain = inflateRawSync(raw, { maxOutputLength })
      if (checksum(plain).equals(meta.digest)) return plain
    } catch {
      // The manifest does not specify the PBKDF2 PRF. Try the other supported PRF.
    }
  }
  throw new Error('hwpx: wrong password or corrupt encrypted part')
}

/** Preserve package entries while changing the ODF password envelope. */
export async function transformHwpxPassword(
  data: Uint8Array,
  password: string,
  encrypt: boolean,
): Promise<Buffer> {
  const doc = await manifestOf(data)
  if (!doc) throw new Error('hwpx: missing manifest')
  await assertZipInflatesWithinLimits(data, undefined, { allowHwpxBinDataTrailer: true })
  const zip = await JSZip.loadAsync(data)
  const entries = new Map<string, Element>()
  for (const entry of Array.from(doc.getElementsByTagNameNS(NS, 'file-entry'))) {
    const path = attr(entry, 'full-path')
    if (!path || entries.has(path)) throw new Error('hwpx: invalid manifest entry')
    entries.set(path, entry)
  }
  const startKey = createHash('sha256').update(password, 'utf8').digest()
  let count = 0
  try {
    if (encrypt) {
      if (doc.getElementsByTagNameNS(NS, 'encryption-data').length) {
        throw new Error('hwpx: package is already encrypted')
      }
      for (const part of Object.values(zip.files)) {
        if (part.dir || !isDocumentPart(part.name)) continue
        let entry = entries.get(part.name)
        if (!entry) {
          entry = element(doc, 'file-entry', {
            'full-path': part.name,
            'media-type': part.name.endsWith('.xml')
              ? 'application/xml'
              : 'application/octet-stream',
          })
          doc.documentElement.appendChild(entry)
        }
        const locked = await lockEntry(doc, entry, await part.async('nodebuffer'), startKey)
        zip.file(part.name, locked, { compression: 'STORE', createFolders: false, date: part.date })
        count++
      }
    } else {
      let remaining = MAX_TOTAL_PLAIN
      let iterationTotal = 0
      for (const [path, entry] of entries) {
        const meta = metadataOf(entry)
        if (!meta) continue
        const part = zip.file(path)
        iterationTotal += meta.iterations
        if (!part || iterationTotal > MAX_PACKAGE_ITERATIONS)
          throw new Error('hwpx: unsupported encrypted part')
        const plain = await unlockEntry(meta, await part.async('nodebuffer'), startKey, remaining)
        remaining -= plain.length
        zip.file(path, plain, { createFolders: false, date: part.date })
        entry.removeChild(meta.encryption)
        count++
      }
    }
  } finally {
    startKey.fill(0)
  }
  if (count === 0) throw new Error('hwpx: no document parts to protect')
  zip.file(MANIFEST, new XMLSerializer().serializeToString(doc), { createFolders: false })
  const mimeType = zip.file('mimetype')
  if (mimeType) {
    zip.file('mimetype', await mimeType.async('nodebuffer'), {
      compression: 'STORE',
      createFolders: false,
    })
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
