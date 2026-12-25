/**
 * Build step of the video editor: puts the trimmed editing kit at
 * apps/video/out/kit/ (see bundle.mjs). A cached, verified download and an
 * up-to-date output make it a no-op. Any failure exits non-zero.
 *
 *   node vendor/video-kit/prepare.mjs
 */
import { prepareKit } from './bundle.mjs'

try {
  await prepareKit()
} catch (err) {
  console.error(`video kit: ${err.message}`)
  process.exit(1)
}
