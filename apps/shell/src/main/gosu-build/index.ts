/**
 * The app's instance of the hangeul-gosu spec builder (see ./gosu-build.ts):
 * the bundled Python, the built-in skill folder, the app's page render command
 * and the process-tree kill the subscription programs use.
 */
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { killProcessTree } from '@genoffice/ai-provider/subscription'

import { bundledPythonStatus } from '../bundled-python'
import { nodeRenderPagesCommand } from '../headless-render-pages'
import { builtinSkillsDirFor } from '../user-skills/builtin-dir'
import { createGosuBuilder, type GosuBuilder } from './gosu-build'

export { createGosuBuilder, type GosuBuilder } from './gosu-build'

/** The built-in skill's folder name under builtin-skills */
export const GOSU_SKILL_NAME = 'hangeul-gosu'

let instance: GosuBuilder | null = null

/** The one builder of this app run */
export function gosuBuilder(): GosuBuilder {
  instance ??= createGosuBuilder({
    pythonStatus: bundledPythonStatus,
    skillDir: () =>
      join(
        builtinSkillsDirFor({
          isPackaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          appPath: app.getAppPath(),
        }),
        GOSU_SKILL_NAME,
      ),
    renderCommandJson: () =>
      nodeRenderPagesCommand({
        isPackaged: app.isPackaged,
        execPath: process.execPath,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath,
      }).json,
    tempRoot: () => tmpdir(),
    platform: process.platform,
    hostEnv: process.env,
    spawn: (command, args, options) => spawn(command, args, options),
    killTree: (child) => killProcessTree(child, { force: true }),
  })
  return instance
}

/** Ends every running build's process tree (app quit); safe to call more than once */
export function stopGosuBuilds(): void {
  instance?.stopAll()
}
