import { gzipSync } from 'node:zlib'
import * as CFB from 'cfb'

interface TestNode {
  handle: number
  title: (string | Buffer)[]
}

export interface TestBranch {
  child: number
  parent: number
  side?: 'left' | 'right'
}

const classDefinition = (name: string): Buffer =>
  Buffer.concat([Buffer.from([0xff, 0xff, 0, 0, name.length, 0]), Buffer.from(name)])

function drawingNode({ handle, title }: TestNode, first: boolean): Buffer {
  const node = Buffer.alloc(109)
  node[24] = 3
  const text = Buffer.alloc(125)
  text[16] = 7
  text[24] = 3
  text.writeUInt16LE(title.length, 123)
  const strings = title.map((line) => {
    const bytes = Buffer.from(line)
    return Buffer.concat([Buffer.from([bytes.length]), bytes])
  })
  const handleField = Buffer.alloc(8)
  handleField.writeUInt32LE(handle, 2)
  return Buffer.concat([
    first ? classDefinition('GNode') : Buffer.from([1, 0x80]),
    node,
    first ? classDefinition('GText') : Buffer.from([5, 0x80]),
    text,
    ...strings,
    handleField,
  ])
}

function drawingBranch({ parent, child, side }: TestBranch, first: boolean): Buffer {
  const body = Buffer.alloc(196)
  body[16] = 7
  body.writeUInt16LE(0x0103, 24)
  body.writeUInt16LE(2, 107)
  body.writeDoubleLE(side === 'left' ? -100 : 100, 125)
  body.writeUInt32LE(parent, 171)
  body.writeUInt32LE(child, 175)
  return Buffer.concat([first ? classDefinition('GBranch') : Buffer.from([9, 0x80]), body])
}

export function thinkWiseFixture(
  links: readonly TestBranch[] = [
    { parent: 0x11001100, child: 0x33003300 },
    { parent: 0x11001100, child: 0x22002200 },
    { parent: 0x22002200, child: 0x44004400 },
  ],
): Buffer {
  const nodes: TestNode[] = [
    { handle: 0x11001100, title: [Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]), 'Plan'] },
    { handle: 0x22002200, title: ['Same title'] },
    { handle: 0x33003300, title: ['Same title'] },
    { handle: 0x44004400, title: ['Child'] },
  ]
  const header = Buffer.alloc(317)
  Buffer.from([0x48, 0xaf, 0x0a, 0, 7, 0, 4, 0]).copy(header)
  header.writeUInt16LE(nodes.length + links.length, 315)
  const ole = CFB.utils.cfb_new()
  CFB.utils.cfb_add(
    ole,
    'Contents',
    Buffer.concat([
      header,
      ...nodes.map((node, index) => drawingNode(node, index === 0)),
      ...links.map((link, index) => drawingBranch(link, index === 0)),
    ]),
  )
  const compound = CFB.write(ole, { type: 'buffer', fileType: 'cfb' }) as Uint8Array
  const gzip = gzipSync(compound)
  return Buffer.concat([gzip, Buffer.from('0407MINDMAPPER ZIPFILE')])
}
