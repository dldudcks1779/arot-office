import type { EditorKind } from '../editorKind'

/**
 * Mobile v2 track V1 editor kind for `.xmind` mind maps.
 * Keeps the heavy drawing library (`mind-elixir`) and engine behind a dynamic import in `open()`.
 */
export const mindmapEditorKind: EditorKind = {
  id: 'mindmap',
  formats: ['xmind'],
  openExtensions: ['xmind'],
  createFormats: ['xmind'],
  labelKey: 'mindmapKindLabel',
  editable: true,
  hasAi: true,
  aiEditing: 'readOnly',
  recoveryFormat: () => 'xmind',
  async open(request) {
    const { openMindmapDocument } = await import('./openMindmap')
    return openMindmapDocument(request)
  },
}
