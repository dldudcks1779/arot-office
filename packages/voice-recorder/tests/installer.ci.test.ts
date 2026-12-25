/**
 * Installing over a recording, and uninstalling under one, lets it finish first.
 *
 * The installer ends programs. This is for a computer that is thrown away after
 * it, a runner of GitHub, and is left out everywhere else: on a person's computer
 * a mistake in here ends what they are working with.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearRooms, isRunning, killTree, room, wait } from './room/room'

const { GITHUB_ACTIONS, RUNNER_ENVIRONMENT, IEUM_INSTALLER, IEUM_INSTALLED } = process.env
const here =
  process.platform === 'win32' &&
  GITHUB_ACTIONS === 'true' &&
  RUNNER_ENVIRONMENT === 'github-hosted' &&
  Boolean(IEUM_INSTALLER && IEUM_INSTALLED)

afterEach(clearRooms)

describe.runIf(here)('a recording', () => {
  const folder = IEUM_INSTALLED ?? ''
  const native = join(folder, 'resources/native')
  const program = join(native, 'ieum-voice-recorder.exe')

  it.each(['installed over', 'uninstalled'])(
    'is finished before the app is %s',
    async (how) => {
      // The app lies in the folder too, as the real one does, and the installer ends it.
      const node = join(native, 'node-app.exe')
      copyFileSync(process.execPath, node)
      const place = room({ node })
      // the recorder that plays a sound, in the place of the one that ships
      copyFileSync(place.recorder, program)
      place.host.program = program
      const app = place.startApp()
      await place.heard('started')
      const pid = await place.recorderPid()

      // First that it can bring the app back at all, from there.
      killTree(app.pid)
      const back = await place.heard('attached-again')
      expect(back.pid).not.toBe(app.pid)
      const news = place.news().length

      const run =
        how === 'uninstalled'
          ? spawnSync(join(folder, 'Uninstall IeumOffice.exe'), ['/S', `_?=${folder}`], {
              windowsVerbatimArguments: true,
            })
          : spawnSync(IEUM_INSTALLER!, ['/S'])
      expect(run.status).toBe(0)
      expect([isRunning(pid), isRunning(back.pid)]).toEqual([false, false])
      expect(place.sessionJson()).toMatchObject({ state: 'finished', finishReason: 'system' })
      // Now nothing does: a recorder that was ended too late would within a second.
      await wait(8_000)
      expect(place.processes()).toEqual([])
      const since = place.news().slice(news)
      expect(since.filter(({ pid }) => pid !== back.pid)).toEqual([])
      if (how === 'uninstalled') expect(existsSync(program)).toBe(false)
      else expect(readFileSync(program).includes('IEUM_VOICE_TEST_INPUT')).toBe(false)
    },
    300_000,
  )
})
