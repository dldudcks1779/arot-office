// Build settings of the voice notes. The phone carries the speech engine, libopus, the crates that
// read sound files and, once fetched, the models; their licenses ask for these texts to come with
// them. `scripts/gen-voice-licenses.mjs` writes those of the crates.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import type { TrackBuild } from './types'

const here = dirname(fileURLToPath(import.meta.url))
const PROGRAMS = resolve(here, '../../licenses')
const MODELS = resolve(here, '../../../../vendor/speech-kit/licenses')
const SWITCH = resolve(here, '../../voice-release.json')

/** Where the app finds the texts, next to its page. */
export const VOICE_NOTICES = 'licenses/voice-notes.txt'

export function voiceNotices(): string {
  const files = [PROGRAMS, MODELS].flatMap((folder) =>
    readdirSync(folder)
      .sort()
      .map((name) => resolve(folder, name)),
  )
  return files
    .map((file) => {
      const name = file.replace(/^.*[\\/]/, '').replace(/\.txt$/, '')
      return `${'='.repeat(72)}\n${name}\n${'='.repeat(72)}\n\n${readFileSync(file, 'utf8').trim()}\n`
    })
    .join('\n')
}

/** Release builds have voice notes once the switch says so, and debug builds always (`build.rs`). */
export function hasVoiceNotes(env: NodeJS.ProcessEnv = process.env): boolean {
  const { released } = JSON.parse(readFileSync(SWITCH, 'utf8')) as { released: boolean }
  return released || env.TAURI_ENV_DEBUG === 'true'
}

function voiceNoticesPlugin(): Plugin {
  let out = ''
  return {
    name: 'voice-notices',
    apply: 'build',
    configResolved(config) {
      out = resolve(config.root, config.build.outDir, VOICE_NOTICES)
    },
    closeBundle() {
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, voiceNotices())
    },
  }
}

const isWanted = hasVoiceNotes()

/** The page has no voice notes in a build whose native side has none (`released.ts`). */
export const voiceBuild: TrackBuild = {
  plugins: isWanted ? [voiceNoticesPlugin()] : [],
  define: { __IEUM_VOICE_NOTES__: JSON.stringify(isWanted) },
}
