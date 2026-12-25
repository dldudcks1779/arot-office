/** No credentials, download locations, installer paths or arbitrary error details cross back to the UI. */
export interface ArotUpdateState {
  currentVersion: string
  configured: boolean
  mounted: boolean
  phase:
    'disconnected' | 'idle' | 'checking' | 'current' | 'downloading' | 'staging' | 'ready' | 'error'
  availableVersion?: string
  percent?: number
  error?: string
}

export interface ArotUpdateApi {
  get(): Promise<ArotUpdateState>
  onChange(cb: (state: ArotUpdateState) => void): () => void
  openTokenPage(): Promise<void>
  configure(token: string): Promise<void>
  disconnect(): Promise<void>
  check(): Promise<void>
  restart(): Promise<void>
}

export const AROT_UPDATE = {
  get: 'arot-update:get',
  changed: 'arot-update:changed',
  openTokenPage: 'arot-update:open-token-page',
  configure: 'arot-update:configure',
  disconnect: 'arot-update:disconnect',
  check: 'arot-update:check',
  restart: 'arot-update:restart',
} as const
