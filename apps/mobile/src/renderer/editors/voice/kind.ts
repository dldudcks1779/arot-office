import type { EditorKind } from '../editorKind'

/** Voice notes (`.voicenote`): recorded, written down and read on the phone. */
export const voiceEditorKind: EditorKind = {
  id: 'voice',
  formats: ['voicenote'],
  openExtensions: ['voicenote'],
  createFormats: ['voicenote'],
  labelKey: 'voiceKindLabel',
  editable: true,
  hasAi: true,
  aiEditing: 'text',
  recoveryFormat: () => 'voicenote',
  async open(request) {
    const { openVoiceNote } = await import('./openVoice')
    return openVoiceNote(request)
  },
}
