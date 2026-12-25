import type {} from '../../../../../../docs/src/renderer/env'
import type { Block, NewImage } from '@genoffice/docx-engine'
import type { PmNode } from '../../../../../../docs/src/renderer/editor/convert'
import {
  pendingNumberingDirty,
  type PendingNumbering,
} from '../../../../../../docs/src/renderer/doc-state'
import {
  buildDocBytes,
  type FileActionContext,
} from '../../../../../../docs/src/renderer/file-actions'
import { pruneUnreferencedNumbering } from '../../../../../../docs/src/renderer/numbering-actions'
import type { DocxParsed, DocxSaveInput } from '../contract'

export interface MobileDocxSaveInput extends DocxSaveInput {
  readonly doc: PmNode | { toJSON(): PmNode }
  readonly parsed: DocxParsed
  /** PC anchors are carried by attrs.docxIndex on the editor nodes. */
  readonly docxIndex?: ReadonlyMap<number | null, Block>
  /** The PC serializer reads the corresponding genImage and data URL on the editor nodes. */
  readonly media?: readonly NewImage[]
  readonly numbering?: PendingNumbering
  /** Editor snapshot time. Core properties use the PC serializer's save clock. */
  readonly editedAt?: string
}

export function editorDocument(input: DocxSaveInput): PmNode {
  const value = (input as Partial<MobileDocxSaveInput>).doc
  const doc = value && typeof value === 'object' && 'toJSON' in value ? value.toJSON() : value
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) {
    throw new Error('Missing the Word editor document')
  }
  return doc
}

/** The PC serializer only needs the live editor for getJSON in this path. */
export async function serializeDocx(
  parsed: DocxParsed,
  doc: PmNode,
  numbering?: PendingNumbering,
): Promise<Uint8Array> {
  const pending =
    numbering && pendingNumberingDirty(numbering)
      ? pruneUnreferencedNumbering(numbering, doc)
      : undefined
  const context = {
    doc: { parsed, format: 'docx' },
    editor: { getJSON: () => doc },
    sections: [],
    sectionsDirty: [],
    pgNumDirtySections: [],
    sectionHfEdits: {},
    hfLinks: {},
    inkAnnotations: [],
    styleUpserts: {},
    pendingNumbering: pending,
    numberingDirty: pending && pendingNumberingDirty(pending),
  } as unknown as FileActionContext
  const bytes = await buildDocBytes(context)
  if (!bytes) throw new Error('The Word editor could not serialize the document')
  return bytes
}
