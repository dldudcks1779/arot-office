import type { EditorKind } from '../editorKind'
import { voiceEditorKind } from './kind'
import { hasVoiceNotes } from './released'

/** None until voice notes are released (`apps/mobile/voice-release.json`). */
export const voiceEditorKinds: readonly EditorKind[] = hasVoiceNotes ? [voiceEditorKind] : []
