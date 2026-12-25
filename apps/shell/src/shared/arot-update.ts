/** No credentials, download locations, installer paths or arbitrary error details cross back to the UI. */
export interface ArotUpdateState {
  currentVersion: string
  enabled: boolean
  mounted: boolean
  phase:
    'disabled' | 'idle' | 'checking' | 'current' | 'downloading' | 'staging' | 'ready' | 'error'
  availableVersion?: string
  percent?: number
  error?: string
}

export interface ArotUpdateApi {
  get(): Promise<ArotUpdateState>
  onChange(cb: (state: ArotUpdateState) => void): () => void
  setEnabled(enabled: boolean): Promise<void>
  check(): Promise<void>
  restart(): Promise<void>
}

export const AROT_UPDATE = {
  get: 'arot-update:get',
  changed: 'arot-update:changed',
  setEnabled: 'arot-update:set-enabled',
  check: 'arot-update:check',
  restart: 'arot-update:restart',
} as const
