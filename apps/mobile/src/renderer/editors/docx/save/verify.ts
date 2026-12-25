import { parseDocx } from '@genoffice/docx-engine'
import JSZip from 'jszip'
import {
  blocksToPmDoc,
  pmDocOptions,
  type PmNode,
} from '../../../../../../docs/src/renderer/editor/convert'
import type { DocxSaveInput } from '../contract'
import { checkZip, parseXml } from './editability'
import { editorDocument } from './pc-save'

type BodyPart = string | BodyPart[]

/** Compare editable text and table shape while leaving opaque desktop nodes opaque. */
function bodyOf(node: PmNode): BodyPart[] {
  if (node.type === 'docHeading') {
    return [node.type, String(node.attrs?.level ?? 1), paragraphText(node)]
  }
  if (node.type === 'docListItem') {
    return [
      node.type,
      String(node.attrs?.numId ?? ''),
      String(node.attrs?.ilvl ?? 0),
      paragraphText(node),
    ]
  }
  if (node.type === 'docParagraph' || node.type === 'paragraph') {
    return ['paragraph', paragraphText(node)]
  }
  if (node.type === 'docProtected') {
    return ['protected', String(node.attrs?.blockType ?? '')]
  }
  return [node.type, ...(node.content ?? []).map(bodyOf)]
}

function paragraphText(node: PmNode): string {
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  return (node.content ?? []).map(paragraphText).join('')
}

export async function verifyDocx(saved: Uint8Array, input: DocxSaveInput): Promise<void> {
  await checkZip(saved)
  const zip = await JSZip.loadAsync(saved, { checkCRC32: true })
  for (const part of Object.values(zip.files)) {
    if (!part.dir && /\.(xml|rels)$/i.test(part.name)) parseXml(await part.async('string'))
  }
  const parsed = await parseDocx(saved, { expandAltChunks: false })
  const reopened = blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed))
  if (JSON.stringify(bodyOf(reopened)) !== JSON.stringify(bodyOf(editorDocument(input)))) {
    throw new Error('Saved Word body does not match the editor document')
  }
}
