/**
 * Opens sound files as the app does, in the real Electron: what Chromium decodes
 * can be told nowhere else. No window is shown and nothing is played.
 *
 *   node apps/voice/scripts/check-sounds.mjs [--keep FOLDER] [FILE...]
 *
 * `--keep`: puts what the engine would get there, 16 kHz s16, as 1.s16, 2.s16, …
 *
 * Needs `ieum-voice-tool` (npm run native:build -w @genoffice/voice-recorder).
 * Without files it takes the small ones of the recorder's tests and compares what
 * comes out with what is known of them. On Linux it needs a display (xvfb-run).
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const work = mkdtempSync(join(tmpdir(), 'check-sounds-'))
try {
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      ssr: join(here, 'check-sounds-main.ts'),
      outDir: join(work, 'app'),
      rollupOptions: {
        external: ['electron'],
        output: { format: 'cjs', entryFileNames: 'main.cjs' },
      },
    },
    ssr: { noExternal: true, external: ['electron'] },
  })
  const electron = createRequire(import.meta.url)('electron')
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { keep: { type: 'string' } },
  })
  const files = positionals.map((path) => resolve(path))
  const keep = values.keep && resolve(values.keep)
  const { status, error } = spawnSync(
    electron,
    [
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      join(work, 'app', 'main.cjs'),
      JSON.stringify({ root, work: join(work, 'data'), files, keep }),
    ],
    { stdio: 'inherit', timeout: 1_800_000 },
  )
  if (error) throw error
  process.exitCode = status ?? 1
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
