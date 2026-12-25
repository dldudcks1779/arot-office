/**
 * Markdown as a Word document, made by the Markdown editor's own parser and Word
 * export. The app turns the same bytes into an HWP document. It is a large part of
 * that editor, so it is only loaded when a document is made.
 */
const NO_SLASH_MENU = {
  slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
  slashItems: () => [],
}

export async function markdownToWord(markdown: string): Promise<Uint8Array> {
  const [{ Editor }, { buildExtensions }, { parseMarkdownToNodes }, { exportDocxBytes }] =
    await Promise.all([
      import('@tiptap/core'),
      import('../../../../markdown/src/renderer/editor/extensions'),
      import('../../../../markdown/src/renderer/editor/ops'),
      import('../../../../markdown/src/renderer/export/docxExport'),
    ])
  const editor = new Editor({ extensions: buildExtensions(NO_SLASH_MENU as never), content: '' })
  try {
    const content = parseMarkdownToNodes(editor, markdown).map((node) => node.toJSON())
    editor.commands.setContent({ type: 'doc', content })
    // A note has no pictures, and an AI cannot put any into what it writes here.
    return await exportDocxBytes(editor.getJSON(), () => Promise.resolve(null))
  } finally {
    editor.destroy()
  }
}
