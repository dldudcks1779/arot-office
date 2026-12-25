/// <reference types="vite/client" />

import type { ProjectFolderApi } from '@genoffice/project-store'
import type { AppChoiceSource, SplitPaneBridge } from '@genoffice/ui'
import type { ImageApi } from '../shared/ipc'

declare global {
  interface Window {
    imageApi: ImageApi
    projectFolderApi?: ProjectFolderApi
    aiOfficeSplit?: SplitPaneBridge
    aiOfficeEditorChoice?: AppChoiceSource
  }
}
