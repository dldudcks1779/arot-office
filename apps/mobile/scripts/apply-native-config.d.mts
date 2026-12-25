export function applyAndroidConfig(genRoot?: string): {
  applied: boolean
  manifestPath?: string
  reason?: string
  v2Test?: boolean
}

export function applyApplicationAttributes(manifest: string): string

export function isV2TestAppEnabled(env?: Record<string, string | undefined>): boolean

/** Whether the iPhone app may ask for the microphone and record in the background. */
export function hasIosVoice(env?: Record<string, string | undefined>): boolean

export function applyIosConfig(genRoot?: string): {
  applied: boolean
  plistPath?: string
  voice?: boolean
  entitlementsOut?: string
  pbxprojPatched?: boolean
  localizedStringsOut?: string
  localizedNamePbxprojPatched?: boolean
  knownRegions?: boolean
  reason?: string
}

/** Puts the photo picker hook at the end of the generated MainActivity class (idempotent). */
export function applyMainActivityHook(androidAppMain: string): void
