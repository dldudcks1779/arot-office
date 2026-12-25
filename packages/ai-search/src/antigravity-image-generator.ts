/**
 * The slot the Antigravity subscription image backend registers itself in, like
 * the Codex one (codex-image-generator.ts). Only the app's main process fills
 * it: the command line and MCP never make pictures through Antigravity
 * (decision 0248), so there the slot stays empty.
 */

import type { AntigravityImageOutcome, CodexImageReference } from '@genoffice/ai-provider'

export interface AntigravityImageRequest {
  /** the prompt as the tool received it, trimmed; any script, never transliterated */
  prompt: string
  /** 1:1 | 4:3 | 16:9 | 9:16 | 3:4 | 2:3 | 3:2 | auto */
  aspectRatio?: string | undefined
  /** the caller wants real alpha (icons, logos, cutouts); an opaque picture is then refused */
  transparent?: boolean | undefined
  /** pictures to edit or follow, already loaded under the media budget and checks */
  references?: readonly CodexImageReference[] | undefined
  /** aborts when the caller cancels; the generator must end the session and clean up */
  signal?: AbortSignal | undefined
}

/** Makes one picture; anything but an outcome is thrown (`AiRunError`, or an `AbortError` on cancel) */
export type AntigravityImageGenerator = (
  request: AntigravityImageRequest,
) => Promise<AntigravityImageOutcome>

let generator: AntigravityImageGenerator | null = null

/** Called once by the process that can run the backend; `null` takes it out again. */
export function registerAntigravityImageGenerator(next: AntigravityImageGenerator | null): void {
  generator = next
}

export function antigravityImageGenerator(): AntigravityImageGenerator | null {
  return generator
}
