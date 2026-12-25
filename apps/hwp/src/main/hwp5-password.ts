import { createCipheriv, createDecipheriv, createHash, getCiphers } from 'node:crypto'
import { unsafe as aes } from '@noble/ciphers/aes.js'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import * as CFB from 'cfb'
import { recordsOf, writeContainer } from './hwp5-file'

const HEADER = '/FileHeader'
const ENCRYPTED = 0x02
const UNSUPPORTED_FLAGS = 0x04 | 0x10
const ENCRYPT_VERSION = 4
const LEGACY_DES_ENCRYPT_VERSION = 0
const LEGACY_DES_FOOTER = 0x38a4ce59
const DOC_INFO_LIMIT = 64 * 1024 * 1024
const NATIVE_CFB1 = getCiphers().includes('aes-128-cfb1')

export type HwpPasswordKind = 'plain' | 'protected' | 'unsupported'

function kindOf(header: Buffer | null): HwpPasswordKind {
  if (!header || header.length < 48) return 'unsupported'
  const flags = header.readUInt32LE(36)
  if ((flags & UNSUPPORTED_FLAGS) !== 0) return 'unsupported'
  if ((flags & ENCRYPTED) === 0) return 'plain'
  const version = header.readUInt32LE(44)
  return version === ENCRYPT_VERSION || version === LEGACY_DES_ENCRYPT_VERSION
    ? 'protected'
    : 'unsupported'
}

function readEnvelope(data: Uint8Array) {
  const file = CFB.read(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
    type: 'buffer',
  })
  const header = CFB.find(file, HEADER)
  if (!header?.content) throw new Error('hwp: missing FileHeader')
  const bytes = Buffer.from(header.content as Uint8Array)
  if (bytes.toString('ascii', 0, 17) !== 'HWP Document File')
    throw new Error('hwp: invalid FileHeader')
  return { file, header, bytes }
}

export function hwp5PasswordKind(data: Uint8Array): HwpPasswordKind {
  try {
    return kindOf(readEnvelope(data).bytes)
  } catch {
    return 'unsupported'
  }
}

// HWP5 EncryptVersion 4 key derivation, as in rhwp-password-crypto at 981ce66b.
function keyOf(password: string): Buffer {
  const bytes = Buffer.from(password, 'utf8')
  const input = Buffer.alloc(bytes.length * 2)
  for (let i = 0; i < bytes.length; i++) {
    const previous = i === 0 ? 0xec : bytes[i - 1]!
    input[2 * i] = ((previous << 1) | (previous >>> 7)) & 0xff
    input[2 * i + 1] = bytes[i]!
  }
  const key = createHash('sha1').update(input).digest().subarray(0, 16)
  input.fill(0)
  bytes.fill(0)
  return key
}

// HWP5 EncryptVersion 0 (legacy DES) key derivation, as in rhwp-password-crypto.
export function legacyDesKeyOf(password: string): Buffer {
  const rolling = Buffer.alloc(7)
  const input = Buffer.alloc(password.length * 2)
  for (let i = 0; i < password.length; i++) {
    const unit = password.charCodeAt(i)
    input[2 * i] = unit & 0xff
    input[2 * i + 1] = unit >>> 8
  }
  for (let i = 0; i < input.length; i++) {
    const slot = i % rolling.length
    const value = rolling[slot]! ^ input[i]!
    rolling[slot] = ((value << 1) | (value >>> 7)) & 0xff
  }
  const key = Buffer.alloc(8)
  for (let bit = 0; bit < 56; bit++) {
    const source = rolling[Math.floor(bit / 8)]!
    const sourceBit = (source >>> (7 - (bit % 8))) & 1
    key[Math.floor(bit / 7)]! |= sourceBit << (7 - (bit % 7))
  }
  input.fill(0)
  rolling.fill(0)
  return key
}

function decryptLegacyDesStream(input: Buffer, key: Buffer): Buffer {
  let payload = input
  if (
    payload.length >= 8 &&
    payload.length - 8 > 0 &&
    (payload.length - 8) % 8 === 0 &&
    payload.readUInt32BE(payload.length - 8) === LEGACY_DES_FOOTER
  ) {
    payload = payload.subarray(0, payload.length - 8)
  }
  if (payload.length === 0 || payload.length % 8 !== 0) {
    throw new Error('hwp: corrupt legacy DES stream')
  }
  // `des-ede` with identical keys reduces to single DES; Node and Electron both expose it.
  const cipherKey = Buffer.concat([key, key])
  try {
    const decipher = createDecipheriv('des-ede', cipherKey, null)
    decipher.setAutoPadding(false)
    return Buffer.concat([decipher.update(payload), decipher.final()])
  } finally {
    cipherKey.fill(0)
  }
}

// Electron's BoringSSL exposes AES block operations but no CFB1 cipher.
export function transformHwp5Feedback(
  input: Uint8Array,
  key: Uint32Array,
  encrypt: boolean,
): Buffer {
  const register = new Uint8Array(16)
  const block = new Uint8Array(16)
  const output = Buffer.allocUnsafe(input.length)
  for (let index = 0; index < input.length; index++) {
    const byte = input[index]!
    let value = 0
    for (let bit = 7; bit >= 0; bit--) {
      block.set(register)
      aes.encryptBlock(key, block)
      const incoming = (byte >>> bit) & 1
      const transformed = incoming ^ (block[0]! >>> 7)
      value |= transformed << bit
      for (let j = 0; j < 15; j++) register[j] = (register[j]! << 1) | (register[j + 1]! >>> 7)
      register[15] = (register[15]! << 1) | (encrypt ? transformed : incoming)
    }
    output[index] = value
  }
  return output
}

function isPasswordStream(path: string): boolean {
  return /^\/?(?:DocInfo$|BodyText\/Section\d+$|ViewText\/Section\d+$|BinData\/|Scripts\/)/i.test(
    path,
  )
}

function binDataCompression(data: Buffer, compressed: boolean): Map<number, boolean> {
  let records: Buffer
  try {
    records = compressed ? inflateRawSync(data, { maxOutputLength: DOC_INFO_LIMIT }) : data
  } catch {
    throw new Error('hwp: wrong password or corrupt DocInfo')
  }
  const parsed = recordsOf(records)
  if (!parsed || parsed[0]?.tag !== 16) throw new Error('hwp: wrong password or corrupt DocInfo')
  const compression = new Map<number, boolean>()
  for (const record of parsed) {
    if (record.tag !== 18 || record.end - record.body < 4) continue
    const attr = records.readUInt16LE(record.body)
    if ((attr & 0xf) === 0) continue
    const kind = (attr >> 4) & 3
    compression.set(records.readUInt16LE(record.body + 2), kind === 1 || (kind !== 2 && compressed))
  }
  return compression
}

/** Wrap or unwrap existing container streams without serializing a document model. */
export function transformHwp5Password(
  data: Uint8Array,
  password: string,
  encrypt: boolean,
): Buffer {
  const { file, header, bytes } = readEnvelope(data)
  if (kindOf(bytes) !== (encrypt ? 'plain' : 'protected')) {
    throw new Error('hwp: unsupported password envelope')
  }
  const flags = bytes.readUInt32LE(36)
  const encryptVersion = bytes.readUInt32LE(44)
  const legacy = !encrypt && encryptVersion === LEGACY_DES_ENCRYPT_VERSION
  const key = legacy ? legacyDesKeyOf(password) : keyOf(password)
  const schedule = !legacy && !NATIVE_CFB1 ? aes.expandKeyLE(key) : null
  const root = file.FullPaths[0]!
  const transformStream = legacy
    ? (input: Buffer) => decryptLegacyDesStream(input, key)
    : (input: Buffer) => {
        if (schedule !== null) return transformHwp5Feedback(input, schedule, encrypt)
        const create = encrypt ? createCipheriv : createDecipheriv
        const transform = create('aes-128-cfb1', key, Buffer.alloc(16))
        return Buffer.concat([transform.update(input), transform.final()])
      }
  try {
    const docInfo = CFB.find(file, '/DocInfo')?.content
    if (!docInfo) throw new Error('hwp: missing DocInfo')
    const compressed = (flags & 1) !== 0
    const info = Buffer.from(docInfo as Uint8Array)
    const binCompression = binDataCompression(encrypt ? info : transformStream(info), compressed)
    for (let i = 0; i < file.FullPaths.length; i++) {
      const path = file.FullPaths[i]!.slice(root.length)
      const entry = file.FileIndex[i]
      if (entry?.type !== 2 || !isPasswordStream(path)) continue
      const input = Buffer.from((entry.content ?? []) as Uint8Array)
      const id = /^BinData\/BIN([\da-f]{4})\./i.exec(path)?.[1]
      const plainCompression =
        id === undefined ? compressed : (binCompression.get(parseInt(id, 16)) ?? compressed)
      let bytes = encrypt ? input : transformStream(input)
      // With EncryptVersion 4 Hancom uses the global compression flag for BinData.
      // Legacy DES follows the BinData compression attribute, so its plain form already matches.
      if (!legacy && plainCompression !== compressed) {
        bytes = (encrypt ? compressed : plainCompression)
          ? deflateRawSync(bytes)
          : inflateRawSync(bytes, { maxOutputLength: 512 * 1024 * 1024 })
      }
      const output = encrypt ? transformStream(bytes) : bytes
      entry.content = output
      entry.size = output.length
    }
  } finally {
    key.fill(0)
    schedule?.fill(0)
  }
  bytes.writeUInt32LE(encrypt ? flags | ENCRYPTED : flags & ~ENCRYPTED, 36)
  if (encrypt) bytes.writeUInt32LE(ENCRYPT_VERSION, 44)
  header.content = bytes
  header.size = bytes.length
  const output = writeContainer(file)
  if (hwp5PasswordKind(output) !== (encrypt ? 'protected' : 'plain')) {
    throw new Error('hwp: could not rewrite password envelope')
  }
  return output
}
