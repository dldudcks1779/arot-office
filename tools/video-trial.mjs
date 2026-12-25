/**
 * Runs the app with the video editor on, for the trial before it ships
 * (decision 0247). Its settings, projects and logs stay in a folder of their
 * own, apart from the installed app's.
 *
 *   node tools/video-trial.mjs <folder>      run it (builds what is missing)
 *   node tools/video-trial.mjs <folder> --build   build again first
 */
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const [folder, flag] = process.argv.slice(2)
if (!folder || (flag && flag !== '--build')) {
  console.error('Usage: node tools/video-trial.mjs <folder> [--build]')
  process.exit(2)
}
const trial = resolve(folder)

const built = ['apps/shell/out/main/index.js', 'apps/video/out/renderer/index.html']
const kit = 'apps/video/out/kit/.stamp'
if (flag === '--build' || ![...built, kit].every((file) => existsSync(join(root, file)))) {
  for (const name of ['@genoffice/video', '@genoffice/shell']) {
    console.log(`building ${name} ...`)
    const done = spawnSync(`npm run build -w ${name}`, { cwd: root, shell: true, stdio: 'inherit' })
    if (done.status !== 0) process.exit(done.status ?? 1)
  }
}

const data = join(trial, 'data')
const projects = join(trial, 'projects')
for (const dir of [data, projects]) mkdirSync(dir, { recursive: true })
const electron = createRequire(join(root, 'apps/shell/package.json'))('electron')
const { ELECTRON_RUN_AS_NODE: _asNode, ...env } = process.env
const child = spawn(electron, [join(root, 'apps/shell')], {
  env: {
    ...env,
    GENOFFICE_USER_DATA: data,
    IEUM_VIDEO: '1',
    IEUM_VIDEO_LIBRARY: projects,
    IEUM_VIDEO_TRACE: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
// what went wrong in the trial can be read afterwards
const log = createWriteStream(join(trial, 'log.txt'))
child.stdout.pipe(log, { end: false })
child.stderr.pipe(log, { end: false })
child.on('exit', (code) => {
  log.end()
  process.exitCode = code ?? 0
})
