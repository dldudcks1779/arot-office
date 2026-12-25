import type { ProjectFolderApi } from '@genoffice/project-store'
import type { AppChoiceSource, SplitPaneBridge } from '@genoffice/ui'
import type { VoiceApi } from '../shared/ipc'

declare global {
  interface Window {
    voiceApi: VoiceApi
    projectFolderApi?: ProjectFolderApi
    aiOfficeSplit?: SplitPaneBridge
    aiOfficeEditorChoice?: AppChoiceSource
  }
}
