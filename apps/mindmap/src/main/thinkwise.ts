import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { openOle2Container } from '@genoffice/compound-file'
import {
  createXmindDocumentFromSheets,
  MAX_TOPIC_DEPTH,
  newSheet,
  newTopic,
  structureClassForLayout,
  type XmindTopic,
} from '@genoffice/xmind-engine'

export const MAX_THINKWISE_BYTES = 32 * 1024 * 1024
const MAX_OBJECTS = 10_000
const ZIP_SUFFIX = Buffer.from('0407MINDMAPPER ZIPFILE')
const CONTENTS_HEADER = Buffer.from([0x48, 0xaf, 0x0a, 0, 7, 0, 4, 0])
const FIRST_OBJECT = 317
const BRANCH_BODY_BYTES = 196
const G_NODE = Buffer.from('\xff\xff\x00\x00\x05\x00GNode', 'latin1')
const G_TEXT = Buffer.from('\xff\xff\x00\x00\x05\x00GText', 'latin1')
const G_BRANCH = Buffer.from('\xff\xff\x00\x00\x07\x00GBranch', 'latin1')
const decodeKorean = new TextDecoder('euc-kr', { fatal: true })
const decompress = promisify(gunzip)

interface Branch {
  parent: number
  child: number
  side: 'left' | 'right'
}

interface DrawingObject {
  offset: number
  body: number
  branch?: Branch
}

function malformed(): never {
  throw new Error('Invalid ThinkWise 0407 map')
}

function classAt(bytes: Buffer, offset: number, signature: Buffer): boolean {
  return offset >= 0 && bytes.subarray(offset, offset + signature.length).equals(signature)
}

/**
 * The drawing has an MFC object count followed by a central GNode and flat lists
 * of GNode and GBranch objects. The first appearance of a class spells out its
 * name; subsequent instances use a class reference. A GBranch has a fixed-size
 * two-point body and holds the saved parent and child handles.
 */
function drawingObjects(bytes: Buffer): DrawingObject[] {
  if (!classAt(bytes, 0, CONTENTS_HEADER) || !classAt(bytes, FIRST_OBJECT, G_NODE)) {
    return malformed()
  }
  const count = bytes.readUInt16LE(FIRST_OBJECT - 2)
  if (count === 0 || count > MAX_OBJECTS) return malformed()
  const objects: DrawingObject[] = [{ offset: FIRST_OBJECT, body: FIRST_OBJECT + G_NODE.length }]
  const firstBranch = bytes.indexOf(G_BRANCH, objects[0].body)

  for (let offset = objects[0].body; offset + 26 < bytes.length; offset++) {
    const tag = bytes.readUInt16LE(offset)
    if (tag < 0x8001) continue
    const body = offset === firstBranch ? offset + G_BRANCH.length : offset + 2
    if (body + BRANCH_BODY_BYTES > bytes.length) break
    if (
      offset >= firstBranch &&
      firstBranch >= 0 &&
      bytes.readUInt32LE(body + 16) === 7 &&
      bytes.readUInt16LE(body + 24) === 0x0103 &&
      bytes.readUInt16LE(body + 107) === 2 &&
      (offset === firstBranch || tag < 0xffff)
    ) {
      const parent = bytes.readUInt32LE(body + 171)
      const child = bytes.readUInt32LE(body + 175)
      const fromX = bytes.readDoubleLE(body + 109)
      const toX = bytes.readDoubleLE(body + 125)
      if (!parent || !child || !Number.isFinite(fromX) || !Number.isFinite(toX)) {
        return malformed()
      }
      objects.push({
        offset,
        body,
        branch: { parent, child, side: toX < fromX ? 'left' : 'right' },
      })
      offset = body + BRANCH_BODY_BYTES - 1
    } else if (tag === 0x8001 && bytes.readUInt32LE(body + 16) <= 0xff && bytes[body + 24] === 3) {
      objects.push({ offset, body })
      offset = body + 25
    }
    if (objects.length > count) return malformed()
  }
  if (objects.length !== count) return malformed()
  return objects
}

/** The title is a sequence of length-prefixed ANSI strings inside GText. */
function readTitle(bytes: Buffer, object: DrawingObject, end: number): [string, number] {
  for (let offset = object.body + 107; offset + 128 <= end; offset++) {
    const named = classAt(bytes, offset, G_TEXT)
    if (!named && bytes.readUInt16LE(offset) !== 0x8005) continue
    const body = offset + (named ? G_TEXT.length : 2)
    if (body + 125 >= end) break
    if (bytes.readUInt32LE(body + 16) !== 7 || bytes[body + 24] !== 3) continue
    const count = bytes.readUInt16LE(body + 123)
    if (count > 512) return malformed()
    const lines: string[] = []
    let pos = body + 125
    for (let index = 0; index < count; index++) {
      if (pos >= end) return malformed()
      let length = bytes[pos++]
      if (length === 0xff) {
        if (pos + 2 > end) return malformed()
        length = bytes.readUInt16LE(pos)
        pos += 2
      }
      if (length >= 0xfffe || pos + length > end) return malformed()
      lines.push(decodeKorean.decode(bytes.subarray(pos, pos + length)))
      pos += length
    }
    const title = lines
      .join('\n')
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, (char) =>
        char === '\n' || char === '\t' ? char : '',
      )
    return [title, pos]
  }
  return malformed()
}

function handleIn(bytes: Buffer, start: number, end: number, handles: Set<number>): number {
  let found = 0
  for (let offset = start; offset + 4 <= end; offset++) {
    const handle = bytes.readUInt32LE(offset)
    if (!handles.has(handle)) continue
    if (found && found !== handle) return malformed()
    found = handle
  }
  return found
}

function attach(parent: XmindTopic, child: XmindTopic): void {
  const children = (parent.children ??= {})
  const attached = (children.attached ??= [])
  attached.push(child)
}

export async function importThinkWise(bytes: Uint8Array, title: string): Promise<Uint8Array> {
  if (bytes.length > MAX_THINKWISE_BYTES) return malformed()
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (!classAt(file, file.length - ZIP_SUFFIX.length, ZIP_SUFFIX)) return malformed()
  // The vendor suffix follows the complete gzip member. Keep its CRC and size checks.
  const ole = await decompress(file.subarray(0, -ZIP_SUFFIX.length), {
    maxOutputLength: MAX_THINKWISE_BYTES,
  })
  const opened = openOle2Container(ole, {
    maxBytes: MAX_THINKWISE_BYTES,
    maxStreamBytes: MAX_THINKWISE_BYTES,
  })
  const contents = opened.ok ? opened.container.stream('Contents') : undefined
  if (!contents) return malformed()
  const drawing = Buffer.from(contents.buffer, contents.byteOffset, contents.byteLength)
  const objects = drawingObjects(drawing)
  const branches = new Map<number, Branch>()
  const handles = new Set<number>()
  for (const { branch } of objects) {
    if (!branch) continue
    if (branches.has(branch.child)) return malformed()
    branches.set(branch.child, branch)
    handles.add(branch.parent)
    handles.add(branch.child)
  }
  const rootEnd = objects[1]?.offset ?? drawing.length
  const [rootTitle, rootTitleEnd] = readTitle(drawing, objects[0], rootEnd)
  const sheet = newSheet({ title, rootTitle: rootTitle || title })
  const root = sheet.rootTopic
  const nodes = new Map<number, XmindTopic>()
  const rootHandle = handleIn(drawing, rootTitleEnd, rootEnd, handles)
  if (rootHandle) nodes.set(rootHandle, root)
  else if (branches.size) return malformed()

  const detached: XmindTopic[] = []
  for (let index = 1; index < objects.length; index++) {
    const object = objects[index]
    if (object.branch) continue
    const end = objects[index + 1]?.offset ?? drawing.length
    const [text, pos] = readTitle(drawing, object, end)
    const handle = handleIn(drawing, pos, end, handles)
    if (handle) {
      if (nodes.has(handle)) return malformed()
      nodes.set(handle, newTopic(text))
    } else if (text) {
      detached.push(newTopic(text))
    }
  }

  const main: { topic: XmindTopic; side: Branch['side'] }[] = []
  for (const [handle, topic] of nodes) {
    const branch = branches.get(handle)
    if (topic === root) {
      if (branch) return malformed()
      continue
    }
    const parent = branch && nodes.get(branch.parent)
    if (!branch || !parent) return malformed()
    if (parent === root) main.push({ topic, side: branch.side })
    else attach(parent, topic)
  }
  if (branches.size > 0 && branches.size !== nodes.size - 1) return malformed()

  const right = main.filter(({ side }) => side === 'right')
  const left = main.filter(({ side }) => side === 'left')
  if (right.length === 0 || left.length === 0) {
    root.structureClass = structureClassForLayout(left.length > 0 ? 'left' : 'right')
  }
  for (const { topic } of [...right, ...left]) attach(root, topic)
  const visited = new Set<XmindTopic>()
  const pending: [XmindTopic, number][] = [[root, 0]]
  while (pending.length > 0) {
    const [topic, depth] = pending.pop()!
    if (depth > MAX_TOPIC_DEPTH || visited.has(topic)) return malformed()
    visited.add(topic)
    for (const child of topic.children?.attached ?? []) pending.push([child, depth + 1])
  }
  if (branches.size > 0 && visited.size !== nodes.size) return malformed()
  if (detached.length) (root.children ??= {}).detached = detached
  return (await createXmindDocumentFromSheets([sheet])).save()
}
