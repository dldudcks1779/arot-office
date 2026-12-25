import { describe, expect, it } from 'vitest'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  RENDER_COMMAND_ENV,
  agentCommandEnvOf,
  appInstallDirs,
} from '../../src/main/agent/agent-command-env'
import { nodeRenderPagesCommand } from '../../src/main/headless-render-pages'

const AVAILABLE = {
  available: true,
  dir: join('/app', 'python'),
  binDir: join('/app', 'python', 'bin'),
  exe: join('/app', 'python', 'bin', 'python3'),
  env: { PYTHONDONTWRITEBYTECODE: '1' },
}

describe('the app runtime for agent sessions', () => {
  it('puts the Python folder first, sets its variable and the render command', () => {
    const env = agentCommandEnvOf(AVAILABLE, '["/app/ieum","--headless-render-pages"]', ['/app'])
    expect(env).toEqual({
      pathPrepend: [AVAILABLE.binDir],
      vars: {
        PYTHONDONTWRITEBYTECODE: '1',
        [RENDER_COMMAND_ENV]: '["/app/ieum","--headless-render-pages"]',
      },
      readableDirs: [AVAILABLE.dir, '/app'],
    })
    expect(RENDER_COMMAND_ENV).toBe('GOSU_RENDER_CMD')
  })

  it('keeps the byte-code switch even when the verdict carries no variables', () => {
    const env = agentCommandEnvOf({ ...AVAILABLE, env: undefined }, '[]', [])
    expect(env?.vars.PYTHONDONTWRITEBYTECODE).toBe('1')
  })

  it('adds nothing when the Python is unavailable', () => {
    expect(agentCommandEnvOf({ available: false, reason: 'missing' }, '[]', ['/app'])).toBe(
      undefined,
    )
  })

  it('names the install folder the render command reads', () => {
    const win = String.raw`C:\Program Files\IeumOffice\IeumOffice.exe`
    expect(
      appInstallDirs({ isPackaged: true, execPath: win, appPath: 'x', platform: 'win32' }),
    ).toEqual([join(win, '..')])
    const mac = '/Applications/IeumOffice.app/Contents/MacOS/IeumOffice'
    expect(
      appInstallDirs({ isPackaged: true, execPath: mac, appPath: 'x', platform: 'darwin' }),
    ).toEqual([resolve(mac, '..', '..')])
    expect(
      appInstallDirs({
        isPackaged: false,
        execPath: '/repo/node_modules/electron/dist/electron',
        appPath: '/repo/apps/shell',
        platform: 'linux',
      }),
    ).toEqual([dirname('/repo/node_modules/electron/dist/electron'), '/repo/apps/shell'])
  })

  it('carries the Node-mode render command, whose script and wasm the sandbox can read', () => {
    const layouts = [
      {
        isPackaged: true,
        execPath: String.raw`C:\Program Files\IeumOffice\IeumOffice.exe`,
        appPath: String.raw`C:\Program Files\IeumOffice\resources\app.asar`,
        resourcesPath: String.raw`C:\Program Files\IeumOffice\resources`,
        platform: 'win32' as const,
      },
      {
        isPackaged: true,
        execPath: '/Applications/IeumOffice.app/Contents/MacOS/IeumOffice',
        appPath: '/Applications/IeumOffice.app/Contents/Resources/app.asar',
        resourcesPath: '/Applications/IeumOffice.app/Contents/Resources',
        platform: 'darwin' as const,
      },
      {
        isPackaged: false,
        execPath: '/repo/node_modules/electron/dist/electron',
        appPath: '/repo/apps/shell',
        resourcesPath: '/repo/node_modules/electron/dist/resources',
        platform: 'linux' as const,
      },
    ]
    for (const host of layouts) {
      const { spec, json } = nodeRenderPagesCommand(host)
      const env = agentCommandEnvOf(AVAILABLE, json, appInstallDirs(host))
      expect(JSON.parse(env?.vars[RENDER_COMMAND_ENV] ?? '')).toEqual(spec)
      const script = resolve(spec.cmd.at(-1) ?? '')
      const wasm = host.isPackaged
        ? resolve(host.resourcesPath, 'wasm', 'rhwp_bg.wasm')
        : resolve(dirname(script), 'rhwp_bg.wasm')
      for (const file of [resolve(host.execPath), script, wasm]) {
        const inside = (dir: string) => {
          const rel = relative(resolve(dir), file)
          return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
        }
        expect(env?.readableDirs.some(inside), file).toBe(true)
      }
    }
  })
})
