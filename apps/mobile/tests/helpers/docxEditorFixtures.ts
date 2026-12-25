import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeEach, vi } from 'vitest'
import { parseDocx } from '@genoffice/docx-engine'
import type { DocxEditorHandle } from '../../src/renderer/editors/docx/contract'
import { mountDocxEditor } from '../../src/renderer/editors/docx/editor'

export const docxEditorFixtures = 'apps/docs/tests/pagination-corpus/docx/'
const repo = resolve(__dirname, '../../../..')

export function useDocxEditorFixtures() {
  const mounted: Array<{ editor: DocxEditorHandle; element: HTMLElement }> = []

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    if (!globalThis.CSS?.escape) {
      vi.stubGlobal('CSS', {
        escape: (value: string) =>
          value.replace(/[^a-z0-9_-]/gi, (ch) => `\\${ch.codePointAt(0)!.toString(16)} `),
      })
    }
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList
      Range.prototype.getBoundingClientRect = () => new DOMRect()
    }
  })

  afterEach(() => {
    for (const { editor, element } of mounted.splice(0)) {
      editor.destroy()
      element.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  return async function openFixture(source: string | Uint8Array, editable = true) {
    const originalBytes =
      typeof source === 'string' ? new Uint8Array(await readFile(resolve(repo, source))) : source
    const parsed = await parseDocx(originalBytes)
    const element = document.createElement('div')
    document.body.append(element)
    try {
      const editor = await mountDocxEditor({
        container: element,
        parsed,
        originalBytes,
        editable,
        theme: 'light',
        lang: 'en',
      })
      mounted.push({ editor, element })
      return { editor, element, parsed, originalBytes }
    } catch (error) {
      element.remove()
      throw error
    }
  }
}
