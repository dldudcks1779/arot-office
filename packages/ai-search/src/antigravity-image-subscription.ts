/**
 * The Antigravity image generator the app's main process registers: one picture
 * in a disposable session of the Antigravity program (decision 0248).
 *
 * Every call reads `ai-settings.json` again for the program
 * (`providers.antigravity.cliPath`), its model and whether Antigravity is turned
 * off in this app (decision 0114). Creating or registering it starts nothing.
 */
import { generateAntigravityImage, subscriptionOffIn } from '@genoffice/ai-provider'
import type { AntigravityImageGenerator } from './antigravity-image-generator'
import { readAiSettingsFile } from './media-tools'

export function createAntigravityImageGenerator(options: {
  /** `ai-settings.json`, read on every call */
  settingsPath(): string
  /** injected in tests; the real one runs the program */
  generate?: typeof generateAntigravityImage
}): AntigravityImageGenerator {
  const generate = options.generate ?? generateAntigravityImage
  return async (request) => {
    const settings = readAiSettingsFile(options.settingsPath())
    const configured = settings.providers.antigravity
    return generate({
      ...request,
      configuredModel: configured?.model?.trim() ?? '',
      cliPath: configured?.cliPath?.trim() || undefined,
      off: subscriptionOffIn(settings, 'antigravity'),
    })
  }
}
